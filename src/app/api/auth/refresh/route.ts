import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  decodeSession,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/auth/server-session";
import { prisma } from "@/lib/db/prisma";

// Online check + sliding session refresh.
// 200: server reachable, session still valid, cookie re-issued with a fresh 7-day max age.
// 401: server reachable, but session is missing/invalid/revoked (user must log in again).
// Network failure on the client side means the server is not reachable.
export async function POST() {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const session = token ? decodeSession(token) : null;
  if (!token || !session) {
    return NextResponse.json({ ok: false, authenticated: false }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { isActive: true, role: true, username: true, passwordVersion: true },
  });
  if (
    !user ||
    !user.isActive ||
    user.role !== session.role ||
    user.username !== session.username ||
    user.passwordVersion !== session.passwordVersion
  ) {
    return NextResponse.json({ ok: false, authenticated: false }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true, authenticated: true });
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  return response;
}
