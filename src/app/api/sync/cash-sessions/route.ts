import { NextRequest, NextResponse } from "next/server";
import { authorizeSession } from "@/lib/auth/authorize";
import { isValidCashSession, listCashSessions, saveCashSession } from "@/lib/db/cash-sessions";

export async function GET() {
  if (!(await authorizeSession())) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  return NextResponse.json({ ok: true, sessions: await listCashSessions() });
}

export async function POST(request: NextRequest) {
  if (!(await authorizeSession())) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { session?: unknown } | null;
  if (!isValidCashSession(body?.session)) {
    return NextResponse.json({ ok: false, message: "Data kas tidak valid." }, { status: 400 });
  }
  await saveCashSession(body.session);
  return NextResponse.json({ ok: true });
}
