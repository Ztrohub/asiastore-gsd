"use client";

import { offlineDb, type CashSessionRecord } from "@/lib/offline/db";
import {
  getRetryableQueueByEntity,
  markAcked,
  markFailed,
  markSendFailed,
} from "@/lib/offline/sync-queue";

const ENDPOINT = "/api/sync/cash-sessions";

let activePass: Promise<void> | null = null;

async function pushPending() {
  const rows = await getRetryableQueueByEntity("cash_session");
  for (const row of rows) {
    if (!row.id) continue;
    let status = 0;
    try {
      const response = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session: JSON.parse(row.deltaPayload) }),
        cache: "no-store",
      });
      if (response.ok) {
        await markAcked(row.id);
        continue;
      }
      status = response.status;
    } catch {
      // Offline or unreachable: retried below.
    }

    if (status === 400) {
      await markFailed(row.id, { reason: "Data kas tidak valid menurut server.", code: "INVALID_DATA" });
    } else {
      await markSendFailed(row.id, {
        reason:
          status === 401
            ? "Sesi login tidak valid. Login ulang agar data kas terkirim."
            : "Gagal terhubung ke server. Akan dicoba ulang otomatis.",
        code: status === 401 ? "AUTH_REQUIRED" : "NETWORK_ERROR",
      });
    }
  }
}

async function pullLatest() {
  const response = await fetch(ENDPOINT, { cache: "no-store" });
  if (!response.ok) return;
  const body = (await response.json()) as { sessions?: CashSessionRecord[] };
  if (!Array.isArray(body.sessions)) return;
  const sessions = body.sessions;

  await offlineDb.transaction("rw", offlineDb.cashSessions, offlineDb.syncQueue, async () => {
    const unsent = await offlineDb.syncQueue
      .where("entityType")
      .equals("cash_session")
      .and((row) => row.status !== "acked")
      .toArray();
    const unsentIds = new Set(unsent.map((row) => row.entityId));
    await offlineDb.cashSessions.bulkPut(sessions.filter((session) => !unsentIds.has(session.id)));
  });
}

export async function runCashSyncPass() {
  if (activePass) return activePass;
  if (typeof navigator !== "undefined" && !navigator.onLine) return;

  activePass = (async () => {
    await pushPending();
    await pullLatest().catch(() => undefined);
  })().finally(() => {
    activePass = null;
  });
  return activePass;
}
