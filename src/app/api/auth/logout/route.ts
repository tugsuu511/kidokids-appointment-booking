import { NextResponse } from "next/server";

// Signing out only ends the session. Working time is recorded separately with
// «Ажил эхлэх / Ажил дуусгах», so a lunch-time logout does not end the shift.
// Logout changes session state, so GET/prefetch requests must never execute it.
export async function POST(request: Request) {
  const response = NextResponse.redirect(new URL("/login", request.url), 303);
  response.cookies.delete("staff-access");
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set("session", "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  return response;
}
