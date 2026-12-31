import { NextRequest, NextResponse } from "next/server";
import { authorizeSession } from "@/lib/auth/authorize";
import {
  createPosTransactionBatch,
  getPosTransactionSyncTime,
  listPosTransactionsForSync,
} from "@/lib/db/pos-transactions";
import {
  parsePosTransactionSyncCursor,
  serializePosTransactionSyncCursor,
} from "@/lib/sync/pos-transaction-sync-cursor";
import { isStorablePosTransaction } from "@/lib/sync/pos-transaction-validation";

type Body = {
  transactions?: unknown[];
};

const MAX_TRANSACTIONS_PER_BATCH = 200;

function parseCursor(request: NextRequest) {
  const rawCursor = request.nextUrl.searchParams.get("cursor");
  if (rawCursor === null) {
    return undefined;
  }
  return parsePosTransactionSyncCursor(rawCursor) ? rawCursor : null;
}

export async function GET(request: NextRequest) {
  const session = await authorizeSession();
  if (!session) {
    return NextResponse.json({ ok: false, transactions: [] }, { status: 401 });
  }

  const cursor = parseCursor(request);
  if (cursor === null) {
    return NextResponse.json(
      { ok: false, message: "Parameter cursor tidak valid.", transactions: [] },
      { status: 400 },
    );
  }

  const transactions = await listPosTransactionsForSync({ cursor });
  const nextCursor =
    transactions.length > 0
      ? serializePosTransactionSyncCursor({
          timestamp: getPosTransactionSyncTime(transactions[transactions.length - 1]),
          id_transaksi: transactions[transactions.length - 1].id_transaksi,
        })
      : (cursor ?? "0");

  return NextResponse.json({
    ok: true,
    cursor: nextCursor,
    transactions: transactions.map((transaction) => ({
      ...transaction,
      editedAt: transaction.editedAt?.toISOString(),
      deletedAt: transaction.deletedAt?.toISOString(),
      client_timestamp: transaction.client_timestamp.toISOString(),
      createdAt: transaction.createdAt.toISOString(),
    })),
  });
}

export async function POST(request: NextRequest) {
  const session = await authorizeSession();
  if (!session) {
    return NextResponse.json({ ok: false, results: [] }, { status: 401 });
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ ok: false, results: [], message: "JSON tidak valid." }, { status: 400 });
  }

  if (!Array.isArray(body.transactions) || body.transactions.length === 0) {
    return NextResponse.json({ ok: false, results: [], message: "Transactions wajib diisi." }, { status: 400 });
  }

  if (body.transactions.length > MAX_TRANSACTIONS_PER_BATCH) {
    return NextResponse.json({ ok: false, results: [], message: "Terlalu banyak transaksi." }, { status: 413 });
  }

  // One broken row must not stop the other sales in the same request.
  const invalid = body.transactions.filter((item) => !isStorablePosTransaction(item));
  const results = [
    ...(await createPosTransactionBatch(body.transactions.filter(isStorablePosTransaction))),
    ...invalid.map((item) => ({
      id_transaksi: String((item as { id_transaksi?: unknown } | null)?.id_transaksi ?? ""),
      status: "failed" as const,
      reason: "INVALID_DATA",
    })),
  ];
  return NextResponse.json({ ok: true, results });
}
