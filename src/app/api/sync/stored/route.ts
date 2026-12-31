import { NextRequest, NextResponse } from "next/server";
import { authorizeSession } from "@/lib/auth/authorize";
import { prisma } from "@/lib/db/prisma";

const MAX_IDS = 500;

// Which of these ids are stored on the server. A device asks this before it removes its
// own copy of old history.
export async function POST(request: NextRequest) {
  if (!(await authorizeSession())) return NextResponse.json({ ok: false }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { kind?: unknown; ids?: unknown } | null;
  const ids = body?.ids;
  if (
    (body?.kind !== "transactions" && body?.kind !== "receipts") ||
    !Array.isArray(ids) ||
    ids.length > MAX_IDS ||
    !ids.every((id) => typeof id === "string")
  ) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const stored =
    body.kind === "transactions"
      ? (
          await prisma.posTransaction.findMany({
            where: { id_transaksi: { in: ids } },
            select: { id_transaksi: true },
          })
        ).map((row) => row.id_transaksi)
      : (
          await prisma.stockReceipt.findMany({ where: { id: { in: ids } }, select: { id: true } })
        ).map((row) => row.id);
  return NextResponse.json({ ok: true, ids: stored });
}
