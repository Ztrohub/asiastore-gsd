import { NextRequest, NextResponse } from "next/server";
import { authorizeSession } from "@/lib/auth/authorize";
import { isValidReceiptFinance, saveReceiptFinance, StockReceiptError } from "@/lib/db/stock-receipts";

// Purchase prices and payment status. Separate from the receipt itself, so a cashier can
// edit a receipt without touching them.
export async function POST(request: NextRequest) {
  const session = await authorizeSession();
  if (!session) return NextResponse.json({ ok: false }, { status: 401 });
  if (session.role !== "OWNER") {
    return NextResponse.json({ ok: false, code: "OWNER_REQUIRED" }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as { finance?: unknown } | null;
  if (!isValidReceiptFinance(body?.finance)) {
    return NextResponse.json({ ok: false, code: "INVALID_DATA" }, { status: 400 });
  }
  try {
    await saveReceiptFinance(body.finance);
  } catch (error) {
    if (error instanceof StockReceiptError) {
      return NextResponse.json({ ok: false, code: error.code }, { status: 409 });
    }
    throw error;
  }
  return NextResponse.json({ ok: true });
}
