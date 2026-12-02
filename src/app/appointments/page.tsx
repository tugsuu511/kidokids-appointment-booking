import { requireRole } from "@/lib/auth";
import { getDailyAppointments } from "@/lib/appointment-queries";
import { todayValue } from "@/lib/appointments";
import { prisma } from "@/lib/prisma";

import { AppointmentsClient } from "./appointments-client";

async function findInitialPatient(patientId: string | undefined) {
  if (!patientId) return null;
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: { id: true, firstName: true, lastName: true, registerNo: true, phone: true, birthDate: true },
  });
  return patient ? { ...patient, birthDate: patient.birthDate?.toISOString() ?? null } : null;
}

export default async function AppointmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requireRole("ADMIN", "MANAGER");
  const initialDate = todayValue();
  const { patientId } = await searchParams;

  const [appointments, doctors, services, initialPatient] = await Promise.all([
    getDailyAppointments(initialDate),
    prisma.doctor.findMany({ where: { isActive: true }, orderBy: { fullName: "asc" }, select: { id: true, fullName: true } }),
    prisma.service.findMany({ where: { isActive: true, department: { isActive: true }, name: { not: "Дархлаажуулалтын зөвлөгөө" } }, orderBy: { name: "asc" }, select: { id: true, name: true, durationMin: true } }),
    findInitialPatient(typeof patientId === "string" ? patientId : undefined),
  ]);

  return <AppointmentsClient key={initialPatient?.id ?? "new"} initialDate={initialDate} initialAppointments={appointments} initialPatient={initialPatient} doctors={doctors.map((doctor) => ({ id: doctor.id, label: doctor.fullName }))} services={services.map((service) => ({ id: service.id, label: service.name, durationMin: service.durationMin }))} />;
}
