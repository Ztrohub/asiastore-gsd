import { NextRequest, NextResponse } from "next/server";
import { authorizeSession } from "@/lib/auth/authorize";
import { isValidSupplier, listSuppliers, saveSupplier } from "@/lib/db/stock-receipts";

export async function GET() {
  if (!(await authorizeSession())) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.json({ ok: true, suppliers: await listSuppliers() });
}

export async function POST(request: NextRequest) {
  if (!(await authorizeSession())) return NextResponse.json({ ok: false }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { supplier?: unknown } | null;
  if (!isValidSupplier(body?.supplier)) {
    return NextResponse.json({ ok: false, message: "Data supplier tidak valid." }, { status: 400 });
  }
  await saveSupplier(body.supplier);
  return NextResponse.json({ ok: true });
}
