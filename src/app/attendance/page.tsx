import { requireAuth } from "@/lib/auth";
import { attendanceDefaults } from "@/lib/attendance";
import { AttendanceReport } from "@/components/attendance/attendance-report";
import { ShiftControl } from "@/components/attendance/shift-control";

export default async function AttendancePage() {
  const user = await requireAuth();
  return <div className="space-y-6">
    <ShiftControl variant="card" />
    <AttendanceReport isAdmin={user.role === "ADMIN"} defaults={attendanceDefaults()} />
  </div>;
}
