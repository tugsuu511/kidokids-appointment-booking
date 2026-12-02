import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth";
import { finishAttendance, getOpenAttendance, startAttendance } from "@/lib/attendance-queries";

export const runtime = "nodejs";

const actionSchema = z.object({ action: z.enum(["start", "finish"]) });

/** The signed-in employee's shift in progress, if any. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Нэвтэрнэ үү." }, { status: 401 });
  try {
    return NextResponse.json({ open: await getOpenAttendance(user.id) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Load shift failed:", error);
    return NextResponse.json({ error: "Ажлын цагийн төлөвийг уншиж чадсангүй. Дахин оролдоно уу." }, { status: 500 });
  }
}

/** «Ажил эхлэх» / «Ажил дуусгах». Both are idempotent. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Нэвтэрнэ үү." }, { status: 401 });
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Үйлдэл буруу байна." }, { status: 400 });

  try {
    if (parsed.data.action === "start") await startAttendance(user);
    else await finishAttendance(user);
    return NextResponse.json({ open: await getOpenAttendance(user.id) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Shift update failed:", error);
    return NextResponse.json({
      error: parsed.data.action === "start"
        ? "Ажил эхэлсэн цагийг хадгалж чадсангүй. Дахин дарна уу."
        : "Ажил дууссан цагийг хадгалж чадсангүй. Дахин дарна уу.",
    }, { status: 500 });
  }
}
