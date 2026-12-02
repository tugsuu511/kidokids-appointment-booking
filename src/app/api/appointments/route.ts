import { NextResponse } from "next/server";
import { AppointmentStatus, Prisma } from "@prisma/client";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth";
import { canAccessAppointmentData } from "@/lib/permissions";
import { getDoctorForUser } from "@/lib/doctor-access";
import { publishAppointmentChange } from "@/lib/appointment-events";
import { getDailyAppointments, getDoctorDailySchedules } from "@/lib/appointment-queries";
import {
  appointmentStatusValues,
  canTransitionAppointmentStatus,
  dateFromValue,
  nextDay,
  reschedulableStatuses,
} from "@/lib/appointments";
import { assertSlotBookable, BookingRuleError, getWorkingHours, lockDoctorDay } from "@/lib/booking-rules";
import { prisma } from "@/lib/prisma";
import { normalizeRegisterNo, patientGenderValues } from "@/lib/patients";
import { timePattern } from "@/lib/schedule";

export const runtime = "nodejs";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timeSchema = z.string().regex(timePattern);

const appointmentSchema = z.object({
  appointmentDate: dateSchema,
  startTime: timeSchema,
  endTime: timeSchema,
  patientId: z.string().min(1).max(100).optional(),
  patientLastName: z.string().trim().max(100).optional(),
  patientFirstName: z.string().trim().min(1).max(100),
  patientPhone: z.string().trim().max(30).optional(),
  patientRegisterNo: z.string().trim().max(20).optional(),
  patientBirthDate: z.union([dateSchema, z.literal("")]).optional(),
  patientGender: z.union([z.enum(patientGenderValues), z.literal("")]).optional(),
  doctorId: z.string().min(1),
  serviceId: z.string().min(1),
  notes: z.string().trim().max(500).optional(),
});

const statusUpdateSchema = z.object({
  id: z.string().min(1),
  status: z.enum(appointmentStatusValues),
  cancellationReason: z.string().trim().max(300).optional(),
});

const rescheduleSchema = z.object({
  action: z.literal("reschedule"),
  id: z.string().min(1),
  doctorId: z.string().min(1).optional(),
  appointmentDate: dateSchema,
  startTime: timeSchema,
  endTime: timeSchema,
});

const availabilitySchema = z.object({
  doctorId: z.string().min(1).optional(),
  date: dateSchema,
});

class AppointmentTransitionError extends Error {}

function dateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Нэвтрэх шаардлагатай." }, { status: 401 });
  if (!canAccessAppointmentData(user.role)) return NextResponse.json({ error: "Цагийн мэдээлэлд хандах эрхгүй байна." }, { status: 403 });

  const currentDoctor = await getDoctorForUser(user);
  if (user.role === "DOCTOR" && !currentDoctor) return NextResponse.json({ error: "Таны хэрэглэгч эмчийн бүртгэлтэй холбогдоогүй байна." }, { status: 403 });

  const searchParams = new URL(request.url).searchParams;
  const parsed = availabilitySchema.safeParse({ doctorId: searchParams.get("doctorId") ?? undefined, date: searchParams.get("date") });
  if (!parsed.success) return NextResponse.json({ error: "Хайлтын мэдээлэл буруу байна." }, { status: 400 });

  const appointmentDate = dateFromValue(parsed.data.date);
  if (!appointmentDate) return NextResponse.json({ error: "Огноо буруу байна." }, { status: 400 });

  const doctorId = user.role === "DOCTOR" ? currentDoctor!.id : parsed.data.doctorId;
  if (user.role === "DOCTOR" && parsed.data.doctorId && parsed.data.doctorId !== doctorId) return NextResponse.json({ error: "Бусад эмчийн цагийн мэдээлэл харах эрхгүй." }, { status: 403 });

  try {
    if (user.role === "DOCTOR") {
      const [appointments, workingHours] = await Promise.all([
        getDailyAppointments(parsed.data.date, currentDoctor!.id),
        getWorkingHours(prisma, currentDoctor!.id, parsed.data.date),
      ]);
      return NextResponse.json({ appointments, workingHours }, { headers: { "Cache-Control": "no-store" } });
    }

    if (!doctorId) {
      const [appointments, doctorSchedules] = await Promise.all([
        getDailyAppointments(parsed.data.date),
        getDoctorDailySchedules(parsed.data.date),
      ]);
      return NextResponse.json({ appointments, doctorSchedules }, { headers: { "Cache-Control": "no-store" } });
    }

    const [appointments, workingHours] = await Promise.all([
      prisma.appointment.findMany({
        where: {
          doctorId,
          appointmentDate: { gte: appointmentDate, lt: nextDay(appointmentDate) },
        },
        select: { id: true, startTime: true, endTime: true, status: true },
        orderBy: [{ startTime: "asc" }, { updatedAt: "desc" }],
      }),
      getWorkingHours(prisma, doctorId, parsed.data.date),
    ]);

    return NextResponse.json({ appointments, workingHours }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Load appointment availability failed:", error);
    return NextResponse.json({ error: "Цагийн мэдээлэл авахад алдаа гарлаа." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Нэвтрэх шаардлагатай." }, { status: 401 });
  if (user.role === "DOCTOR") return NextResponse.json({ error: "Эмч зөвхөн өөрийн үзлэгээс давтан цаг үүсгэнэ үү." }, { status: 403 });
  if (user.role !== "ADMIN" && user.role !== "MANAGER") return NextResponse.json({ error: "Цаг захиалах эрхгүй байна." }, { status: 403 });

  try {
    const parsed = appointmentSchema.safeParse(await request.json());
    if (!parsed.success || parsed.data.startTime >= parsed.data.endTime) {
      return NextResponse.json({ error: "Захиалгын мэдээлэл буруу байна." }, { status: 400 });
    }

    const {
      appointmentDate,
      startTime,
      endTime,
      patientId,
      patientPhone,
      patientRegisterNo,
      patientBirthDate,
      patientGender,
      doctorId,
      serviceId,
      notes,
    } = parsed.data;
    const firstName = parsed.data.patientFirstName;
    const lastName = parsed.data.patientLastName ?? "";
    const date = dateFromValue(appointmentDate);
    if (!date) return NextResponse.json({ error: "Огноо буруу байна." }, { status: 400 });
    const birthDate = patientBirthDate ? dateFromValue(patientBirthDate) : null;
    if (patientBirthDate && !birthDate) return NextResponse.json({ error: "Төрсөн огноо буруу байна." }, { status: 400 });
    const registerNo = patientRegisterNo ? normalizeRegisterNo(patientRegisterNo) : null;
    const phone = patientPhone || null;

    const appointment = await prisma.$transaction(async (tx) => {
      await lockDoctorDay(tx, doctorId, appointmentDate);
      await assertSlotBookable(tx, { doctorId, serviceId, date: appointmentDate, startTime, endTime });

      let resolvedPatientId: string | undefined;
      if (patientId) {
        const selected = await tx.patient.findUnique({ where: { id: patientId }, select: { id: true } });
        if (!selected) throw new BookingRuleError("Сонгосон үйлчлүүлэгч олдсонгүй.", 404);
        resolvedPatientId = selected.id;
      }

      if (!resolvedPatientId && registerNo) {
        const registeredPatient = await tx.patient.findFirst({
          where: { registerNo: { equals: registerNo, mode: "insensitive" } },
          select: { id: true, firstName: true, lastName: true },
        });
        // A booking never edits an existing record: phone or other changes are
        // made from the patient's profile. A register number that belongs to a
        // differently named child is a typo or a mix-up, so it is refused
        // instead of attaching the booking to someone else.
        if (registeredPatient) {
          const sameName = registeredPatient.firstName.trim().toLowerCase() === firstName.trim().toLowerCase();
          if (!sameName) {
            throw new BookingRuleError(
              `Энэ РД «${`${registeredPatient.lastName} ${registeredPatient.firstName}`.trim()}» нэр дээр бүртгэлтэй байна. Хайлтаас тухайн хүүхдийг сонгох эсвэл РД-г шалгана уу.`,
              409,
            );
          }
          resolvedPatientId = registeredPatient.id;
        }
      }

      // Without a register number, reuse a record only on an exact name and
      // phone match. Siblings often share a parent's phone but not a name; a
      // known, different birth date also means a different child.
      if (!resolvedPatientId && !registerNo && phone) {
        const candidates = await tx.patient.findMany({
          where: {
            firstName: { equals: firstName, mode: "insensitive" },
            lastName: { equals: lastName, mode: "insensitive" },
            phone,
            registerNo: null,
          },
          select: { id: true, birthDate: true },
          take: 2,
        });
        const matches = candidates.filter((candidate) => !birthDate || !candidate.birthDate || candidate.birthDate.getTime() === birthDate.getTime());
        if (matches.length === 1) resolvedPatientId = matches[0].id;
      }

      resolvedPatientId ||= (await tx.patient.create({
        data: {
          registerNo,
          firstName,
          lastName,
          phone: phone ?? "-",
          birthDate,
          gender: patientGender || null,
        },
      })).id;

      return tx.appointment.create({
        data: { appointmentDate: date, startTime, endTime, patientId: resolvedPatientId, doctorId, serviceId, notes: notes || null, status: AppointmentStatus.BOOKED },
      });
    });
    await publishAppointmentChange({
      appointmentId: appointment.id,
      appointmentDate,
      doctorId,
      action: "created",
    });
    return NextResponse.json({ appointment }, { status: 201 });
  } catch (error) {
    if (error instanceof BookingRuleError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Энэ РД өөр үйлчлүүлэгч дээр бүртгэлтэй байна." }, { status: 409 });
    }
    console.error("Create appointment failed:", error);
    return NextResponse.json({ error: "Захиалга үүсгэх үед алдаа гарлаа." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Нэвтрэх шаардлагатай." }, { status: 401 });
  if (!canAccessAppointmentData(user.role)) return NextResponse.json({ error: "Цагийн төлөв өөрчлөх эрхгүй байна." }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Хүсэлтийн мэдээлэл буруу байна." }, { status: 400 });
  }

  if (typeof body === "object" && body !== null && "action" in body && body.action === "reschedule") {
    return reschedule(user, body);
  }
  return updateStatus(user, body);
}

type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

async function updateStatus(user: CurrentUser, body: unknown) {
  try {
    const parsed = statusUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Төлөвийн мэдээлэл буруу байна." }, { status: 400 });
    }
    const { id, status } = parsed.data;
    const cancellationReason = parsed.data.cancellationReason ?? "";
    if (status === AppointmentStatus.CANCELLED && cancellationReason.length < 2) {
      return NextResponse.json({ error: "Цуцалсан шалтгааныг бичнэ үү." }, { status: 400 });
    }

    const existing = await prisma.appointment.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Захиалга олдсонгүй." }, { status: 404 });

    if (status === AppointmentStatus.COMPLETED) {
      return NextResponse.json({ error: "Үзлэгийг дуусгахдаа эмч тэмдэглэл болон төлбөрийн даалгаврыг хамт хадгална." }, { status: 409 });
    }
    if (status === AppointmentStatus.PAID) {
      return NextResponse.json({ error: "Төлбөр төлөгдсөнийг төлбөрийн хэсгээс баталгаажуулна." }, { status: 409 });
    }

    const currentDoctor = await getDoctorForUser(user);
    if (user.role === "DOCTOR" && (!currentDoctor || existing.doctorId !== currentDoctor.id)) {
      return NextResponse.json({ error: "Зөвхөн өөрийн цагийн төлвийг өөрчилнө үү." }, { status: 403 });
    }

    const dateValue = dateKey(existing.appointmentDate);
    const { appointment, changed } = await prisma.$transaction(async (tx) => {
      await lockDoctorDay(tx, existing.doctorId, dateValue);
      const current = await tx.appointment.findUnique({ where: { id: existing.id } });
      if (!current || !canTransitionAppointmentStatus(current.status, status)) {
        throw new AppointmentTransitionError();
      }
      if (current.status === status) return { appointment: current, changed: false };

      const updated = await tx.appointment.update({
        where: { id: current.id },
        data: {
          status,
          ...(status === AppointmentStatus.CANCELLED ? { cancellationReason, cancelledAt: new Date() } : {}),
        },
      });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: status === AppointmentStatus.CANCELLED ? "APPOINTMENT_CANCELLED" : "APPOINTMENT_STATUS_CHANGED",
          entity: "Appointment",
          entityId: current.id,
          details: JSON.stringify({
            from: current.status,
            to: status,
            ...(status === AppointmentStatus.CANCELLED ? { reason: cancellationReason } : {}),
          }),
        },
      });
      return { appointment: updated, changed: true };
    });
    if (changed) {
      await publishAppointmentChange({
        appointmentId: appointment.id,
        appointmentDate: dateValue,
        doctorId: appointment.doctorId,
        action: "status-updated",
      });
    }
    return NextResponse.json({ appointment });
  } catch (error) {
    if (error instanceof AppointmentTransitionError) {
      return NextResponse.json({ error: "Төлөвийг зөвхөн дараагийн зөвшөөрөгдсөн шат руу шилжүүлнэ." }, { status: 409 });
    }
    console.error("Update appointment failed:", error);
    return NextResponse.json({ error: "Захиалгын төлөв шинэчлэх үед алдаа гарлаа." }, { status: 500 });
  }
}

async function reschedule(user: CurrentUser, body: unknown) {
  if (user.role !== "ADMIN" && user.role !== "MANAGER") {
    return NextResponse.json({ error: "Цаг шилжүүлэх эрхгүй байна." }, { status: 403 });
  }

  try {
    const parsed = rescheduleSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Шилжүүлэх цагийн мэдээлэл буруу байна." }, { status: 400 });
    const { id, appointmentDate, startTime, endTime } = parsed.data;
    const newDate = dateFromValue(appointmentDate);
    if (!newDate) return NextResponse.json({ error: "Огноо буруу байна." }, { status: 400 });

    const existing = await prisma.appointment.findUnique({ where: { id }, select: { doctorId: true, appointmentDate: true } });
    if (!existing) return NextResponse.json({ error: "Захиалга олдсонгүй." }, { status: 404 });
    const doctorId = parsed.data.doctorId ?? existing.doctorId;
    const oldDate = dateKey(existing.appointmentDate);

    const { before, after } = await prisma.$transaction(async (tx) => {
      // Lock both days in a fixed order so two opposite moves cannot deadlock.
      const locks = [...new Map([
        [`${existing.doctorId}|${oldDate}`, [existing.doctorId, oldDate] as const],
        [`${doctorId}|${appointmentDate}`, [doctorId, appointmentDate] as const],
      ]).entries()].sort(([a], [b]) => a.localeCompare(b));
      for (const [, [lockDoctor, lockDate]] of locks) await lockDoctorDay(tx, lockDoctor, lockDate);

      const current = await tx.appointment.findUnique({ where: { id } });
      if (!current) throw new BookingRuleError("Захиалга олдсонгүй.", 404);
      if (current.doctorId !== existing.doctorId || dateKey(current.appointmentDate) !== oldDate) {
        throw new BookingRuleError("Захиалга өөр хэрэглэгчээр өөрчлөгдсөн байна. Жагсаалтаа шинэчлээд дахин оролдоно уу.", 409);
      }
      if (!reschedulableStatuses.includes(current.status)) {
        throw new BookingRuleError("Зөвхөн захиалсан эсвэл баталгаажсан цагийг шилжүүлнэ.", 409);
      }
      if (current.doctorId === doctorId && oldDate === appointmentDate && current.startTime === startTime && current.endTime === endTime) {
        throw new BookingRuleError("Шинэ цаг одоогийн цагтай ижил байна.");
      }

      await assertSlotBookable(tx, { doctorId, date: appointmentDate, startTime, endTime, excludeAppointmentId: current.id });
      const updated = await tx.appointment.update({
        where: { id: current.id },
        data: { doctorId, appointmentDate: newDate, startTime, endTime },
      });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: "APPOINTMENT_RESCHEDULED",
          entity: "Appointment",
          entityId: current.id,
          details: JSON.stringify({
            from: { doctorId: current.doctorId, date: oldDate, startTime: current.startTime, endTime: current.endTime },
            to: { doctorId, date: appointmentDate, startTime, endTime },
          }),
        },
      });
      return { before: current, after: updated };
    });

    await publishAppointmentChange({ appointmentId: id, appointmentDate: oldDate, doctorId: before.doctorId, action: "status-updated" });
    if (before.doctorId !== after.doctorId || oldDate !== appointmentDate) {
      await publishAppointmentChange({ appointmentId: id, appointmentDate, doctorId: after.doctorId, action: "created" });
    }
    return NextResponse.json({ appointment: after });
  } catch (error) {
    if (error instanceof BookingRuleError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Reschedule appointment failed:", error);
    return NextResponse.json({ error: "Цаг шилжүүлэх үед алдаа гарлаа." }, { status: 500 });
  }
}
