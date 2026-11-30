import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { assertAuthConfiguration, changePasswordPath, createSessionToken } from "@/lib/auth";
import { clientIp, lockedForSeconds, lockedMessage, recordFailure, recordSuccess, throttlePolicies } from "@/lib/auth-throttle";
import { roleHomePath } from "@/lib/permissions";
import { startAttendance } from "@/lib/attendance-queries";

const loginSchema = z.object({
  username: z.string().trim().min(3).max(100),
  password: z.string().min(6).max(200),
});

// One message for every failure, so responses do not reveal which usernames exist.
const invalidCredentials = "Хэрэглэгчийн нэр эсвэл нууц үг буруу байна.";
// Compared when the user does not exist, so both paths take about as long.
const dummyHash = bcrypt.hashSync("timing-equalizer-not-a-password", 10);

export async function POST(request: Request) {
  try {
    const parsed = loginSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: invalidCredentials }, { status: 400 });
    }

    const { username, password } = parsed.data;
    const throttleKeys = [
      { key: `login-user:${username.toLowerCase()}`, policy: throttlePolicies.user },
      { key: `login-ip:${clientIp(request)}`, policy: throttlePolicies.ip },
    ];
    const locked = await lockedForSeconds(throttleKeys);
    if (locked > 0) {
      return NextResponse.json({ error: lockedMessage(locked) }, { status: 429, headers: { "Retry-After": String(locked) } });
    }

    const user = await prisma.user.findUnique({
      where: { username },
      select: {
        id: true,
        username: true,
        fullName: true,
        passwordHash: true,
        role: true,
        isActive: true,
        sessionVersion: true,
        mustChangePassword: true,
      },
    });

    const isValidPassword = await bcrypt.compare(password, user?.passwordHash ?? dummyHash);
    if (!user || !user.isActive || !isValidPassword) {
      await recordFailure(throttleKeys);
      return NextResponse.json({ error: invalidCredentials }, { status: 401 });
    }

    assertAuthConfiguration();
    // Only the account's counter resets; the client's IP counter keeps counting.
    await recordSuccess(throttleKeys.slice(0, 1));
    const attendance = await startAttendance(user);
    const token = await createSessionToken({
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      sessionVersion: user.sessionVersion,
      attendanceId: attendance.id,
    });

    const redirectTo = user.mustChangePassword ? changePasswordPath : roleHomePath(user.role);
    const response = NextResponse.json({ success: true, redirectTo }, { status: 200 });
    response.cookies.delete("staff-access");
    response.cookies.set("session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return response;
  } catch (error) {
    console.error("Login failed:", error);
    return NextResponse.json({ error: "Нэвтрэх үед алдаа гарлаа." }, { status: 500 });
  }
}
