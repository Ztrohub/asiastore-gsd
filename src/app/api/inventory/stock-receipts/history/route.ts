import { NextRequest, NextResponse } from "next/server";
import { authorizeSession } from "@/lib/auth/authorize";
import { listOlderStockReceipts } from "@/lib/db/stock-receipts";
import { RECEIPT_DATE_PATTERN } from "@/lib/inventory/stock-receipt";

// Receipts from before a date, newest first, for dates the device no longer keeps.
export async function GET(request: NextRequest) {
  const session = await authorizeSession();
  if (!session) return NextResponse.json({ ok: false }, { status: 401 });

  const params = request.nextUrl.searchParams;
  const before = params.get("before") ?? "";
  const skip = Number(params.get("skip") ?? "0");
  if (!RECEIPT_DATE_PATTERN.test(before) || !Number.isInteger(skip) || skip < 0 || skip > 1_000_000) {
    return NextResponse.json({ ok: false, message: "Parameter tidak valid." }, { status: 400 });
  }
  const page = await listOlderStockReceipts({
    before,
    skip,
    supplierId: params.get("supplier") || undefined,
    includePrices: session.role === "OWNER",
  });
  return NextResponse.json({ ok: true, ...page });
}
