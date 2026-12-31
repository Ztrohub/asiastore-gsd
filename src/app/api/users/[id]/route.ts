import { NextRequest, NextResponse } from "next/server";
import { authorizeSession } from "@/lib/auth/authorize";
import { hashPassword } from "@/lib/auth/password";
import { findPasswordError } from "@/lib/auth/user-input";
import { prisma } from "@/lib/db/prisma";

const fail = (message: string, status: number) => NextResponse.json({ ok: false, message }, { status });

// Accounts are switched off, never deleted, so past sales and logins keep their owner.
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await authorizeSession();
  if (!session) return fail("Sesi tidak valid. Login ulang.", 401);
  if (session.role !== "OWNER") return fail("Hanya untuk owner.", 403);

  const { id } = await params;
  const target = await prisma.user.findUnique({ where: { id }, select: { role: true } });
  if (!target) return fail("Akun tidak ditemukan.", 404);
  if (target.role !== "CASHIER") return fail("Hanya akun kasir yang bisa diubah di sini.", 403);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const isActive = typeof body?.isActive === "boolean" ? body.isActive : undefined;
  const password = body?.password;
  if (password !== undefined) {
    const passwordError = findPasswordError(password);
    if (passwordError) return fail(passwordError, 400);
  }
  if (isActive === undefined && password === undefined) return fail("Tidak ada perubahan.", 400);

  const user = await prisma.user.update({
    where: { id },
    data: {
      isActive,
      // A new passwordVersion ends every session that used the old password.
      ...(password !== undefined
        ? {
            passwordHash: await hashPassword(password as string),
            passwordVersion: { increment: 1 },
            lastCredentialChangeAt: new Date(),
          }
        : {}),
    },
    select: { id: true, username: true, role: true, isActive: true },
  });
  return NextResponse.json({ ok: true, user });
}
