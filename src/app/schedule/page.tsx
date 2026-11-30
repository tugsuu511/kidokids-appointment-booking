import { ScheduleEditor } from "@/components/schedule/schedule-editor";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export default async function SchedulePage() {
  await requireRole("ADMIN", "MANAGER");
  const doctors = await prisma.doctor.findMany({
    where: { isActive: true },
    orderBy: { fullName: "asc" },
    select: { id: true, fullName: true },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-slate-900">Эмчийн хуваарь</h1>
        <p className="mt-2 text-slate-600">Долоо хоногийн ажлын цаг. Цаг захиалга зөвхөн эдгээр цагийн дотор үүснэ.</p>
      </div>
      <ScheduleEditor doctors={doctors.map((doctor) => ({ id: doctor.id, label: doctor.fullName }))} />
    </div>
  );
}
