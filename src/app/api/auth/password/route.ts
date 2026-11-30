import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";

import { createSessionToken, getSignedInAccount } from "@/lib/auth";
import { lockedForSeconds, lockedMessage, recordFailure, recordSuccess, throttlePolicies } from "@/lib/auth-throttle";
import { newPasswordProblem } from "@/lib/password-policy";
import { roleHomePath } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const schema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().max(200),
});

/** Change the signed-in user's own password. Works for accounts that must change it first. */
export async function POST(request: Request) {
  const account = await getSignedInAccount();
  if (!account) return NextResponse.json({ error: "Нэвтрэх шаардлагатай." }, { status: 401 });
  const { user } = account;

  try {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Одоогийн болон шинэ нууц үгээ оруулна уу." }, { status: 400 });
    const { currentPassword, newPassword } = parsed.data;

    const throttleKeys = [{ key: `login-user:${user.username.toLowerCase()}`, policy: throttlePolicies.user }];
    const locked = await lockedForSeconds(throttleKeys);
    if (locked > 0) return NextResponse.json({ error: lockedMessage(locked) }, { status: 429, headers: { "Retry-After": String(locked) } });

    const stored = await prisma.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
    if (!stored || !(await bcrypt.compare(currentPassword, stored.passwordHash))) {
      await recordFailure(throttleKeys);
      return NextResponse.json({ error: "Одоогийн нууц үг буруу байна." }, { status: 401 });
    }
    await recordSuccess(throttleKeys);

    const problem = newPasswordProblem(newPassword, { username: user.username, currentPassword });
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });

    const passwordHash = await bcrypt.hash(newPassword, 10);
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.user.updateMany({
        // Fails if the account changed since this request was authorized.
        where: { id: user.id, isActive: true, sessionVersion: user.sessionVersion ?? 0 },
        data: { passwordHash, mustChangePassword: false, sessionVersion: { increment: 1 } },
      });
      if (result.count !== 1) return null;
      await tx.auditLog.create({ data: { userId: user.id, action: "PASSWORD_CHANGED", entity: "User", entityId: user.id } });
      return tx.user.findUniqueOrThrow({ where: { id: user.id }, select: { sessionVersion: true } });
    });
    if (!updated) return NextResponse.json({ error: "Бүртгэл өөрчлөгдсөн байна. Дахин нэвтэрнэ үү." }, { status: 409 });

    // Other devices are signed out by the new session version; keep this one signed in.
    const token = await createSessionToken({ ...user, sessionVersion: updated.sessionVersion });
    const response = NextResponse.json({ success: true, redirectTo: roleHomePath(user.role) });
    response.cookies.set("session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return response;
  } catch (error) {
    console.error("Change password failed:", error);
    return NextResponse.json({ error: "Нууц үг солих үед алдаа гарлаа." }, { status: 500 });
  }
}
