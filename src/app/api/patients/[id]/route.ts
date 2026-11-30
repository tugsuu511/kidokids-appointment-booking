import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth";
import { dateFromValue } from "@/lib/appointments";
import { getPatientAccessWhere, getPatientDetailsForUser } from "@/lib/patient-queries";
import { normalizeRegisterNo, patientGenderValues } from "@/lib/patients";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const optionalText = (max: number) => z.union([z.string().trim().max(max), z.null()]).optional();

const updateSchema = z.object({
  registerNo: z.union([z.string().transform(normalizeRegisterNo).pipe(z.string().max(20)), z.null()]).optional(),
  lastName: z.string().trim().max(100).optional(),
  firstName: z.string().trim().min(1, "Нэрээ оруулна уу.").max(100).optional(),
  phone: z.string().trim().min(1, "Утасны дугаараа оруулна уу.").max(30).optional(),
  birthDate: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(""), z.null()]).optional(),
  gender: z.union([z.enum(patientGenderValues), z.literal(""), z.null()]).optional(),
  address: optionalText(500),
  notes: optionalText(2000),
});

const auditedFields = ["registerNo", "lastName", "firstName", "phone", "birthDate", "gender", "address", "notes"] as const;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Нэвтрэх шаардлагатай." }, { status: 401 });

  const { id } = await params;
  if (!id || id.length > 100) return NextResponse.json({ error: "Үйлчлүүлэгчийн ID буруу байна." }, { status: 400 });

  const patient = await getPatientDetailsForUser(user, id);
  if (patient === undefined) return NextResponse.json({ error: "Үйлчлүүлэгчийн мэдээлэл харах эрхгүй." }, { status: 403 });
  if (!patient) return NextResponse.json({ error: "Үйлчлүүлэгч олдсонгүй эсвэл танд харах эрх байхгүй." }, { status: 404 });

  return NextResponse.json({ patient }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Нэвтрэх шаардлагатай." }, { status: 401 });

  const { id } = await params;
  if (!id || id.length > 100) return NextResponse.json({ error: "Үйлчлүүлэгчийн ID буруу байна." }, { status: 400 });

  const accessWhere = await getPatientAccessWhere(user);
  if (!accessWhere) return NextResponse.json({ error: "Үйлчлүүлэгчийн мэдээлэл засах эрхгүй." }, { status: 403 });

  try {
    const parsed = updateSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Үйлчлүүлэгчийн мэдээлэл буруу байна." }, { status: 400 });
    }
    const input = parsed.data;
    const birthDate = input.birthDate ? dateFromValue(input.birthDate) : null;
    if (input.birthDate && !birthDate) return NextResponse.json({ error: "Төрсөн огноо буруу байна." }, { status: 400 });

    const data: Prisma.PatientUpdateInput = {
      ...(input.registerNo !== undefined ? { registerNo: input.registerNo || null } : {}),
      ...(input.lastName !== undefined ? { lastName: input.lastName } : {}),
      ...(input.firstName !== undefined ? { firstName: input.firstName } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
      ...(input.birthDate !== undefined ? { birthDate } : {}),
      ...(input.gender !== undefined ? { gender: input.gender || null } : {}),
      ...(input.address !== undefined ? { address: input.address || null } : {}),
      ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
    };

    const updated = await prisma.$transaction(async (tx) => {
      const before = await tx.patient.findFirst({ where: { AND: [{ id }, accessWhere] } });
      if (!before) return null;
      const after = await tx.patient.update({ where: { id }, data });
      const changed = auditedFields.filter((field) => {
        const previous = before[field] instanceof Date ? (before[field] as Date).toISOString() : before[field];
        const next = after[field] instanceof Date ? (after[field] as Date).toISOString() : after[field];
        return previous !== next;
      });
      if (changed.length > 0) {
        // Record which fields changed, not their values: these are personal data.
        await tx.auditLog.create({
          data: { userId: user.id, action: "PATIENT_UPDATED", entity: "Patient", entityId: id, details: JSON.stringify({ fields: changed }) },
        });
      }
      return after;
    });
    if (!updated) return NextResponse.json({ error: "Үйлчлүүлэгч олдсонгүй эсвэл танд засах эрх байхгүй." }, { status: 404 });

    const patient = await getPatientDetailsForUser(user, id);
    return NextResponse.json({ patient });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Энэ РД өөр үйлчлүүлэгч дээр бүртгэлтэй байна." }, { status: 409 });
    }
    console.error("Update patient failed:", error);
    return NextResponse.json({ error: "Үйлчлүүлэгчийн мэдээлэл хадгалах үед алдаа гарлаа." }, { status: 500 });
  }
}
