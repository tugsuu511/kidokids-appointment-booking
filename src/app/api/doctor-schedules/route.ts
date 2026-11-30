import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { timePattern, validateScheduleWindows } from "@/lib/schedule";

export const runtime = "nodejs";

const DEFAULT_SLOT_MINUTES = 30;

const saveSchema = z.object({
  doctorId: z.string().min(1),
  /** null removes the schedule entirely, so bookings are no longer restricted. */
  windows: z.array(z.object({
    dayOfWeek: z.number().int().min(0).max(6),
    startTime: z.string().regex(timePattern),
    endTime: z.string().regex(timePattern),
  })).max(50).nullable(),
});

async function requireScheduleManager() {
  const user = await getCurrentUser();
  if (!user) return { error: NextResponse.json({ error: "Нэвтрэх шаардлагатай." }, { status: 401 }) };
  if (user.role !== "ADMIN" && user.role !== "MANAGER") {
    return { error: NextResponse.json({ error: "Хуваарь засах эрхгүй байна." }, { status: 403 }) };
  }
  return { user };
}

export async function GET(request: Request) {
  const { error } = await requireScheduleManager();
  if (error) return error;

  const doctorId = new URL(request.url).searchParams.get("doctorId");
  if (!doctorId) return NextResponse.json({ error: "Эмч сонгоно уу." }, { status: 400 });

  const schedules = await prisma.doctorSchedule.findMany({
    where: { doctorId },
    orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
    select: { dayOfWeek: true, startTime: true, endTime: true, isActive: true },
  });
  return NextResponse.json({ schedules }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request) {
  const { user, error } = await requireScheduleManager();
  if (error) return error;

  try {
    const parsed = saveSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Хуваарийн мэдээлэл буруу байна." }, { status: 400 });
    const { doctorId, windows } = parsed.data;
    const invalid = windows ? validateScheduleWindows(windows) : null;
    if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });

    const doctor = await prisma.doctor.findUnique({ where: { id: doctorId }, select: { id: true } });
    if (!doctor) return NextResponse.json({ error: "Эмч олдсонгүй." }, { status: 404 });

    const schedules = await prisma.$transaction(async (tx) => {
      await tx.doctorSchedule.deleteMany({ where: { doctorId } });
      if (windows) {
        // Days without a window are stored as inactive rows: "does not work",
        // which differs from "no schedule configured" (no rows at all).
        const workingDays = new Set(windows.map((window) => window.dayOfWeek));
        const offDays = [0, 1, 2, 3, 4, 5, 6].filter((day) => !workingDays.has(day));
        await tx.doctorSchedule.createMany({
          data: [
            ...windows.map((window) => ({ doctorId, ...window, slotMinutes: DEFAULT_SLOT_MINUTES, isActive: true })),
            ...offDays.map((dayOfWeek) => ({ doctorId, dayOfWeek, startTime: "00:00", endTime: "00:00", slotMinutes: DEFAULT_SLOT_MINUTES, isActive: false })),
          ],
        });
      }
      await tx.auditLog.create({
        data: {
          userId: user!.id,
          action: windows ? "DOCTOR_SCHEDULE_UPDATED" : "DOCTOR_SCHEDULE_CLEARED",
          entity: "Doctor",
          entityId: doctorId,
          details: JSON.stringify({ windows }),
        },
      });
      return tx.doctorSchedule.findMany({
        where: { doctorId },
        orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
        select: { dayOfWeek: true, startTime: true, endTime: true, isActive: true },
      });
    });
    return NextResponse.json({ schedules });
  } catch (caught) {
    console.error("Save doctor schedule failed:", caught);
    return NextResponse.json({ error: "Хуваарь хадгалах үед алдаа гарлаа." }, { status: 500 });
  }
}
