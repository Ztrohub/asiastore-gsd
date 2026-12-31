import { NextRequest, NextResponse } from "next/server";
import { authorizeSession } from "@/lib/auth/authorize";
import {
  isValidReceipt,
  listStockReceipts,
  saveStockReceipt,
  StockReceiptError,
} from "@/lib/db/stock-receipts";

export async function GET(request: NextRequest) {
  const session = await authorizeSession();
  if (!session) return NextResponse.json({ ok: false }, { status: 401 });

  const since = Number(request.nextUrl.searchParams.get("since") ?? "0");
  if (!Number.isInteger(since) || since < 0 || since > 8.64e15) {
    return NextResponse.json({ ok: false, message: "Parameter since tidak valid." }, { status: 400 });
  }
  const page = await listStockReceipts({
    since,
    after: request.nextUrl.searchParams.get("after") ?? undefined,
    // Purchase prices are for the owner only.
    includePrices: session.role === "OWNER",
  });
  return NextResponse.json({ ok: true, role: session.role, ...page });
}

export async function POST(request: NextRequest) {
  const session = await authorizeSession();
  if (!session) return NextResponse.json({ ok: false }, { status: 401 });

  const body = (await request.json().catch(() => null)) as {
    receipt?: unknown;
    touched_product_ids?: unknown;
  } | null;
  if (!isValidReceipt(body?.receipt)) {
    return NextResponse.json({ ok: false, code: "INVALID_DATA" }, { status: 400 });
  }
  try {
    const touched = Array.isArray(body.touched_product_ids) ? body.touched_product_ids : [];
    await saveStockReceipt(
      body.receipt,
      session.userId,
      touched.filter((id): id is string => typeof id === "string").slice(0, 1_000),
    );
  } catch (error) {
    if (error instanceof StockReceiptError) {
      return NextResponse.json({ ok: false, code: error.code }, { status: 409 });
    }
    throw error;
  }
  return NextResponse.json({ ok: true });
}
