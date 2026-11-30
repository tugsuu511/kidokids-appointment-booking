import "server-only";
import { AppointmentStatus, type Prisma } from "@prisma/client";

import { dateFromValue, nextDay, todayValue } from "@/lib/appointments";
import { prisma } from "@/lib/prisma";
import { dayOfWeekForDate, describeWorkingHours, isWithinWorkingHours, workingHoursForDay, type WorkingHours } from "@/lib/schedule";

/** A booking rule was broken; `status` is the HTTP status to answer with. */
export class BookingRuleError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 = 400) {
    super(message);
  }
}

type Db = Prisma.TransactionClient | typeof prisma;

/** Serialize every booking change for one doctor and day. */
export async function lockDoctorDay(tx: Prisma.TransactionClient, doctorId: string, date: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${doctorId}), hashtext(${date}))`;
}

export async function getWorkingHours(db: Db, doctorId: string, date: string): Promise<WorkingHours> {
  const schedules = await db.doctorSchedule.findMany({
    where: { doctorId },
    select: { dayOfWeek: true, startTime: true, endTime: true, isActive: true },
  });
  return workingHoursForDay(schedules, dayOfWeekForDate(date));
}

/**
 * Check every rule for placing a booking at a doctor's slot. Call inside the
 * transaction after lockDoctorDay so the conflict check cannot race.
 */
export async function assertSlotBookable(tx: Prisma.TransactionClient, slot: {
  doctorId: string;
  /** Checked only for new bookings; follow-ups keep the original service. */
  serviceId?: string;
  date: string;
  startTime: string;
  endTime: string;
  excludeAppointmentId?: string;
}) {
  const day = dateFromValue(slot.date);
  if (!day) throw new BookingRuleError("Огноо буруу байна.");
  if (slot.startTime >= slot.endTime) throw new BookingRuleError("Дуусах цаг эхлэх цагаас хойш байх ёстой.");
  if (slot.date < todayValue()) throw new BookingRuleError("Өнгөрсөн өдөрт цаг товлох боломжгүй.");

  const [doctor, service] = await Promise.all([
    tx.doctor.findUnique({ where: { id: slot.doctorId }, select: { isActive: true } }),
    slot.serviceId ? tx.service.findUnique({ where: { id: slot.serviceId }, select: { isActive: true, department: { select: { isActive: true } } } }) : null,
  ]);
  if (!doctor?.isActive) throw new BookingRuleError("Сонгосон эмч олдсонгүй эсвэл идэвхгүй байна.");
  if (slot.serviceId && (!service?.isActive || !service.department.isActive)) throw new BookingRuleError("Сонгосон үйлчилгээ олдсонгүй эсвэл идэвхгүй байна.");

  const hours = await getWorkingHours(tx, slot.doctorId, slot.date);
  if (!isWithinWorkingHours(hours, slot.startTime, slot.endTime)) {
    throw new BookingRuleError(
      hours.windows.length === 0
        ? "Эмч энэ өдөр ажиллахгүй."
        : `Сонгосон цаг эмчийн ажлын цагаас гадуур байна (${describeWorkingHours(hours)}).`,
    );
  }

  const conflict = await tx.appointment.findFirst({
    where: {
      doctorId: slot.doctorId,
      appointmentDate: { gte: day, lt: nextDay(day) },
      status: { notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW] },
      startTime: { lt: slot.endTime },
      endTime: { gt: slot.startTime },
      ...(slot.excludeAppointmentId ? { id: { not: slot.excludeAppointmentId } } : {}),
    },
    select: { id: true },
  });
  if (conflict) throw new BookingRuleError("Энэ эмчийн тухайн цаг захиалагдсан байна.", 409);
}
