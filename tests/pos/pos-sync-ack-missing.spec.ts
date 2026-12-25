import { beforeEach, describe, expect, it, vi } from "vitest";

const getRetryableQueueByEntity = vi.fn();
const postPosTransactions = vi.fn();
const markAcked = vi.fn();
const markFailed = vi.fn();
const markSendFailed = vi.fn();
const syncPosTransactionsFromServer = vi.fn(async () => undefined);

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
  syncPosTransactionsFromServer,
}));

describe("POS sync ACK_MISSING handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps a row pending with backoff when the server does not ack it", async () => {
    getRetryableQueueByEntity.mockResolvedValue([
      { id: 7, deltaPayload: JSON.stringify({ id_transaksi: "tx-9" }) },
    ]);
    postPosTransactions.mockResolvedValue({
      ok: true,
      results: [],
    });

    const { runPosSyncPass } = await import("@/lib/offline/pos-sync");
    await runPosSyncPass();

    expect(markSendFailed).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ code: "ACK_MISSING" }),
    );
    expect(markFailed).not.toHaveBeenCalled();
    expect(markAcked).not.toHaveBeenCalled();
  });
});
