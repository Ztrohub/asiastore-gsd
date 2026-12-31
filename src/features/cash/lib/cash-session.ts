import {
  offlineDb,
  type CashSessionRecord,
  type PosTransactionRecord,
} from "@/lib/offline/db";
import { QUEUE_CHANGED_EVENT } from "@/lib/offline/connectivity-events";

export type CashSummary = {
  cashTotal: number;
  cashCount: number;
  transferTotal: number;
  transferCount: number;
};

export function summarizeCash(
  transactions: Array<
    Pick<PosTransactionRecord, "is_deleted" | "counts_for_cash" | "total_amount" | "client_timestamp">
  >,
  from: number,
  to = Number.POSITIVE_INFINITY,
): CashSummary {
  const summary = { cashTotal: 0, cashCount: 0, transferTotal: 0, transferCount: 0 };
  for (const row of transactions) {
    if (row.is_deleted || row.client_timestamp < from || row.client_timestamp > to) continue;
    if (row.counts_for_cash) {
      summary.cashTotal += row.total_amount;
      summary.cashCount += 1;
    } else {
      summary.transferTotal += row.total_amount;
      summary.transferCount += 1;
    }
  }
  return summary;
}

export async function loadCashSummary(
  session: Pick<CashSessionRecord, "opened_at" | "closed_at">,
) {
  const to = session.closed_at ?? Number.POSITIVE_INFINITY;
  const rows = await offlineDb.posTransactions
    .where("client_timestamp")
    .between(session.opened_at, session.closed_at ?? Number.MAX_SAFE_INTEGER, true, true)
    .toArray();
  return summarizeCash(rows, session.opened_at, to);
}

async function requireUser() {
  const user = await offlineDb.localSessions.get("active");
  if (!user?.userId) throw new Error("Sesi user tidak ditemukan. Silakan login ulang.");
  return user;
}

async function saveSession(session: CashSessionRecord) {
  const now = Date.now();
  await offlineDb.cashSessions.put(session);
  await offlineDb.syncQueue.add({
    status: "pending",
    attemptCount: 0,
    nextRetryAt: now,
    entityType: "cash_session",
    entityId: session.id,
    deltaPayload: JSON.stringify(session),
    allowNegativeStock: true,
    createdAt: now,
  });
}

function requestSync() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(QUEUE_CHANGED_EVENT));
}

export async function openCashSession(openingCash: number) {
  const user = await requireUser();
  const session: CashSessionRecord = {
    id: crypto.randomUUID(),
    opened_at: Date.now(),
    opened_by_user_id: user.userId,
    opened_by_username: user.username,
    opening_cash: openingCash,
  };
  await offlineDb.transaction("rw", offlineDb.cashSessions, offlineDb.syncQueue, async () => {
    const open = await offlineDb.cashSessions.filter((row) => !row.closed_at).first();
    if (open) throw new Error(`Kas masih terbuka, dibuka oleh ${open.opened_by_username}.`);
    await saveSession(session);
  });
  requestSync();
  return session;
}

export async function closeCashSession(id: string, countedCash: number, note?: string) {
  const user = await requireUser();
  const closed = await offlineDb.transaction(
    "rw",
    offlineDb.cashSessions,
    offlineDb.posTransactions,
    offlineDb.syncQueue,
    async () => {
      const current = await offlineDb.cashSessions.get(id);
      if (!current || current.closed_at) throw new Error("Kas ini sudah ditutup.");
      const closedAt = Date.now();
      const summary = await loadCashSummary({ ...current, closed_at: closedAt });
      const session: CashSessionRecord = {
        ...current,
        closed_at: closedAt,
        closed_by_user_id: user.userId,
        closed_by_username: user.username,
        counted_cash: countedCash,
        expected_cash: current.opening_cash + summary.cashTotal,
        note: note?.trim() || undefined,
      };
      await saveSession(session);
      return session;
    },
  );
  requestSync();
  return closed;
}
