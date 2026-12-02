import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { assertAuthConfiguration, changePasswordPath, createSessionToken } from "@/lib/auth";
import { clientIp, lockedForSeconds, lockedMessage, recordFailure, recordSuccess, throttlePolicies } from "@/lib/auth-throttle";
import { roleHomePath } from "@/lib/permissions";

const loginSchema = z.object({
  username: z.string().trim().min(3).max(100),
  password: z.string().min(6).max(200),
});

// One message for every failure, so responses do not reveal which usernames exist.
const invalidCredentials = "Хэрэглэгчийн нэр эсвэл нууц үг буруу байна.";
// Compared when the user does not exist, so both paths take about as long.
const dummyHash = bcrypt.hashSync("timing-equalizer-not-a-password", 10);

// A native form post happens when the button is pressed before the page has
// hydrated. It must never fall back to GET, which would put the password in the
// URL and server logs, so such posts are accepted here and answered with redirects.
function isFormPost(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  return type.includes("application/x-www-form-urlencoded") || type.includes("multipart/form-data");
}

async function readBody(request: Request, formPost: boolean) {
  if (!formPost) return request.json().catch(() => null);
  const form = await request.formData().catch(() => null);
  return form ? { username: form.get("username"), password: form.get("password") } : null;
}

function formRedirect(request: Request, path: string) {
  return NextResponse.redirect(new URL(path, request.url), 303);
}

export async function POST(request: Request) {
  const formPost = isFormPost(request);
  const fail = (error: string, status: number, headers?: Record<string, string>) =>
    formPost
      ? formRedirect(request, `/login?error=${status === 429 ? "locked" : status === 500 ? "server" : "invalid"}`)
      : NextResponse.json({ error }, { status, headers });

  try {
    const parsed = loginSchema.safeParse(await readBody(request, formPost));
    if (!parsed.success) {
      return fail(invalidCredentials, 400);
    }

    const { username, password } = parsed.data;
    const throttleKeys = [
      { key: `login-user:${username.toLowerCase()}`, policy: throttlePolicies.user },
      { key: `login-ip:${clientIp(request)}`, policy: throttlePolicies.ip },
    ];
    const locked = await lockedForSeconds(throttleKeys);
    if (locked > 0) {
      return fail(lockedMessage(locked), 429, { "Retry-After": String(locked) });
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
      return fail(invalidCredentials, 401);
    }

    assertAuthConfiguration();
    // Only the account's counter resets; the client's IP counter keeps counting.
    await recordSuccess(throttleKeys.slice(0, 1));
    const token = await createSessionToken({
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      sessionVersion: user.sessionVersion,
    });

    const redirectTo = user.mustChangePassword ? changePasswordPath : roleHomePath(user.role);
    const response = formPost
      ? formRedirect(request, redirectTo)
      : NextResponse.json({ success: true, redirectTo }, { status: 200 });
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
    return fail("Нэвтрэх үед алдаа гарлаа. Хэсэг хүлээгээд дахин оролдоно уу.", 500);
  }
}
