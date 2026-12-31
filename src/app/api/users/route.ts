import { NextRequest, NextResponse } from "next/server";
import { authorizeSession } from "@/lib/auth/authorize";
import { hashPassword } from "@/lib/auth/password";
import { findPasswordError, findUsernameError } from "@/lib/auth/user-input";
import { prisma } from "@/lib/db/prisma";

const fail = (message: string, status: number) => NextResponse.json({ ok: false, message }, { status });

export async function GET() {
  const session = await authorizeSession();
  if (!session) return fail("Sesi tidak valid. Login ulang.", 401);
  if (session.role !== "OWNER") return fail("Hanya untuk owner.", 403);

  const users = await prisma.user.findMany({
    orderBy: [{ role: "asc" }, { username: "asc" }],
    select: { id: true, username: true, role: true, isActive: true },
  });
  return NextResponse.json({ ok: true, users });
}

// Creates cashier accounts only. Owner accounts are made with the seed script.
export async function POST(request: NextRequest) {
  const session = await authorizeSession();
  if (!session) return fail("Sesi tidak valid. Login ulang.", 401);
  if (session.role !== "OWNER") return fail("Hanya untuk owner.", 403);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const inputError = findUsernameError(username) ?? findPasswordError(body?.password);
  if (inputError) return fail(inputError, 400);

  const existing = await prisma.user.findFirst({
    where: { username: { equals: username, mode: "insensitive" } },
    select: { id: true },
  });
  if (existing) return fail("Username sudah dipakai.", 409);

  const user = await prisma.user.create({
    data: { username, role: "CASHIER", passwordHash: await hashPassword(body!.password as string) },
    select: { id: true, username: true, role: true, isActive: true },
  });
  return NextResponse.json({ ok: true, user }, { status: 201 });
}
