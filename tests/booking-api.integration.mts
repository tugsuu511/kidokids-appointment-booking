// End-to-end checks for sign-in protection, password changes, doctor schedules,
// bookings, rescheduling, cancellation and patient editing.
// Run against an isolated migrated database and a local server using that same
// database. Explicit test-only settings are required; never falls back to .env:
//   STAFF_TEST_DATABASE_URL, STAFF_TEST_DATABASE_HOST, STAFF_TEST_BASE_URL
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const databaseUrl = process.env.STAFF_TEST_DATABASE_URL;
assert.ok(databaseUrl, "STAFF_TEST_DATABASE_URL must point to an isolated test branch");
assert.equal(new URL(databaseUrl).hostname, process.env.STAFF_TEST_DATABASE_HOST, "Confirm the isolated database hostname");
const base = process.env.STAFF_TEST_BASE_URL ?? "http://localhost:3100";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname), "Tests must target a local server");

const prisma = new PrismaClient({ datasourceUrl: databaseUrl });
const prefix = `book_it_${randomUUID().slice(0, 8)}`;
const password = `Test-${randomUUID()}-9`;
const hash = await bcrypt.hash(password, 10);
// A per-run client address, so the per-IP limit of other runs cannot interfere.
const clientIp = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
const phone = `8${Date.now().toString().slice(-7)}`;
const userIds: string[] = [];
const doctorIds: string[] = [];
let serviceId: string | undefined;
let inactiveServiceId: string | undefined;
let departmentId: string | undefined;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- response shapes vary per route; assertions check them.
type Result = { status: number; data: any; cookies: string; headers: Headers };

async function call(path: string, method = "GET", body?: object, cookie = "", ip = clientIp): Promise<Result> {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie, "X-Forwarded-For": ip },
    ...(body ? { body: JSON.stringify(body) } : {}),
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  const isJson = response.headers.get("content-type")?.includes("application/json");
  return {
    status: response.status,
    data: isJson ? await response.json() : await response.text(),
    cookies: response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; "),
    headers: response.headers,
  };
}

async function login(username: string, value = password) {
  const result = await call("/api/auth/login", "POST", { username, password: value });
  assert.equal(result.status, 200, `${username} can sign in`);
  return result.cookies;
}

function ulaanbaatarToday() {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Ulaanbaatar", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
function addDays(value: string, days: number) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
const today = ulaanbaatarToday();
let monday = addDays(today, 7);
while (new Date(`${monday}T00:00:00Z`).getUTCDay() !== 1) monday = addDays(monday, 1);
const tuesday = addDays(monday, 1);
const sunday = addDays(monday, -1);
const yesterday = addDays(today, -1);

try {
  // ---------------------------------------------------------------- fixtures
  const [admin, manager, doctorUser, lockUser, flaggedUser] = await Promise.all([
    prisma.user.create({ data: { username: `${prefix}_admin`, fullName: "Test admin", passwordHash: hash, role: "ADMIN" } }),
    prisma.user.create({ data: { username: `${prefix}_manager`, fullName: "Test manager", passwordHash: hash, role: "MANAGER" } }),
    prisma.user.create({ data: { username: `${prefix}_doctor`, fullName: "Test doctor", passwordHash: hash, role: "DOCTOR" } }),
    prisma.user.create({ data: { username: `${prefix}_lock`, fullName: "Test lockout", passwordHash: hash, role: "MANAGER" } }),
    prisma.user.create({ data: { username: `${prefix}_flag`, fullName: "Test flagged", passwordHash: hash, role: "MANAGER", mustChangePassword: true } }),
  ]);
  userIds.push(admin.id, manager.id, doctorUser.id, lockUser.id, flaggedUser.id);
  const doctor = await prisma.doctor.create({ data: { fullName: `${prefix} doctor`, phone: "99000001", userId: doctorUser.id } });
  const otherDoctor = await prisma.doctor.create({ data: { fullName: `${prefix} other`, phone: "99000002" } });
  doctorIds.push(doctor.id, otherDoctor.id);
  const department = await prisma.department.create({ data: { name: `${prefix} department` } });
  departmentId = department.id;
  serviceId = (await prisma.service.create({ data: { name: `${prefix} service`, durationMin: 30, price: 10000, departmentId } })).id;
  inactiveServiceId = (await prisma.service.create({ data: { name: `${prefix} retired`, durationMin: 30, price: 10000, departmentId, isActive: false } })).id;

  // ------------------------------------------------------- sign-in throttle
  const unknown = await call("/api/auth/login", "POST", { username: `${prefix}_nobody`, password: "Wrong-password-1" });
  const wrong = await call("/api/auth/login", "POST", { username: lockUser.username, password: "Wrong-password-1" });
  assert.equal(unknown.status, 401);
  assert.equal(wrong.status, 401);
  assert.equal(unknown.data.error, wrong.data.error, "unknown user and wrong password are indistinguishable");
  for (let attempt = 2; attempt <= 5; attempt++) {
    assert.equal((await call("/api/auth/login", "POST", { username: lockUser.username, password: "Wrong-password-1" })).status, 401);
  }
  const locked = await call("/api/auth/login", "POST", { username: lockUser.username, password });
  assert.equal(locked.status, 429, "the correct password is refused once the account is locked");
  assert.ok(Number(locked.headers.get("retry-after")) > 0);
  const otherClient = await call("/api/auth/login", "POST", { username: lockUser.username, password }, "", "203.0.113.9");
  assert.equal(otherClient.status, 429, "the lock follows the account, not the client address");
  console.log("ok: sign-in failures share one message and lock the account after 5 attempts");

  // ------------------------------------------------- forced password change
  const flaggedLogin = await call("/api/auth/login", "POST", { username: flaggedUser.username, password });
  assert.equal(flaggedLogin.status, 200);
  assert.equal(flaggedLogin.data.redirectTo, "/change-password");
  const flaggedCookie = flaggedLogin.cookies;
  assert.equal((await call(`/api/appointments?date=${monday}`, "GET", undefined, flaggedCookie)).status, 401, "no clinic data before the change");
  const dashboard = await call("/dashboard", "GET", undefined, flaggedCookie);
  assert.ok([307, 308].includes(dashboard.status) || String(dashboard.data).includes("/change-password"), "pages send the user to the change form");
  assert.equal((await call("/change-password", "GET", undefined, flaggedCookie)).status, 200);
  assert.equal((await call("/api/auth/password", "POST", { currentPassword: password, newPassword: "short1" }, flaggedCookie)).status, 400);
  assert.equal((await call("/api/auth/password", "POST", { currentPassword: password, newPassword: "Manager123!" }, flaggedCookie)).status, 400, "published seed passwords are refused");
  assert.equal((await call("/api/auth/password", "POST", { currentPassword: "Wrong-password-1", newPassword: "Fresh-pass-42" }, flaggedCookie)).status, 401);
  const changed = await call("/api/auth/password", "POST", { currentPassword: password, newPassword: "Fresh-pass-42" }, flaggedCookie);
  assert.equal(changed.status, 200);
  assert.equal((await call("/api/auth/session", "GET", undefined, changed.cookies)).status, 200, "the new session works");
  assert.equal((await call("/api/auth/session", "GET", undefined, flaggedCookie)).status, 401, "the old session is revoked");
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: flaggedUser.id } })).mustChangePassword, false);
  await login(flaggedUser.username, "Fresh-pass-42");
  console.log("ok: a flagged account must change its password before any access");

  const managerCookie = await login(manager.username);
  const doctorCookie = await login(doctorUser.username);

  // ------------------------------------------------------------- schedules
  assert.equal((await call("/api/doctor-schedules", "PUT", { doctorId: doctor.id, windows: [] }, doctorCookie)).status, 403, "doctors cannot edit schedules");
  assert.equal((await call("/api/doctor-schedules", "PUT", { doctorId: doctor.id, windows: [{ dayOfWeek: 1, startTime: "12:00", endTime: "09:00" }] }, managerCookie)).status, 400);
  const saved = await call("/api/doctor-schedules", "PUT", {
    doctorId: doctor.id,
    windows: [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, startTime: "09:00", endTime: "12:00" })),
  }, managerCookie);
  assert.equal(saved.status, 200);
  assert.equal(saved.data.schedules.length, 7, "five working days plus two stored days off");
  const availability = await call(`/api/appointments?doctorId=${doctor.id}&date=${monday}`, "GET", undefined, managerCookie);
  assert.deepEqual(availability.data.workingHours, { configured: true, windows: [{ startTime: "09:00", endTime: "12:00" }] });
  console.log("ok: weekly schedule saved and returned with availability");

  // -------------------------------------------------------------- bookings
  const book = (overrides: Record<string, unknown>) => call("/api/appointments", "POST", {
    appointmentDate: monday, startTime: "09:00", endTime: "09:30", patientLastName: "Бат", patientFirstName: `${prefix}A`,
    patientPhone: phone, doctorId: doctor.id, serviceId, ...overrides,
  }, managerCookie);

  const first = await book({});
  assert.equal(first.status, 201);
  const firstPatientId = first.data.appointment.patientId;
  assert.equal((await book({ startTime: "09:00", endTime: "09:30" })).status, 409, "overlap");
  assert.equal((await book({ startTime: "12:00", endTime: "12:30" })).status, 400, "after working hours");
  assert.match((await book({ appointmentDate: sunday })).data.error, /ажиллахгүй/, "day off");
  assert.equal((await book({ appointmentDate: yesterday })).status, 400, "past date");
  assert.equal((await book({ startTime: "10:00", endTime: "10:30", serviceId: inactiveServiceId })).status, 400, "inactive service");
  assert.equal((await book({ startTime: "10:00", endTime: "10:30", patientId: "does-not-exist" })).status, 404, "unknown patientId");
  assert.equal((await book({ appointmentDate: monday, doctorId: "missing-doctor" })).status, 400, "unknown doctor");
  console.log("ok: bookings respect hours, days off, past dates, overlaps and inactive records");

  const samePatient = await book({ startTime: "10:00", endTime: "10:30" });
  assert.equal(samePatient.status, 201);
  assert.equal(samePatient.data.appointment.patientId, firstPatientId, "same name and phone reuse the record");
  const sibling = await book({ startTime: "10:30", endTime: "11:00", patientFirstName: `${prefix}B` });
  assert.equal(sibling.status, 201);
  assert.notEqual(sibling.data.appointment.patientId, firstPatientId, "a sibling sharing the phone gets their own record");
  const patient = await prisma.patient.findUniqueOrThrow({ where: { id: firstPatientId } });
  assert.equal(patient.lastName, "Бат");
  assert.equal(patient.firstName, `${prefix}A`);
  console.log("ok: family name and given name are stored separately; siblings are not merged");

  // ------------------------------------------------------------ reschedule
  const firstId = first.data.appointment.id;
  const move = (body: Record<string, unknown>, cookie = managerCookie) => call("/api/appointments", "PATCH", { action: "reschedule", id: firstId, appointmentDate: monday, ...body }, cookie);
  assert.equal((await move({ startTime: "11:30", endTime: "12:00" }, doctorCookie)).status, 403, "doctors cannot reschedule");
  assert.equal((await move({ startTime: "10:00", endTime: "10:30" })).status, 409, "into another booking");
  assert.equal((await move({ startTime: "12:00", endTime: "12:30" })).status, 400, "outside hours");
  const moved = await move({ appointmentDate: tuesday, startTime: "11:30", endTime: "12:00" });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.appointment.startTime, "11:30");
  assert.equal(moved.data.appointment.id, firstId, "the booking keeps its identity");
  assert.equal((await book({ startTime: "09:00", endTime: "09:30", patientFirstName: `${prefix}C` })).status, 201, "the old slot is free again");
  const rescheduleAudit = await prisma.auditLog.findFirst({ where: { entityId: firstId, action: "APPOINTMENT_RESCHEDULED" } });
  assert.ok(rescheduleAudit?.details?.includes(monday) && rescheduleAudit.details.includes(tuesday));
  assert.equal((await move({ doctorId: otherDoctor.id, appointmentDate: tuesday, startTime: "15:00", endTime: "15:30" })).status, 200, "a doctor without a schedule is unrestricted");
  console.log("ok: rescheduling checks the new slot, frees the old one and is audited");

  // ---------------------------------------------------------------- cancel
  assert.equal((await call("/api/appointments", "PATCH", { id: firstId, status: "CANCELLED" }, managerCookie)).status, 400, "reason required");
  const cancelled = await call("/api/appointments", "PATCH", { id: firstId, status: "CANCELLED", cancellationReason: "Эцэг эх нь цуцалсан" }, managerCookie);
  assert.equal(cancelled.status, 200);
  const cancelledRow = await prisma.appointment.findUniqueOrThrow({ where: { id: firstId } });
  assert.equal(cancelledRow.cancellationReason, "Эцэг эх нь цуцалсан");
  assert.ok(cancelledRow.cancelledAt);
  assert.equal((await move({ startTime: "11:00", endTime: "11:30" })).status, 409, "cancelled bookings cannot move");
  const listed = await call(`/api/appointments?date=${tuesday}`, "GET", undefined, managerCookie);
  assert.equal(listed.data.appointments.find((item: { id: string }) => item.id === firstId)?.cancellationReason, "Эцэг эх нь цуцалсан");
  console.log("ok: cancellation requires and stores a reason");

  // -------------------------------------------------------------- patients
  const patients = await call(`/api/patients?q=${encodeURIComponent(prefix)}`, "GET", undefined, managerCookie);
  assert.equal(patients.status, 200, "managers can list patients");
  assert.ok(patients.data.total >= 3);
  const edited = await call(`/api/patients/${firstPatientId}`, "PATCH", { lastName: "Дорж", birthDate: "2020-05-01" }, managerCookie);
  assert.equal(edited.status, 200);
  assert.equal(edited.data.patient.lastName, "Дорж");
  assert.equal(edited.data.patient.birthDate, "2020-05-01");
  const patientAudit = await prisma.auditLog.findFirst({ where: { entityId: firstPatientId, action: "PATIENT_UPDATED" } });
  assert.deepEqual(JSON.parse(patientAudit!.details!).fields.sort(), ["birthDate", "lastName"]);
  assert.ok(!patientAudit!.details!.includes("Дорж"), "audit stores field names, not personal values");
  assert.equal((await call(`/api/patients/${firstPatientId}`, "PATCH", { firstName: "" }, managerCookie)).status, 400);
  const outsider = await prisma.patient.create({ data: { firstName: `${prefix}X`, lastName: "", phone } });
  assert.equal((await call(`/api/patients/${outsider.id}`, "PATCH", { lastName: "Z" }, doctorCookie)).status, 404, "doctors edit only their own patients");
  console.log("ok: managers can find and correct patients; doctors are limited to their own");

  // ------------------------------------------------------ service catalog
  const adminCookie = await login(admin.username);
  assert.equal((await call("/api/services", "GET", undefined, managerCookie)).status, 200, "managers can read the catalog");
  assert.equal((await call("/api/services", "POST", { kind: "department", name: `${prefix} new dept` }, managerCookie)).status, 403, "only admins edit it");
  const createdDepartment = await call("/api/services", "POST", { kind: "department", name: `${prefix} new dept` }, adminCookie);
  assert.equal(createdDepartment.status, 201);
  assert.equal((await call("/api/services", "POST", { kind: "department", name: `${prefix} new dept` }, adminCookie)).status, 409, "duplicate department");
  const newDepartmentId = createdDepartment.data.departments.find((item: { name: string }) => item.name === `${prefix} new dept`).id;
  assert.equal((await call("/api/services", "POST", { kind: "service", name: `${prefix} short`, durationMin: 7, price: 5000, departmentId: newDepartmentId }, adminCookie)).status, 400, "5-minute steps");
  const createdService = await call("/api/services", "POST", { kind: "service", name: `${prefix} short`, durationMin: 20, price: 5000, departmentId: newDepartmentId }, adminCookie);
  assert.equal(createdService.status, 201);
  assert.equal((await call("/api/services", "POST", { kind: "service", name: `${prefix} SHORT`, durationMin: 20, price: 5000, departmentId: newDepartmentId }, adminCookie)).status, 409, "duplicate service name in a department");
  const shortServiceId = createdService.data.departments.find((item: { id: string }) => item.id === newDepartmentId).services[0].id;
  const repriced = await call("/api/services", "PATCH", { kind: "service", id: shortServiceId, price: 7500, durationMin: 15 }, adminCookie);
  assert.equal(repriced.status, 200);
  const repricedRow = await prisma.service.findUniqueOrThrow({ where: { id: shortServiceId } });
  assert.equal(repricedRow.price.toString(), "7500");
  assert.equal(repricedRow.durationMin, 15);
  assert.ok(await prisma.auditLog.findFirst({ where: { entityId: shortServiceId, action: "SERVICE_UPDATED" } }));
  assert.equal((await book({ startTime: "11:00", endTime: "11:15", serviceId: shortServiceId, patientFirstName: `${prefix}E` })).status, 201, "a 15-minute service books a 15-minute slot");
  assert.equal((await call("/api/services", "PATCH", { kind: "department", id: newDepartmentId, isActive: false }, adminCookie)).status, 200);
  assert.equal((await book({ startTime: "11:15", endTime: "11:30", serviceId: shortServiceId, patientFirstName: `${prefix}F` })).status, 400, "services of an inactive department cannot be booked");
  console.log("ok: admins manage departments and services; inactive departments cannot be booked");

  // ------------------------------------------------------- clear schedule
  assert.equal((await call("/api/doctor-schedules", "PUT", { doctorId: doctor.id, windows: null }, managerCookie)).status, 200);
  assert.equal((await book({ startTime: "16:00", endTime: "16:30", patientFirstName: `${prefix}D` })).status, 201, "a cleared schedule no longer restricts bookings");
  console.log("ok: clearing a schedule removes the restriction");
} finally {
  const patientIds = (await prisma.patient.findMany({ where: { phone }, select: { id: true } })).map((item) => item.id);
  await prisma.appointment.deleteMany({ where: { OR: [{ doctorId: { in: doctorIds } }, { patientId: { in: patientIds } }] } });
  await prisma.patient.deleteMany({ where: { id: { in: patientIds } } });
  await prisma.auditLog.deleteMany({ where: { OR: [{ userId: { in: userIds } }, { entityId: { in: [...userIds, ...doctorIds, ...patientIds] } }] } });
  await prisma.doctorSchedule.deleteMany({ where: { doctorId: { in: doctorIds } } });
  await prisma.doctor.deleteMany({ where: { id: { in: doctorIds } } });
  const testServiceIds = (await prisma.service.findMany({ where: { OR: [{ name: { startsWith: prefix } }, { id: { in: [serviceId, inactiveServiceId].filter(Boolean) as string[] } }] }, select: { id: true } })).map((item) => item.id);
  await prisma.auditLog.deleteMany({ where: { entityId: { in: testServiceIds } } });
  await prisma.service.deleteMany({ where: { id: { in: testServiceIds } } });
  const testDepartmentIds = (await prisma.department.findMany({ where: { OR: [{ name: { startsWith: prefix } }, ...(departmentId ? [{ id: departmentId }] : [])] }, select: { id: true } })).map((item) => item.id);
  await prisma.auditLog.deleteMany({ where: { entityId: { in: testDepartmentIds } } });
  await prisma.department.deleteMany({ where: { id: { in: testDepartmentIds } } });
  await prisma.attendance.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.authThrottle.deleteMany({ where: { OR: [{ key: { contains: prefix } }, { key: { in: [`login-ip:${clientIp}`, "login-ip:203.0.113.9"] } }] } });
  await prisma.$disconnect();
}
