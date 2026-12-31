import {
  normalizeStockEffectSnapshot,
  offlineDb,
  type PosTransactionRecord,
} from "@/lib/offline/db";
import { getRetentionStartDate, getSalesRetentionStart } from "@/lib/offline/retention";
import { normalizePricingSnapshot } from "@/lib/pricing/special-price";
import {
  buildPosTransactionCursorQuery,
  maxPosTransactionSyncCursor,
  parsePosTransactionSyncCursor,
  serializePosTransactionSyncCursor,
} from "@/lib/sync/pos-transaction-sync-cursor";

const POS_TRANSACTION_SYNC_CURSOR_KEY = "pos_transactions_last_sync_cursor";
const POS_TRANSACTION_SYNC_BATCH_SIZE = 100;
const JAKARTA_UTC_OFFSET_HOURS = 7;
const CURSOR_FUTURE_TOLERANCE_MS = 5 * 60 * 1_000;

type PosTransactionServerRecord = Omit<PosTransactionRecord, "client_timestamp" | "createdAt"> & {
  client_timestamp: string | number;
  createdAt: string | number;
};

export type PosTransactionFilters = {
  dateFrom: string;
  dateTo: string;
};

export type PosTransactionPage = {
  rows: PosTransactionRecord[];
  hasPreviousPage: boolean;
  hasNextPage: boolean;
  page: number;
  pageSize: number;
};

let activeSyncPass: Promise<void> | null = null;

function isRuntimeOnline() {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

function formatJakartaDateInput(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((part) => part.type === "year")?.value ?? "0000";
  const month = parts.find((part) => part.type === "month")?.value ?? "00";
  const day = parts.find((part) => part.type === "day")?.value ?? "00";

  return `${year}-${month}-${day}`;
}

function parseDateInput(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) {
    return undefined;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return undefined;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return undefined;
  }

  return { year, month, day };
}

function getJakartaDayBounds(dateValue: string) {
  const parsed = parseDateInput(dateValue);
  if (!parsed) {
    return undefined;
  }

  const start = Date.UTC(
    parsed.year,
    parsed.month - 1,
    parsed.day,
    -JAKARTA_UTC_OFFSET_HOURS,
    0,
    0,
    0,
  );

  return {
    start,
    end: start + 86_399_999,
  };
}

function normalizeDateRange(filters: PosTransactionFilters) {
  const defaults = getDefaultPosTransactionFilters();
  const from = getJakartaDayBounds(filters.dateFrom) ?? getJakartaDayBounds(defaults.dateFrom)!;
  const to = getJakartaDayBounds(filters.dateTo) ?? getJakartaDayBounds(defaults.dateTo)!;

  if (from.start <= to.start) {
    return { start: from.start, end: to.end };
  }

  return { start: to.start, end: from.end };
}

function normalizeTimestamp(value: string | number) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.trunc(value);
  }

  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }

  return Date.now();
}

function getLatestServerTransactionTimestamp(record: PosTransactionServerRecord) {
  return Math.max(
    normalizeTimestamp(record.createdAt),
    record.editedAt ? normalizeTimestamp(record.editedAt) : 0,
    record.deletedAt ? normalizeTimestamp(record.deletedAt) : 0,
  );
}

function normalizeLocalTransaction(record: PosTransactionRecord): PosTransactionRecord {
  return {
    ...record,
    note: record.note?.trim() || undefined,
    is_deleted: record.is_deleted ?? false,
    editedAt: record.editedAt ?? undefined,
    editedByUserId: record.editedByUserId ?? undefined,
    editedByUsername: record.editedByUsername ?? undefined,
    deletedAt: record.deletedAt ?? undefined,
    deletedByUserId: record.deletedByUserId ?? undefined,
    deletedByUsername: record.deletedByUsername ?? undefined,
    lines: record.lines.map((line) => ({
      ...line,
      unit_mutasi: line.unit_mutasi ?? undefined,
      unit_label: line.unit_label?.trim() || undefined,
      pricing_snapshot: normalizePricingSnapshot(line.pricing_snapshot),
      stock_effect_snapshot: normalizeStockEffectSnapshot(line.stock_effect_snapshot),
    })),
  };
}

function normalizeServerTransaction(record: PosTransactionServerRecord): PosTransactionRecord {
  return normalizeLocalTransaction({
    ...record,
    amount_received: record.amount_received ?? undefined,
    change_amount: record.change_amount ?? undefined,
    note: record.note?.trim() || undefined,
    is_deleted: record.is_deleted ?? false,
    editedAt: record.editedAt ? normalizeTimestamp(record.editedAt) : undefined,
    editedByUserId: record.editedByUserId ?? undefined,
    editedByUsername: record.editedByUsername ?? undefined,
    deletedAt: record.deletedAt ? normalizeTimestamp(record.deletedAt) : undefined,
    deletedByUserId: record.deletedByUserId ?? undefined,
    deletedByUsername: record.deletedByUsername ?? undefined,
    client_timestamp: normalizeTimestamp(record.client_timestamp),
    createdAt: normalizeTimestamp(record.createdAt),
    lines: record.lines.map((line) => ({
      ...line,
      unit_mutasi: line.unit_mutasi ?? undefined,
      unit_label: line.unit_label?.trim() || undefined,
      pricing_snapshot: normalizePricingSnapshot(line.pricing_snapshot),
      stock_effect_snapshot: normalizeStockEffectSnapshot(line.stock_effect_snapshot),
    })),
  });
}

async function getPosTransactionSyncCursor() {
  const cursorMeta = await offlineDb.appMeta.get(POS_TRANSACTION_SYNC_CURSOR_KEY);
  const parsed = parsePosTransactionSyncCursor(cursorMeta?.value);
  if (!parsed) {
    return undefined;
  }
  if (parsed.timestamp > Date.now() + CURSOR_FUTURE_TOLERANCE_MS) {
    return undefined;
  }
  return serializePosTransactionSyncCursor(parsed);
}

async function setPosTransactionSyncCursor(cursor: string) {
  const current = parsePosTransactionSyncCursor(await getPosTransactionSyncCursor());
  const incoming = parsePosTransactionSyncCursor(cursor);
  if (!incoming) {
    return current ? serializePosTransactionSyncCursor(current) : undefined;
  }

  const nextCursor = serializePosTransactionSyncCursor(
    maxPosTransactionSyncCursor(current, incoming),
  );
  if (!nextCursor) {
    return undefined;
  }

  await offlineDb.appMeta.put({
    key: POS_TRANSACTION_SYNC_CURSOR_KEY,
    value: nextCursor,
  });

  return nextCursor;
}

function resolveCursorFromPayload(
  value: unknown,
  fallback: string | undefined,
  transactions: PosTransactionServerRecord[],
) {
  const parsed = parsePosTransactionSyncCursor(value);
  if (parsed) {
    return serializePosTransactionSyncCursor(parsed);
  }

  const lastRow = transactions[transactions.length - 1];
  if (!lastRow) {
    return fallback;
  }

  return serializePosTransactionSyncCursor({
    timestamp: getLatestServerTransactionTimestamp(lastRow),
    id_transaksi: lastRow.id_transaksi,
  });
}

export function getDefaultPosTransactionFilters(now = new Date()): PosTransactionFilters {
  const today = formatJakartaDateInput(now);
  return {
    dateFrom: today,
    dateTo: today,
  };
}

export async function listLocalPosTransactionsPage(params: {
  dateFrom: string;
  dateTo: string;
  page: number;
  pageSize?: number;
}): Promise<PosTransactionPage> {
  const page = Math.max(1, Math.trunc(params.page));
  const pageSize = Math.max(1, Math.trunc(params.pageSize ?? 10));
  const offset = (page - 1) * pageSize;
  const range = normalizeDateRange({
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
  });

  const rows = await offlineDb.posTransactions
    .where("client_timestamp")
    .between(range.start, range.end, true, true)
    .reverse()
    .offset(offset)
    .limit(pageSize + 1)
    .toArray();

  return {
    rows: rows.slice(0, pageSize).map(normalizeLocalTransaction),
    hasPreviousPage: page > 1,
    hasNextPage: rows.length > pageSize,
    page,
    pageSize,
  };
}

// True when the dates start before what the device is sure to keep.
export function isBeyondLocalHistory(filters: PosTransactionFilters) {
  return [filters.dateFrom, filters.dateTo].some(
    (date) => Boolean(date) && date < getRetentionStartDate(),
  );
}

// One page straight from the server, for dates the device no longer keeps. A sale with
// an edit that is still waiting to be sent shows this device's version.
export async function fetchPosTransactionsPage(params: {
  dateFrom: string;
  dateTo: string;
  page: number;
  pageSize: number;
}): Promise<PosTransactionPage> {
  const range = normalizeDateRange(params);
  const query = new URLSearchParams({
    from: String(range.start),
    to: String(range.end),
    page: String(params.page),
    page_size: String(params.pageSize),
  });
  const response = await fetch(`/api/sync/pos-transactions/history?${query}`, { cache: "no-store" });
  if (!response.ok) throw new Error("history_unavailable");
  const body = (await response.json()) as {
    transactions: PosTransactionServerRecord[];
    has_more: boolean;
  };
  const unsentIds = await getUnsentTransactionIds();
  const rows: PosTransactionRecord[] = [];
  for (const transaction of body.transactions) {
    const local = unsentIds.has(transaction.id_transaksi)
      ? await offlineDb.posTransactions.get(transaction.id_transaksi)
      : undefined;
    rows.push(local ? normalizeLocalTransaction(local) : normalizeServerTransaction(transaction));
  }
  return {
    rows,
    hasPreviousPage: params.page > 1,
    hasNextPage: body.has_more,
    page: params.page,
    pageSize: params.pageSize,
  };
}

// Puts a sale downloaded from older history on this device, so it can be edited here.
export async function keepTransactionLocally(transaction: PosTransactionRecord) {
  await offlineDb.transaction("rw", offlineDb.posTransactions, async () => {
    if (await offlineDb.posTransactions.get(transaction.id_transaksi)) return;
    await offlineDb.posTransactions.put(transaction);
  });
}

async function getUnsentTransactionIds() {
  const rows = await offlineDb.syncQueue
    .where("status")
    .anyOf("pending", "sent", "failed")
    .toArray();
  return new Set(
    rows.filter((row) => row.entityType === "pos_transaction").map((row) => row.entityId),
  );
}

export async function syncPosTransactionsFromServer() {
  if (activeSyncPass) {
    return activeSyncPass;
  }

  if (!isRuntimeOnline()) {
    return Promise.resolve();
  }

  activeSyncPass = (async () => {
    let cursor = await getPosTransactionSyncCursor();

    for (let pass = 0; pass < 10; pass += 1) {
      const response = await fetch(buildPosTransactionCursorQuery(cursor), {
        cache: "no-store",
      });
      if (!response.ok) {
        return;
      }

      const payload = (await response.json()) as {
        ok: boolean;
        cursor?: unknown;
        transactions?: PosTransactionServerRecord[];
      };
      if (!payload.ok || !Array.isArray(payload.transactions)) {
        return;
      }
      const transactions = payload.transactions;

      if (transactions.length > 0) {
        const retentionStart = await getSalesRetentionStart();
        await offlineDb.transaction("rw", offlineDb.posTransactions, offlineDb.syncQueue, async () => {
          const unsentIds = await getUnsentTransactionIds();
          for (const transaction of transactions) {
            // An edit made on this device that has not been sent yet stays in place.
            if (unsentIds.has(transaction.id_transaksi)) continue;
            // Older than this device keeps, and not on it: leave it on the server.
            if (
              normalizeTimestamp(transaction.client_timestamp) < retentionStart &&
              !(await offlineDb.posTransactions.get(transaction.id_transaksi))
            ) {
              continue;
            }
            await offlineDb.posTransactions.put(normalizeServerTransaction(transaction));
          }
        });
      }

      const nextCursor = resolveCursorFromPayload(payload.cursor, cursor, transactions);
      const previousCursor = cursor;
      if (nextCursor) {
        cursor = (await setPosTransactionSyncCursor(nextCursor)) ?? previousCursor;
      }

      if (transactions.length < POS_TRANSACTION_SYNC_BATCH_SIZE) {
        break;
      }
      if (cursor === previousCursor) {
        break;
      }
    }
  })().finally(() => {
    activeSyncPass = null;
  });

  return activeSyncPass;
}
