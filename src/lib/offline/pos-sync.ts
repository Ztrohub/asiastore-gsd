"use client";

import {
  getRetryableQueueByEntity,
  markAcked,
  markFailed,
  markSendFailed,
  reviveFailedQueue,
} from "@/lib/offline/sync-queue";
import { syncPosTransactionsFromServer } from "@/lib/offline/pos-transaction-history";
import { postPosTransactions } from "@/lib/offline/pos-sync-transport";
import { InventorySyncTransportError } from "@/lib/offline/inventory-sync-transport";
import { offlineDb } from "@/lib/offline/db";
import { createPosShortId } from "@/lib/transactions/pos-transaction-id";

let activePass: Promise<void> | null = null;

// After this many refusals the row is marked failed. It stays in the queue and can be
// sent again manually with retryPosSyncNow. No data is removed.
const MAX_REJECTED_ATTEMPTS = 5;

// Only the server saying the request format is invalid counts as a rejection (400, 422).
// Everything else (offline, 401/403 session, 404, 408, 413, 429, 5xx) is temporary
// and keeps retrying.
function isPermanentRejection(error: unknown) {
  if (!(error instanceof InventorySyncTransportError)) return false;
  const status = error.status ?? 0;
  return status === 400 || status === 422;
}

async function recordRejection(
  row: { id?: number; attemptCount: number },
  meta: { reason: string; code: string },
) {
  if (!row.id) return;
  await markSendFailed(row.id, meta);
  if (row.attemptCount + 1 >= MAX_REJECTED_ATTEMPTS) {
    await markFailed(row.id, {
      reason: "Ditolak server berulang kali. Periksa data lalu kirim ulang manual.",
      code: "REJECTED_MAX_ATTEMPTS",
    });
  }
}

// Replaces the receipt number in the queued payload and in the local sale record.
// The sale keeps its id_transaksi, so the server upsert still matches the same sale.
async function assignNewShortId(
  queueId: number,
  payload: { id_transaksi: string; client_timestamp: number; short_id?: string },
) {
  const newShortId = createPosShortId(new Date(payload.client_timestamp));
  await offlineDb.syncQueue.update(queueId, {
    deltaPayload: JSON.stringify({ ...payload, short_id: newShortId }),
  });
  await offlineDb.posTransactions.update(payload.id_transaksi, { short_id: newShortId });
}

function buildPosFailureMeta(error: unknown) {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return {
      reason: "Perangkat sedang offline. Menunggu koneksi internet kembali.",
      code: "OFFLINE",
    };
  }

  if (error instanceof InventorySyncTransportError) {
    const status = error.status ?? 0;
    if (status === 401 || status === 403) {
      return {
        reason: "Sesi login tidak valid. Login ulang agar sinkronisasi POS dapat dilanjutkan.",
        code: "AUTH_REQUIRED",
      };
    }
    if (status >= 400 && status < 500) {
      return {
        reason: `Permintaan sinkronisasi POS ditolak server (${status}).`,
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

export async function runPosSyncPass() {
  if (activePass) {
    return activePass;
  }

  activePass = (async () => {
    const rows = await getRetryableQueueByEntity("pos_transaction");
    for (const row of rows) {
      if (!row.id) continue;
      try {
        const payload = JSON.parse(row.deltaPayload);
        const result = await postPosTransactions([payload]);
        const ack = result.results.find((item) => item.id_transaksi === payload.id_transaksi);
        if (ack?.status === "acked") {
          await markAcked(row.id);
        } else if (ack?.reason === "SHORT_ID_CONFLICT") {
          // Another sale already has this receipt number. Give this sale a new number
          // and send it again. The server did not change the other sale.
          await assignNewShortId(row.id, payload);
          await markSendFailed(row.id, {
            reason: "Nomor struk sudah dipakai. Nomor baru dibuat dan dikirim ulang.",
            code: "SHORT_ID_CONFLICT",
          });
        } else if (ack?.status === "failed" && ack.reason === "INVALID_DATA") {
          // The sale data itself is invalid. Repeating the same payload will not help.
          await recordRejection(row, {
            reason: "Data transaksi POS tidak valid menurut server.",
            code: "SERVER_REJECTED",
          });
        } else {
          const meta = {
            reason:
              ack?.reason === "TEMPORARY_DB_ERROR"
                ? "Database server sedang bermasalah. Akan dicoba ulang otomatis."
                : "Server tidak mengonfirmasi transaksi POS.",
            code: ack?.reason === "TEMPORARY_DB_ERROR" ? "SERVER_DB_ERROR" : "ACK_MISSING",
          };
          // No answer for this sale: keep it pending with backoff so it is retried.
          // Transaction upserts are idempotent by id_transaksi, so a resend is safe.
          await markSendFailed(row.id, meta);
        }
      } catch (error) {
        if (isPermanentRejection(error)) {
          await recordRejection(row, buildPosFailureMeta(error));
          continue;
        }
        // Temporary problems (offline, 5xx, expired session, timeouts) keep retrying.
        await markSendFailed(row.id, buildPosFailureMeta(error));
      }
    }
    await syncPosTransactionsFromServer();
  })().finally(() => {
    activePass = null;
  });

  return activePass;
}

export async function retryPosSyncNow() {
  await reviveFailedQueue({
    entityTypes: ["pos_transaction"],
    minAttemptCount: 0,
  });
  await runPosSyncPass();
}
