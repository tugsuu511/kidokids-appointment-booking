import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getServiceCatalog } from "@/lib/service-catalog";

export const runtime = "nodejs";

const name = z.string().trim().min(2, "Нэр дор хаяж 2 тэмдэгт байна.").max(100);
const duration = z.coerce.number().int().min(5, "Үргэлжлэх хугацаа 5–240 минут байна.").max(240, "Үргэлжлэх хугацаа 5–240 минут байна.")
  .refine((value) => value % 5 === 0, "Үргэлжлэх хугацааг 5 минутын алхмаар оруулна уу.");
const price = z.coerce.number().min(0, "Үнэ сөрөг байж болохгүй.").max(100_000_000);

const createSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("department"), name }),
  z.object({ kind: z.literal("service"), name, durationMin: duration, price, departmentId: z.string().min(1) }),
]);
const updateSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("department"), id: z.string().min(1), name: name.optional(), isActive: z.boolean().optional() }),
  z.object({
    kind: z.literal("service"),
    id: z.string().min(1),
    name: name.optional(),
    durationMin: duration.optional(),
    price: price.optional(),
    departmentId: z.string().min(1).optional(),
    isActive: z.boolean().optional(),
  }),
]);

class CatalogError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function requireRole(write: boolean) {
  const user = await getCurrentUser();
  if (!user) throw new CatalogError("Нэвтрэх шаардлагатай.", 401);
  const allowed = write ? user.role === "ADMIN" : user.role === "ADMIN" || user.role === "MANAGER";
  if (!allowed) throw new CatalogError("Тасаг, үйлчилгээ засах эрхгүй байна.", 403);
  return user;
}

function failure(error: unknown) {
  if (error instanceof CatalogError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return NextResponse.json({ error: "Ийм нэртэй тасаг бүртгэлтэй байна." }, { status: 409 });
  }
  console.error("Service catalog change failed:", error);
  return NextResponse.json({ error: "Хадгалах үед алдаа гарлаа." }, { status: 500 });
}

async function assertUniqueServiceName(tx: Prisma.TransactionClient, departmentId: string, serviceName: string, exceptId?: string) {
  const duplicate = await tx.service.findFirst({
    where: { departmentId, name: { equals: serviceName, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  if (duplicate) throw new CatalogError("Энэ тасагт ийм нэртэй үйлчилгээ байна.", 409);
}

export async function GET() {
  try {
    await requireRole(false);
    return NextResponse.json(await getServiceCatalog(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole(true);
    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Мэдээлэл буруу байна." }, { status: 400 });
    const input = parsed.data;

    await prisma.$transaction(async (tx) => {
      if (input.kind === "department") {
        const department = await tx.department.create({ data: { name: input.name } });
        await tx.auditLog.create({ data: { userId: user.id, action: "DEPARTMENT_CREATED", entity: "Department", entityId: department.id, details: JSON.stringify({ name: input.name }) } });
        return;
      }
      const department = await tx.department.findUnique({ where: { id: input.departmentId }, select: { id: true } });
      if (!department) throw new CatalogError("Тасаг олдсонгүй.", 404);
      await assertUniqueServiceName(tx, input.departmentId, input.name);
      const service = await tx.service.create({ data: { name: input.name, durationMin: input.durationMin, price: input.price, departmentId: input.departmentId } });
      await tx.auditLog.create({ data: { userId: user.id, action: "SERVICE_CREATED", entity: "Service", entityId: service.id, details: JSON.stringify({ name: input.name, durationMin: input.durationMin, price: input.price }) } });
    });
    return NextResponse.json(await getServiceCatalog(), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireRole(true);
    const parsed = updateSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Мэдээлэл буруу байна." }, { status: 400 });
    const input = parsed.data;

    await prisma.$transaction(async (tx) => {
      if (input.kind === "department") {
        const before = await tx.department.findUnique({ where: { id: input.id } });
        if (!before) throw new CatalogError("Тасаг олдсонгүй.", 404);
        const after = await tx.department.update({ where: { id: input.id }, data: { ...(input.name ? { name: input.name } : {}), ...(input.isActive !== undefined ? { isActive: input.isActive } : {}) } });
        await tx.auditLog.create({ data: { userId: user.id, action: "DEPARTMENT_UPDATED", entity: "Department", entityId: input.id, details: JSON.stringify({ from: { name: before.name, isActive: before.isActive }, to: { name: after.name, isActive: after.isActive } }) } });
        return;
      }
      const before = await tx.service.findUnique({ where: { id: input.id } });
      if (!before) throw new CatalogError("Үйлчилгээ олдсонгүй.", 404);
      const departmentId = input.departmentId ?? before.departmentId;
      if (input.departmentId && !(await tx.department.findUnique({ where: { id: input.departmentId }, select: { id: true } }))) {
        throw new CatalogError("Тасаг олдсонгүй.", 404);
      }
      if (input.name || input.departmentId) await assertUniqueServiceName(tx, departmentId, input.name ?? before.name, before.id);
      // Changing price or length affects future bookings only; existing ones keep their times and payment orders.
      const after = await tx.service.update({
        where: { id: input.id },
        data: {
          ...(input.name ? { name: input.name } : {}),
          ...(input.durationMin !== undefined ? { durationMin: input.durationMin } : {}),
          ...(input.price !== undefined ? { price: input.price } : {}),
          ...(input.departmentId ? { departmentId: input.departmentId } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
      });
      const snapshot = (service: typeof before) => ({ name: service.name, durationMin: service.durationMin, price: service.price.toString(), departmentId: service.departmentId, isActive: service.isActive });
      await tx.auditLog.create({ data: { userId: user.id, action: "SERVICE_UPDATED", entity: "Service", entityId: input.id, details: JSON.stringify({ from: snapshot(before), to: snapshot(after) }) } });
    });
    return NextResponse.json(await getServiceCatalog());
  } catch (error) {
    return failure(error);
  }
}
