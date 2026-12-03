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

const createSchema = z.object({ name, durationMin: duration, price });
const updateSchema = z.object({
  id: z.string().min(1),
  name: name.optional(),
  durationMin: duration.optional(),
  price: price.optional(),
  isActive: z.boolean().optional(),
});

class CatalogError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function requireRole(write: boolean) {
  const user = await getCurrentUser();
  if (!user) throw new CatalogError("Нэвтрэх шаардлагатай.", 401);
  const allowed = write ? user.role === "ADMIN" : user.role === "ADMIN" || user.role === "MANAGER";
  if (!allowed) throw new CatalogError("Үйлчилгээ засах эрхгүй байна.", 403);
  return user;
}

function failure(error: unknown) {
  if (error instanceof CatalogError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error("Service catalog change failed:", error);
  return NextResponse.json({ error: "Хадгалах үед алдаа гарлаа." }, { status: 500 });
}

async function assertUniqueServiceName(tx: Prisma.TransactionClient, serviceName: string, exceptId?: string) {
  const duplicate = await tx.service.findFirst({
    where: { name: { equals: serviceName, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  if (duplicate) throw new CatalogError("Ийм нэртэй үйлчилгээ бүртгэлтэй байна.", 409);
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
      await assertUniqueServiceName(tx, input.name);
      const service = await tx.service.create({ data: { name: input.name, durationMin: input.durationMin, price: input.price } });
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
      const before = await tx.service.findUnique({ where: { id: input.id } });
      if (!before) throw new CatalogError("Үйлчилгээ олдсонгүй.", 404);
      if (input.name) await assertUniqueServiceName(tx, input.name, before.id);
      // Changing price or length affects future bookings only; existing ones keep their times and payment orders.
      const after = await tx.service.update({
        where: { id: input.id },
        data: {
          ...(input.name ? { name: input.name } : {}),
          ...(input.durationMin !== undefined ? { durationMin: input.durationMin } : {}),
          ...(input.price !== undefined ? { price: input.price } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
      });
      const snapshot = (service: typeof before) => ({ name: service.name, durationMin: service.durationMin, price: service.price.toString(), isActive: service.isActive });
      await tx.auditLog.create({ data: { userId: user.id, action: "SERVICE_UPDATED", entity: "Service", entityId: input.id, details: JSON.stringify({ from: snapshot(before), to: snapshot(after) }) } });
    });
    return NextResponse.json(await getServiceCatalog());
  } catch (error) {
    return failure(error);
  }
}
