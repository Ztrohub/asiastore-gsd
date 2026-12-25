import { beforeEach, describe, expect, it, vi } from "vitest";

const toArray = vi.fn();
const update = vi.fn();

vi.mock("@/lib/offline/db", () => {
  const chain = {
    equals: () => chain,
    and: () => chain,
    toArray,
  };
  return {
    offlineDb: {
      syncQueue: {
        where: () => chain,
        update,
      },
    },
  };
});

describe("resetPendingRetryTimes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("makes every due pending row retry now, ignoring its backoff", async () => {
    toArray.mockResolvedValue([
      { id: 1, status: "pending", nextRetryAt: 9_999_999_999_999 },
      { id: 2, status: "pending", nextRetryAt: 9_999_999_999_999 },
    ]);
    const { resetPendingRetryTimes } = await import("@/lib/offline/sync-queue");

    const count = await resetPendingRetryTimes(["pos_transaction"], 1_000);

    expect(count).toBe(2);
    expect(update).toHaveBeenCalledWith(1, { nextRetryAt: 1_000 });
    expect(update).toHaveBeenCalledWith(2, { nextRetryAt: 1_000 });
  });
});
