"use client";

import { offlineDb, type StockReceiptRecord, type SupplierRecord } from "@/lib/offline/db";
import { runInventorySyncPass } from "@/lib/offline/inventory-sync";
import { getRetentionStartDate } from "@/lib/offline/retention";
import {
  getRetryableQueueByEntity,
  markAcked,
  markFailed,
  markSendFailed,
} from "@/lib/offline/sync-queue";

const RECEIPTS_ENDPOINT = "/api/inventory/stock-receipts";
const SUPPLIERS_ENDPOINT = "/api/inventory/suppliers";
const CURSOR_KEY = "stock_receipts_last_sync";
const MAX_PAGES = 200;

// Sent in this order: a receipt must exist before its prices and payment status.
export const STOCK_RECEIPT_ENTITY_TYPES = ["supplier", "stock_receipt", "stock_receipt_finance"];

let activePass: Promise<void> | null = null;

function toRequest(entityType: string, payload: unknown) {
  if (entityType === "supplier") return { url: SUPPLIERS_ENDPOINT, body: { supplier: payload } };
  if (entityType === "stock_receipt") return { url: RECEIPTS_ENDPOINT, body: payload };
  return { url: `${RECEIPTS_ENDPOINT}/finance`, body: { finance: payload } };
}

function getFailure(status: number, code?: string) {
  if (code === "PRODUCT_NOT_FOUND") {
    return { reason: "Menunggu data produk terkirim lebih dulu.", code };
  }
  if (code === "RECEIPT_NOT_FOUND") {
    return { reason: "Menunggu transaksi barang masuk terkirim lebih dulu.", code };
  }
  if (status === 403) {
    return {
      reason: "Hanya bisa dikirim oleh owner. Login sebagai owner di perangkat ini.",
      code: "OWNER_REQUIRED",
    };
  }
  if (status === 401) {
    return { reason: "Sesi login tidak valid. Login ulang agar data terkirim.", code: "AUTH_REQUIRED" };
  }
  return { reason: "Gagal terhubung ke server. Akan dicoba ulang otomatis.", code: "NETWORK_ERROR" };
}

async function pushPending() {
  for (const entityType of STOCK_RECEIPT_ENTITY_TYPES) {
    for (const row of await getRetryableQueueByEntity(entityType)) {
      if (!row.id) continue;
      let status = 0;
      let code: string | undefined;
      try {
        const { url, body } = toRequest(entityType, JSON.parse(row.deltaPayload));
        const response = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          cache: "no-store",
        });
        if (response.ok) {
          await markAcked(row.id);
          continue;
        }
        status = response.status;
        code = ((await response.json().catch(() => null)) as { code?: string } | null)?.code;
      } catch {
        // Offline or unreachable: retried below.
      }
      if (status === 400) {
        await markFailed(row.id, { reason: "Data tidak valid menurut server.", code: "INVALID_DATA" });
      } else {
        await markSendFailed(row.id, getFailure(status, code));
      }
    }
  }
}

async function getUnsentIds(entityTypes: string[]) {
  const rows = await offlineDb.syncQueue
    .where("entityType")
    .anyOf(entityTypes)
    .and((row) => row.status !== "acked")
    .toArray();
  return new Set(rows.map((row) => row.entityId));
}

async function pullSuppliers() {
  const response = await fetch(SUPPLIERS_ENDPOINT, { cache: "no-store" });
  if (!response.ok) return;
  const { suppliers } = (await response.json()) as { suppliers?: SupplierRecord[] };
  if (!Array.isArray(suppliers)) return;
  await offlineDb.transaction("rw", offlineDb.suppliers, offlineDb.syncQueue, async () => {
    const unsent = await getUnsentIds(["supplier"]);
    await offlineDb.suppliers.bulkPut(suppliers.filter((supplier) => !unsent.has(supplier.id)));
  });
}

// The server leaves out purchase prices for a cashier. Keep those this device knows.
function keepKnownPrices(incoming: StockReceiptRecord, local: StockReceiptRecord | undefined) {
  if (!local) return incoming;
  return {
    ...incoming,
    items: incoming.items.map((item) =>
      item.harga_beli === undefined
        ? { ...item, harga_beli: local.items.find((other) => other.id === item.id)?.harga_beli }
        : item,
    ),
  };
}

async function pullReceipts() {
  const saved = await offlineDb.appMeta.get(CURSOR_KEY);
  let cursor = (saved ? JSON.parse(saved.value) : { since: 0 }) as {
    since: number;
    after?: string;
    role?: string;
  };

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = new URLSearchParams({ since: String(cursor.since) });
    if (cursor.after) query.set("after", cursor.after);
    const response = await fetch(`${RECEIPTS_ENDPOINT}?${query}`, { cache: "no-store" });
    if (!response.ok) return;
    const body = (await response.json()) as {
      role: string;
      receipts: StockReceiptRecord[];
      since: number;
      after?: string;
      has_more: boolean;
    };
    // The owner logged in after a cashier: download everything once more, with prices.
    if (body.role === "OWNER" && cursor.role !== "OWNER" && cursor.since > 0) {
      cursor = { since: 0, role: "OWNER" };
      continue;
    }

    const retentionStart = getRetentionStartDate();
    await offlineDb.transaction("rw", offlineDb.stockReceipts, offlineDb.syncQueue, async () => {
      const unsent = await getUnsentIds(["stock_receipt", "stock_receipt_finance"]);
      for (const receipt of body.receipts) {
        if (unsent.has(receipt.id)) continue;
        const local = await offlineDb.stockReceipts.get(receipt.id);
        const isOldAndDone =
          receipt.received_date < retentionStart &&
          (receipt.is_deleted || receipt.payment_status === "PAID");
        if (!local && isOldAndDone) continue;
        await offlineDb.stockReceipts.put(keepKnownPrices(receipt, local));
      }
    });
    cursor = { since: body.since, after: body.after, role: body.role };
    if (!body.has_more) break;
  }
  // Saved without "after": the next pull looks back a little, see CURSOR_OVERLAP_MS.
  await offlineDb.appMeta.put({
    key: CURSOR_KEY,
    value: JSON.stringify({ since: cursor.since, role: cursor.role }),
  });
}

// Receipts older than this device keeps, straight from the server. Throws when offline.
export async function fetchOlderReceipts(options: { supplierId?: string; skip: number }) {
  const query = new URLSearchParams({
    before: getRetentionStartDate(),
    skip: String(options.skip),
  });
  if (options.supplierId) query.set("supplier", options.supplierId);
  const response = await fetch(`${RECEIPTS_ENDPOINT}/history?${query}`, { cache: "no-store" });
  if (!response.ok) throw new Error("history_unavailable");
  return (await response.json()) as { receipts: StockReceiptRecord[]; has_more: boolean };
}

export async function runStockReceiptSyncPass() {
  if (activePass) return activePass;
  if (typeof navigator !== "undefined" && !navigator.onLine) return;

  activePass = (async () => {
    // A new product must reach the server before the receipt that contains it.
    await runInventorySyncPass().catch(() => undefined);
    await pushPending();
    await pullSuppliers().catch(() => undefined);
    await pullReceipts().catch(() => undefined);
  })().finally(() => {
    activePass = null;
  });
  return activePass;
}
