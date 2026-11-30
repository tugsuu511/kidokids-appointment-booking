import { PrismaClient, AppointmentStatus, Gender, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";

const prisma = new PrismaClient();

/** The seed wipes every table first, so it must never reach a real database by accident. */
function assertDisposableDatabase() {
  const host = (() => {
    try {
      return new URL(process.env.DATABASE_URL ?? "").hostname;
    } catch {
      return "";
    }
  })();
  if (process.env.NODE_ENV === "production" || process.env.NEON_BRANCH === "production") {
    throw new Error("Refusing to seed: this environment is marked as production.");
  }
  if (process.env.SEED_CONFIRM_HOST !== host) {
    throw new Error(
      `The seed DELETES ALL DATA in ${host || "the configured database"}.\n` +
      `To continue, set SEED_CONFIRM_HOST=${host || "<database host>"} and run it again.`,
    );
  }
}

/** A password from the environment, or a random one printed once. Always changed on first sign-in. */
function seedPassword(envName: string) {
  return process.env[envName] || `${randomBytes(9).toString("base64url")}7a`;
}

async function main() {
  assertDisposableDatabase();
  await prisma.appointment.deleteMany();
  await prisma.doctorSchedule.deleteMany();
  await prisma.service.deleteMany();
  await prisma.doctor.deleteMany();
  await prisma.department.deleteMany();
  await prisma.patient.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.setting.deleteMany();
  await prisma.attendance.deleteMany();
  await prisma.user.deleteMany();

  const passwords = {
    admin: seedPassword("SEED_ADMIN_PASSWORD"),
    manager: seedPassword("SEED_MANAGER_PASSWORD"),
    doctor: seedPassword("SEED_DOCTOR_PASSWORD"),
  };

  const admin = await prisma.user.create({
    data: {
      username: "admin",
      passwordHash: await bcrypt.hash(passwords.admin, 10),
      mustChangePassword: true,
      fullName: "Админ",
      role: UserRole.ADMIN,
      isActive: true,
    },
  });

  const manager = await prisma.user.create({
    data: {
      username: "manager",
      passwordHash: await bcrypt.hash(passwords.manager, 10),
      mustChangePassword: true,
      fullName: "Manager",
      role: UserRole.MANAGER,
      isActive: true,
    },
  });

  const doctorUser = await prisma.user.create({
    data: {
      username: "doctor",
      passwordHash: await bcrypt.hash(passwords.doctor, 10),
      mustChangePassword: true,
      fullName: "Эмч Наран",
      role: UserRole.DOCTOR,
      isActive: true,
    },
  });

  console.log("Seeded sign-ins (each must change its password on first sign-in):");
  for (const [username, password] of Object.entries(passwords)) console.log(`  ${username}: ${password}`);

  const pediatric = await prisma.department.create({
    data: { name: "Хүүхдийн эмч", isActive: true },
  });

  const doctor1 = await prisma.doctor.create({
    data: {
      fullName: "Д. Наран",
      phone: "+976-99112233",
      room: "A-101",
      userId: doctorUser.id,
      isActive: true,
    },
  });

  const doctor2 = await prisma.doctor.create({
    data: {
      fullName: "Б. Уран",
      phone: "+976-99112234",
      room: "A-102",
      isActive: true,
    },
  });

  const service1 = await prisma.service.create({
    data: {
      name: "Хүүхдийн эмчийн үзлэг",
      durationMin: 30,
      price: 45000,
      departmentId: pediatric.id,
      isActive: true,
    },
  });

  const service2 = await prisma.service.create({
    data: {
      name: "Давтан үзлэг",
      durationMin: 20,
      price: 25000,
      departmentId: pediatric.id,
      isActive: true,
    },
  });

  await prisma.doctorSchedule.createMany({
    data: [
      { doctorId: doctor1.id, dayOfWeek: 1, startTime: "09:00", endTime: "18:00", slotMinutes: 30, isActive: true },
      { doctorId: doctor1.id, dayOfWeek: 2, startTime: "09:00", endTime: "18:00", slotMinutes: 30, isActive: true },
      { doctorId: doctor2.id, dayOfWeek: 1, startTime: "10:00", endTime: "16:00", slotMinutes: 30, isActive: true },
      { doctorId: doctor2.id, dayOfWeek: 3, startTime: "10:00", endTime: "16:00", slotMinutes: 30, isActive: true },
    ],
  });

  const patient1 = await prisma.patient.create({
    data: {
      registerNo: "P-1001",
      firstName: "Бат",
      lastName: "Эрдэнэ",
      phone: "+976-99001111",
      birthDate: new Date("2019-05-04T00:00:00Z"),
      gender: Gender.MALE,
      address: "Улаанбаатар, Сүхбаатар",
    },
  });

  const patient2 = await prisma.patient.create({
    data: {
      registerNo: "P-1002",
      firstName: "Гэрэл",
      lastName: "Оюун",
      phone: "+976-99002222",
      birthDate: new Date("2017-07-18T00:00:00Z"),
      gender: Gender.FEMALE,
      address: "Улаанбаатар, Хан-Уул",
    },
  });

  const patient4 = await prisma.patient.create({
    data: {
      registerNo: "P-1004",
      firstName: "Анхиа",
      lastName: "Сүхбат",
      phone: "+976-99004444",
      birthDate: new Date("2016-02-17T00:00:00Z"),
      gender: Gender.FEMALE,
      address: "Улаанбаатар, Чингэлтэй",
    },
  });

  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);

  await prisma.appointment.createMany({
    data: [
      {
        appointmentDate: today,
        startTime: "09:00",
        endTime: "09:30",
        patientId: patient1.id,
        doctorId: doctor1.id,
        serviceId: service1.id,
        status: AppointmentStatus.BOOKED,
      },
      {
        appointmentDate: today,
        startTime: "09:30",
        endTime: "10:00",
        patientId: patient2.id,
        doctorId: doctor1.id,
        serviceId: service2.id,
        status: AppointmentStatus.CONFIRMED,
      },
      {
        appointmentDate: tomorrow,
        startTime: "10:00",
        endTime: "10:30",
        patientId: patient4.id,
        doctorId: doctor1.id,
        serviceId: service1.id,
        status: AppointmentStatus.BOOKED,
      },
    ],
  });

  await prisma.auditLog.createMany({
    data: [
      { userId: admin.id, action: "login", entity: "User", entityId: admin.id, details: "Админ системд нэвтэрсэн" },
      { userId: manager.id, action: "create appointment", entity: "Appointment", details: "Эхний цаг захиалга үүсгэв" },
      { userId: doctorUser.id, action: "update appointment status", entity: "Appointment", details: "Ирсэн төлөвийг шинэчлэх" },
    ],
  });

  await prisma.setting.createMany({
    data: [
      { key: "clinic_name", value: "Kido Kids Эмнэлэг" },
      { key: "clinic_phone", value: "+976-7000-0000" },
      { key: "clinic_address", value: "Улаанбаатар, Сүхбаатар дүүрэг" },
      { key: "working_hours", value: "09:00-18:00" },
    ],
  });

  console.log("Seed data inserted successfully.");
  console.log("Demo logins: admin / Admin123!, manager / Manager123!, doctor / Doctor123!");
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
