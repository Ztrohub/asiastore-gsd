import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { decodeSession, SESSION_COOKIE_NAME } from "@/lib/auth/server-session";
import { prisma } from "@/lib/db/prisma";

type PrintBody = {
  receiptText?: string;
};

// Only the bridge address from server settings is used. The client cannot choose
// the destination, so this route cannot be used to reach other internal addresses.
async function authorizeSession() {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const session = decodeSession(token);
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, isActive: true, role: true, passwordVersion: true },
  });
  if (!user || !user.isActive) return null;
  if (user.passwordVersion !== session.passwordVersion || user.role !== session.role) return null;
  return session;
}

export async function POST(request: NextRequest) {
  const session = await authorizeSession();
  if (!session) {
    return NextResponse.json({ ok: false, message: "Unauthorized" }, { status: 401 });
  }

  let body: PrintBody;
  try {
    body = (await request.json()) as PrintBody;
  } catch {
    return NextResponse.json({ ok: false, message: "Payload tidak valid." }, { status: 400 });
  }

  const receiptText = body.receiptText?.trim() ?? "";
  if (!receiptText) {
    return NextResponse.json({ ok: false, message: "Receipt kosong." }, { status: 400 });
  }

  const bridgeUrl = process.env.PRINT_BRIDGE_URL?.trim();
  if (!bridgeUrl) {
    return NextResponse.json({
      ok: true,
      fallbackPreview: true,
      message: "PRINT_BRIDGE_URL belum diatur. Fallback ke browser print preview.",
    });
  }

  try {
    const bridgeResponse = await fetch(bridgeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ receiptText }),
      cache: "no-store",
    });

    if (!bridgeResponse.ok) {
      return NextResponse.json(
        { ok: false, message: "Print bridge menolak request." },
        { status: 502 },
      );
    }

    return NextResponse.json({ ok: true, fallbackPreview: false });
  } catch {
    return NextResponse.json(
      { ok: false, message: "Tidak dapat terhubung ke print bridge." },
      { status: 502 },
    );
  }
}
