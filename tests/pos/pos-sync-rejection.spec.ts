import { beforeEach, describe, expect, it, vi } from "vitest";
import { InventorySyncTransportError } from "@/lib/offline/inventory-sync-transport";

const getRetryableQueueByEntity = vi.fn();
const postPosTransactions = vi.fn();
const markAcked = vi.fn();
const markFailed = vi.fn();
const markSendFailed = vi.fn();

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
    syncQueue: { update: vi.fn() },
    posTransactions: { update: vi.fn() },
  },
}));

function queueRow(attemptCount: number) {
  return {
    id: 3,
    attemptCount,
    deltaPayload: JSON.stringify({ id_transaksi: "tx-1", short_id: "TRX-20261225-AAAAAA" }),
  };
}

async function runWith(error: unknown, attemptCount: number) {
  getRetryableQueueByEntity.mockResolvedValue([queueRow(attemptCount)]);
  postPosTransactions.mockRejectedValue(error);
  const { runPosSyncPass } = await import("@/lib/offline/pos-sync");
  await runPosSyncPass();
}

describe("POS sync rejections", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("marks a request the server rejects as failed after the limit", async () => {
    await runWith(
      new InventorySyncTransportError("pos_sync_rejected", { retryable: false, status: 400 }),
      4,
    );

    expect(markSendFailed).toHaveBeenCalledWith(3, expect.objectContaining({ code: "REQUEST_REJECTED" }));
    expect(markFailed).toHaveBeenCalledWith(3, expect.objectContaining({ code: "REJECTED_MAX_ATTEMPTS" }));
  });

  it("keeps a rejected request pending before the limit", async () => {
    await runWith(
      new InventorySyncTransportError("pos_sync_rejected", { retryable: false, status: 422 }),
      1,
    );

    expect(markSendFailed).toHaveBeenCalled();
    expect(markFailed).not.toHaveBeenCalled();
  });

  it("keeps retrying server errors no matter how many attempts", async () => {
    await runWith(
      new InventorySyncTransportError("pos_sync_failed", { retryable: true, status: 503 }),
      50,
    );

    expect(markSendFailed).toHaveBeenCalledWith(3, expect.objectContaining({ code: "SERVER_ERROR" }));
    expect(markFailed).not.toHaveBeenCalled();
  });

  it("keeps retrying an expired session (401) instead of failing it", async () => {
    await runWith(
      new InventorySyncTransportError("pos_sync_rejected", { retryable: false, status: 401 }),
      50,
    );

    expect(markSendFailed).toHaveBeenCalledWith(3, expect.objectContaining({ code: "AUTH_REQUIRED" }));
    expect(markFailed).not.toHaveBeenCalled();
  });

  it("counts a sale the server reports as invalid data", async () => {
    getRetryableQueueByEntity.mockResolvedValue([queueRow(4)]);
    postPosTransactions.mockResolvedValue({
      ok: true,
      results: [{ id_transaksi: "tx-1", status: "failed", reason: "INVALID_DATA" }],
    });
    const { runPosSyncPass } = await import("@/lib/offline/pos-sync");
    await runPosSyncPass();

    expect(markSendFailed).toHaveBeenCalledWith(3, expect.objectContaining({ code: "SERVER_REJECTED" }));
    expect(markFailed).toHaveBeenCalledWith(3, expect.objectContaining({ code: "REJECTED_MAX_ATTEMPTS" }));
  });

  it("keeps retrying a temporary database error no matter how many attempts", async () => {
    getRetryableQueueByEntity.mockResolvedValue([queueRow(50)]);
    postPosTransactions.mockResolvedValue({
      ok: true,
      results: [{ id_transaksi: "tx-1", status: "failed", reason: "TEMPORARY_DB_ERROR" }],
    });
    const { runPosSyncPass } = await import("@/lib/offline/pos-sync");
    await runPosSyncPass();

    expect(markSendFailed).toHaveBeenCalledWith(3, expect.objectContaining({ code: "SERVER_DB_ERROR" }));
    expect(markFailed).not.toHaveBeenCalled();
  });

  it("does not count a failed ack without a reason as a rejection", async () => {
    getRetryableQueueByEntity.mockResolvedValue([queueRow(50)]);
    postPosTransactions.mockResolvedValue({
      ok: true,
      results: [{ id_transaksi: "tx-1", status: "failed" }],
    });
    const { runPosSyncPass } = await import("@/lib/offline/pos-sync");
    await runPosSyncPass();

    expect(markSendFailed).toHaveBeenCalledWith(3, expect.objectContaining({ code: "ACK_MISSING" }));
    expect(markFailed).not.toHaveBeenCalled();
  });
});
