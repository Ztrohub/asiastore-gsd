import { beforeEach, describe, expect, it, vi } from "vitest";

const getRetryableQueueByEntity = vi.fn();
const postPosTransactions = vi.fn();
const markAcked = vi.fn();
const markFailed = vi.fn();
const markSendFailed = vi.fn();
const syncQueueUpdate = vi.fn();
const posTransactionsUpdate = vi.fn();

vi.mock("@/lib/offline/sync-queue", () => ({
  getRetryableQueueByEntity,
  markAcked,
  markFailed,
  markSendFailed,
  reviveFailedQueue: vi.fn(),
  resetPendingRetryTimes: vi.fn(async () => 0),
}));

vi.mock("@/lib/offline/pos-sync-transport", () => ({
  postPosTransactions,
}));

vi.mock("@/lib/offline/pos-transaction-history", () => ({
  syncPosTransactionsFromServer: vi.fn(async () => undefined),
}));

vi.mock("@/lib/offline/db", () => ({
  offlineDb: {
    syncQueue: { update: syncQueueUpdate },
    posTransactions: { update: posTransactionsUpdate },
  },
}));

describe("POS sync SHORT_ID_CONFLICT handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("gives the sale a new receipt number and keeps the row pending", async () => {
    const payload = {
      id_transaksi: "uuid-sale-2",
      short_id: "TRX-20261225-AAAAAA",
      client_timestamp: new Date(2026, 11, 25, 10, 30).getTime(),
    };
    getRetryableQueueByEntity.mockResolvedValue([
      { id: 12, deltaPayload: JSON.stringify(payload) },
    ]);
    postPosTransactions.mockResolvedValue({
      ok: true,
      results: [{ id_transaksi: "uuid-sale-2", status: "failed", reason: "SHORT_ID_CONFLICT" }],
    });

    const { runPosSyncPass } = await import("@/lib/offline/pos-sync");
    await runPosSyncPass();

    const [, queuePatch] = syncQueueUpdate.mock.calls[0];
    const sentPayload = JSON.parse(queuePatch.deltaPayload);
    expect(sentPayload.id_transaksi).toBe("uuid-sale-2");
    expect(sentPayload.short_id).toMatch(/^TRX-20261225-/);
    expect(sentPayload.short_id).not.toBe("TRX-20261225-AAAAAA");

    expect(posTransactionsUpdate).toHaveBeenCalledWith("uuid-sale-2", {
      short_id: sentPayload.short_id,
    });
    expect(markSendFailed).toHaveBeenCalledWith(
      12,
      expect.objectContaining({ code: "SHORT_ID_CONFLICT" }),
    );
    expect(markFailed).not.toHaveBeenCalled();
    expect(markAcked).not.toHaveBeenCalled();
  });
});
