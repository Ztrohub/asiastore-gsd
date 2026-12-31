import { NextRequest, NextResponse } from "next/server";
import { authorizeSession } from "@/lib/auth/authorize";
import { listPosTransactionHistory } from "@/lib/db/pos-transactions";

const MAX_PAGE_SIZE = 100;

function readInteger(request: NextRequest, name: string) {
  const value = Number(request.nextUrl.searchParams.get(name) ?? Number.NaN);
  return Number.isInteger(value) && value >= 0 && value < 8.64e15 ? value : null;
}

// One page of sales by date, newest first. Used for dates the device no longer keeps.
export async function GET(request: NextRequest) {
  if (!(await authorizeSession())) return NextResponse.json({ ok: false }, { status: 401 });

  const from = readInteger(request, "from");
  const to = readInteger(request, "to");
  const page = readInteger(request, "page");
  const pageSize = readInteger(request, "page_size");
  if (from === null || to === null || !page || page > 1_000_000 || !pageSize || pageSize > MAX_PAGE_SIZE) {
    return NextResponse.json({ ok: false, message: "Parameter tidak valid." }, { status: 400 });
  }

  const rows = await listPosTransactionHistory({ from, to, page, pageSize });
  return NextResponse.json({
    ok: true,
    transactions: rows.slice(0, pageSize),
    has_more: rows.length > pageSize,
  });
}
