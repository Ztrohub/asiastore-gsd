"use client";

import {
  getRetryableQueueByEntity,
  getRetryableInventoryQueue,
  markAcked,
  markFailed,
  markSendFailed,
  resetPendingRetryTimes,
  reviveFailedQueue,
} from "@/lib/offline/sync-queue";
import { CONNECTIVITY_RESTORED_EVENT, QUEUE_CHANGED_EVENT } from "@/lib/offline/connectivity-events";
import {
  InventorySyncTransportError,
  postInventoryDeltas,
  postProductUpserts,
} from "@/lib/offline/inventory-sync-transport";
import { offlineDb } from "@/lib/offline/db";

type InventorySyncEvent = {
  id_queue: string;
  id_transaksi: string;
  id_produk: string;
  id_user?: string;
  jenis_mutasi: "SALES_OUT" | "STOCK_IN" | "STOCK_ADJUSTMENT";
  unit_mutasi?: "SMALL" | "LARGE";
  delta_qty: number;
  logical_clock: number;
  received_seq?: number;
  client_timestamp: number;
};

type SyncStatus = {
  unstable: boolean;
  retryExhausted: boolean;
  maxAttempts: number;
  states: Array<"pending" | "acked" | "failed">;
  canManualRetry: boolean;
};

const MAX_ATTEMPTS = 5;
const NON_RETRYABLE_REASONS = new Set([
  "PRODUCT_NOT_FOUND",
  "INVALID_PAYLOAD",
  "SCHEMA_ERROR",
  "MISSING_USER_ID",
]);
const NON_RETRYABLE_TRANSPORT_STATUS = new Set([400, 404, 413, 422]);
const AUTH_RETRYABLE_STATUSES = new Set([401, 403]);
const TRACKED_ENTITY_TYPES = ["inventory_mutation", "inventory_product"] as const;
const INVENTORY_SYNC_POLL_MS = 30_000;

let syncStatus: SyncStatus = {
  unstable: false,
  retryExhausted: false,
  maxAttempts: MAX_ATTEMPTS,
  states: ["pending", "acked", "failed"],
  canManualRetry: false,
};
let activePass: Promise<void> | null = null;

function isRuntimeOnline() {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

function shouldRetryTransportError(error: unknown) {
  if (!(error instanceof InventorySyncTransportError)) {
    return true;
  }

  const status = error.status ?? 0;
  if (AUTH_RETRYABLE_STATUSES.has(status)) {
    return true;
  }
  if (!error.retryable) {
    return false;
  }
  if (NON_RETRYABLE_TRANSPORT_STATUS.has(status)) {
    return false;
  }
  return true;
}

function buildTransportFailureMeta(error: unknown) {
  if (!isRuntimeOnline()) {
    return {
      reason: "Perangkat sedang offline. Menunggu koneksi internet kembali.",
      code: "OFFLINE",
    };
  }

  if (error instanceof InventorySyncTransportError) {
    const status = error.status ?? 0;
    if (status === 403) {
      return {
        reason: "Perubahan produk hanya bisa dikirim oleh owner. Login sebagai owner di perangkat ini.",
        code: "OWNER_REQUIRED",
      };
    }
    if (AUTH_RETRYABLE_STATUSES.has(status)) {
      return {
        reason: "Sesi login tidak valid. Login ulang agar sinkronisasi dapat dilanjutkan.",
        code: "AUTH_REQUIRED",
      };
    }
    if (status >= 400 && status < 500) {
      return {
        reason: `Permintaan sinkronisasi ditolak server (${status}). Periksa data antrean.`,
        code: "REQUEST_REJECTED",
      };
    }
    if (status >= 500) {
      return {
        reason: `Server bermasalah (${status}). Akan dicoba ulang otomatis.`,
        code: "SERVER_ERROR",
      };
    }
  }

  return {
    reason: "Gagal terhubung ke server. Akan dicoba ulang otomatis.",
    code: "NETWORK_ERROR",
  };
}

function buildAckFailureMeta(reason?: string) {
  if (reason === "PRODUCT_NOT_FOUND") {
    return {
      reason: "Produk tidak ditemukan di server saat replay mutasi.",
      code: "PRODUCT_NOT_FOUND",
    };
  }
  if (reason === "INVALID_PAYLOAD") {
    return {
      reason: "Payload mutasi tidak valid.",
      code: "INVALID_PAYLOAD",
    };
  }
  if (reason === "SCHEMA_ERROR") {
    return {
      reason: "Skema data mutasi tidak sesuai.",
      code: "SCHEMA_ERROR",
    };
  }
  if (reason === "MISSING_USER_ID") {
    return {
      reason: "ID user pada event mutasi tidak tersedia.",
      code: "MISSING_USER_ID",
    };
  }
  return {
    reason: "Mutasi ditolak server dan tidak dapat diproses otomatis.",
    code: reason ?? "REJECTED_BY_SERVER",
  };
}

async function failWithoutRetry(queueId: number, meta: { reason: string; code: string }) {
  await markSendFailed(queueId, meta);
  await markFailed(queueId, meta);
}

async function refreshSyncStatus() {
  const queueRows = await offlineDb.syncQueue
    .where("entityType")
    .anyOf(...TRACKED_ENTITY_TYPES)
    .toArray();
  // Only rows marked failed (format or validation rejections) are unresolved.
  // Pending rows are still retrying after a temporary problem.
  const hasUnresolved = queueRows.some((row) => row.status === "failed");

  syncStatus = {
    ...syncStatus,
    unstable: hasUnresolved,
    retryExhausted: hasUnresolved,
    canManualRetry: hasUnresolved,
  };
}

async function hasUnsentProductRow(id_produk: string) {
  const rows = await offlineDb.syncQueue
    .where("entityType")
    .anyOf("inventory_product")
    .toArray();
  return rows.some((row) => row.entityId === id_produk && row.status !== "acked");
}

// Rows whose ack went missing stay pending with backoff, like POS rows.
// Server replay dedupes by id_queue, so a resend cannot apply stock twice.
async function sendMutationRow(queueId: number, deltaPayload: string) {
  const event: InventorySyncEvent & { received_seq: number } = {
    ...(JSON.parse(deltaPayload) as InventorySyncEvent),
    received_seq: queueId,
  };
  const result = await postInventoryDeltas([event]);
  const ack = result.results.find((item) => item.id_queue === event.id_queue);

  if (ack?.status === "acked") {
    await markAcked(queueId);
    return;
  }

  if (ack?.reason === "PRODUCT_NOT_FOUND" && (await hasUnsentProductRow(event.id_produk))) {
    await markSendFailed(queueId, {
      reason: "Menunggu data produk terkirim lebih dulu.",
      code: "PRODUCT_NOT_SYNCED",
    });
    return;
  }

  if (ack?.status === "failed" && NON_RETRYABLE_REASONS.has(ack.reason ?? "")) {
    await failWithoutRetry(queueId, buildAckFailureMeta(ack.reason));
    return;
  }

  await markSendFailed(queueId, {
    reason: "Server belum mengonfirmasi mutasi. Akan dicoba ulang.",
    code: "ACK_MISSING",
  });
}

export async function runInventorySyncPass() {
  if (activePass) {
    return activePass;
  }
  if (!isRuntimeOnline()) {
    return Promise.resolve();
  }

  activePass = (async () => {
    if (!isRuntimeOnline()) {
      return;
    }
    await reviveFailedQueue({
      entityTypes: [...TRACKED_ENTITY_TYPES],
      minAttemptCount: MAX_ATTEMPTS,
    });

    // Send rows in the order they were saved. A product edit from an older app version
    // carries absolute stock, so it must not overtake the sales made before it.
    const rows = [
      ...(await getRetryableQueueByEntity("inventory_product")),
      ...(await getRetryableInventoryQueue()),
    ].sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
    for (const row of rows) {
      if (!row.id) continue;
      try {
        if (row.entityType === "inventory_product") {
          await postProductUpserts([JSON.parse(row.deltaPayload)]);
          await markAcked(row.id);
        } else {
          await sendMutationRow(row.id, row.deltaPayload);
        }
      } catch (error) {
        if (!shouldRetryTransportError(error)) {
          await failWithoutRetry(row.id, buildTransportFailureMeta(error));
          continue;
        }
        if (!isRuntimeOnline()) {
          continue;
        }
        // Temporary problem: keep the row pending and retry with backoff.
        await markSendFailed(row.id, buildTransportFailureMeta(error));
      }
    }

    await refreshSyncStatus();
  })().finally(() => {
    activePass = null;
  });

  return activePass;
}

export function startInventorySyncLoop(params?: { intervalMs?: number }) {
  const intervalMs = params?.intervalMs ?? INVENTORY_SYNC_POLL_MS;
  let stopped = false;

  const run = () => {
    if (stopped) return;
    runInventorySyncPass().catch(() => undefined);
  };
  // Connection came back: make pending rows due now and send them without waiting.
  const onRestored = () => {
    if (stopped) return;
    resetPendingRetryTimes([...TRACKED_ENTITY_TYPES])
      .catch(() => undefined)
      .then(run);
  };

  run();
  window.addEventListener("online", onRestored);
  window.addEventListener(CONNECTIVITY_RESTORED_EVENT, onRestored);
  window.addEventListener(QUEUE_CHANGED_EVENT, run);
  const timer = window.setInterval(run, intervalMs);

  return () => {
    stopped = true;
    window.clearInterval(timer);
    window.removeEventListener("online", onRestored);
    window.removeEventListener(CONNECTIVITY_RESTORED_EVENT, onRestored);
    window.removeEventListener(QUEUE_CHANGED_EVENT, run);
  };
}

export async function retryInventorySyncNow() {
  await reviveFailedQueue({
    entityTypes: [...TRACKED_ENTITY_TYPES],
    minAttemptCount: 0,
  });
  await runInventorySyncPass();
}

export function getInventorySyncStatus() {
  return syncStatus;
}
