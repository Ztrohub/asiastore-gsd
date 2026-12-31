import { getJakartaDate } from "@/features/format/datetime";
import { offlineDb } from "@/lib/offline/db";

const RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1_000;
const LAST_PURGE_KEY = "local_history_last_purge";
const CHUNK_SIZE = 200;
// Closed cash periods shown on the cash page, see HISTORY_LIMIT in cash-screen.tsx.
const CASH_PERIODS_KEPT = 14;

// First calendar day (Jakarta, yyyy-mm-dd) that is kept on the device.
export function getRetentionStartDate(now = Date.now()) {
  return getJakartaDate(now - RETENTION_DAYS * DAY_MS);
}

function getRetentionStart(now: number) {
  return Date.parse(`${getRetentionStartDate(now)}T00:00:00+07:00`);
}

// Sales are also kept for as long as a cash period on this device needs them.
export async function getSalesRetentionStart(now = Date.now()) {
  const recent = await offlineDb.cashSessions
    .orderBy("opened_at")
    .reverse()
    .limit(CASH_PERIODS_KEPT)
    .toArray();
  const open = await offlineDb.cashSessions.filter((session) => !session.closed_at).toArray();
  return Math.min(getRetentionStart(now), ...[...recent, ...open].map((session) => session.opened_at));
}

async function getUnsentEntityIds() {
  const rows = await offlineDb.syncQueue.filter((row) => row.status !== "acked").toArray();
  return new Set(rows.map((row) => row.entityId));
}

type StoredKind = "transactions" | "receipts";

async function askStoredIds(kind: StoredKind, ids: string[]) {
  const response = await fetch("/api/sync/stored", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind, ids }),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("stored_check_failed");
  const body = (await response.json()) as { ids?: unknown };
  if (!Array.isArray(body.ids)) throw new Error("stored_check_failed");
  return new Set(body.ids);
}

// Deletes only rows the server says it has and that have nothing left to send. The
// queue is read again inside the delete, so an edit made meanwhile keeps its row.
async function purgeStored(kind: StoredKind, ids: string[]) {
  const table = kind === "transactions" ? offlineDb.posTransactions : offlineDb.stockReceipts;
  for (let index = 0; index < ids.length; index += CHUNK_SIZE) {
    const chunk = ids.slice(index, index + CHUNK_SIZE);
    const stored = await askStoredIds(kind, chunk);
    await offlineDb.transaction("rw", table, offlineDb.syncQueue, async () => {
      const unsent = await getUnsentEntityIds();
      await table.bulkDelete(chunk.filter((id) => stored.has(id) && !unsent.has(id)));
    });
  }
}

// Removes history older than 90 days from this device, at most once a day and only while
// online. The server keeps everything. Unpaid deliveries stay on the device.
export async function purgeOldHistory(now = Date.now()) {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  const today = getJakartaDate(now);
  if ((await offlineDb.appMeta.get(LAST_PURGE_KEY))?.value === today) return;

  await purgeStored(
    "transactions",
    (await offlineDb.posTransactions
      .where("client_timestamp")
      .below(await getSalesRetentionStart(now))
      .primaryKeys()) as string[],
  );

  const oldReceipts = await offlineDb.stockReceipts
    .where("received_date")
    .below(getRetentionStartDate(now))
    .filter((receipt) => receipt.is_deleted || receipt.payment_status === "PAID")
    .primaryKeys();
  await purgeStored("receipts", oldReceipts as string[]);

  // Only a local log. Its stock change is already in the product and sent to the server.
  await offlineDb.transaction("rw", offlineDb.inventoryMutationEvents, offlineDb.syncQueue, async () => {
    const unsent = await getUnsentEntityIds();
    await offlineDb.inventoryMutationEvents
      .where("client_timestamp")
      .below(getRetentionStart(now))
      .filter((event) => !unsent.has(event.id_queue))
      .delete();
  });

  await offlineDb.appMeta.put({ key: LAST_PURGE_KEY, value: today });
}
