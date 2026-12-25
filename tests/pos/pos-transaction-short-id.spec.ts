import { beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library";

const transaction = vi.fn();

vi.mock("@/lib/db/prisma", () => ({
  prisma: { $transaction: transaction },
}));

function sale(id: string, shortId: string) {
  return {
    id_transaksi: id,
    short_id: shortId,
    kasir_user_id: "u1",
    kasir_username: "kasir1",
    payment_method: "cash" as const,
    subtotal_amount: 50000,
    item_discount: 0,
    order_discount: 0,
    total_amount: 50000,
    counts_for_cash: true,
    client_timestamp: 1780983459067,
    lines: [],
  };
}

describe("createPosTransactionBatch receipt number conflicts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reports SHORT_ID_CONFLICT when another sale already has the receipt number", async () => {
    transaction.mockRejectedValue(
      new PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "test",
        meta: { target: ["short_id"] },
      }),
    );
    const { createPosTransactionBatch } = await import("@/lib/db/pos-transactions");

    const results = await createPosTransactionBatch([sale("uuid-new", "TRX-20261225-AAAAAA")]);

    expect(results).toEqual([
      { id_transaksi: "uuid-new", status: "failed", reason: "SHORT_ID_CONFLICT" },
    ]);
  });

  it("reports a data problem (foreign key) as INVALID_DATA", async () => {
    transaction.mockRejectedValue(
      new PrismaClientKnownRequestError("Foreign key failed", {
        code: "P2003",
        clientVersion: "test",
        meta: {},
      }),
    );
    const { createPosTransactionBatch } = await import("@/lib/db/pos-transactions");

    const results = await createPosTransactionBatch([sale("uuid-x", "TRX-20261225-BBBBBB")]);

    expect(results).toEqual([{ id_transaksi: "uuid-x", status: "failed", reason: "INVALID_DATA" }]);
  });

  it("reports a transaction conflict as TEMPORARY_DB_ERROR", async () => {
    transaction.mockRejectedValue(
      new PrismaClientKnownRequestError("Transaction write conflict", {
        code: "P2034",
        clientVersion: "test",
        meta: {},
      }),
    );
    const { createPosTransactionBatch } = await import("@/lib/db/pos-transactions");

    const results = await createPosTransactionBatch([sale("uuid-y", "TRX-20261225-CCCCCC")]);

    expect(results).toEqual([
      { id_transaksi: "uuid-y", status: "failed", reason: "TEMPORARY_DB_ERROR" },
    ]);
  });
});
