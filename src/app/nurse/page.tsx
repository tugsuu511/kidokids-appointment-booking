import { ShiftControl } from "@/components/attendance/shift-control";
import { requireRole } from "@/lib/auth";

export default async function NursePage() {
  await requireRole("NURSE");

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold text-slate-900">Сувилагчийн хэсэг</h1>
      <ShiftControl variant="card" />
      <p className="text-sm text-slate-600">Орсон, гарсан цаг болон нийт хугацаагаа «Миний цагийн тайлан» цэсээс харна.</p>
    </div>
  );
}
