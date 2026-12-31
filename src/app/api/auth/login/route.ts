import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import {
  encodeSession,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/auth/server-session";
import {
  clearLoginFailures,
  getLoginBlockSeconds,
  recordLoginFailure,
} from "@/lib/auth/login-throttle";
import { verifyPassword } from "@/lib/auth/password";

// Never matches a password. It makes an unknown username take as long as a known one.
const UNKNOWN_USER_HASH = `${"0".repeat(32)}:${"0".repeat(128)}`;

type LoginRequestBody = {
  username?: string;
  password?: string;
};

export async function POST(request: NextRequest) {
  let body: LoginRequestBody | null;
  try {
    body = (await request.json()) as LoginRequestBody | null;
  } catch {
    body = null;
  }
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (!username || !password) {
    return NextResponse.json(
      { ok: false, message: "Username dan password wajib diisi." },
      { status: 400 },
    );
  }

  const address =
    request.headers.get("x-forwarded-for") ?? request.headers.get("x-real-ip") ?? null;
  const blockedSeconds = getLoginBlockSeconds(username, address ?? "");
  if (blockedSeconds > 0) {
    return NextResponse.json(
      {
        ok: false,
        message: `Terlalu banyak percobaan. Coba lagi dalam ${Math.ceil(blockedSeconds / 60)} menit.`,
      },
      { status: 429, headers: { "Retry-After": String(blockedSeconds) } },
    );
  }

  const user = await prisma.user.findUnique({ where: { username } });
  // The same answer for an unknown name, an inactive account and a wrong password, so the
  // login form does not reveal which usernames exist.
  const valid = await verifyPassword(password, user?.passwordHash ?? UNKNOWN_USER_HASH);
  if (!user || !user.isActive || !valid) {
    recordLoginFailure(username, address ?? "");
    return NextResponse.json(
      { ok: false, message: "Username atau password tidak valid." },
      { status: 401 },
    );
  }

  clearLoginFailures(username, address ?? "");

  await prisma.loginAudit.create({
    data: {
      userId: user.id,
      isOffline: false,
      ipAddress: address,
      userAgent: request.headers.get("user-agent"),
    },
  });

  const token = encodeSession({
    userId: user.id,
    username: user.username,
    role: user.role,
    passwordVersion: user.passwordVersion,
    issuedAt: Date.now(),
  });

  const response = NextResponse.json({
    ok: true,
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      passwordVersion: user.passwordVersion,
    },
  });

  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });

  return response;
}
