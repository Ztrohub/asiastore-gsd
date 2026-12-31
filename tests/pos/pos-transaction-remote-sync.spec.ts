import { beforeEach, describe, expect, it, vi } from "vitest";

const appMetaGet = vi.fn();
const appMetaPut = vi.fn();
const putTx = vi.fn();
const getTx = vi.fn(async (): Promise<unknown> => undefined);
const unsentQueue = vi.fn(async (): Promise<unknown[]> => []);
const transaction = vi.fn(async (...args: unknown[]) => {
  const callback = args.at(-1);
  if (typeof callback === "function") {
    await callback();
    return;
  }
  throw new Error("callback missing");
});

vi.mock("@/lib/offline/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/offline/db")>()),
  offlineDb: {
    appMeta: { get: appMetaGet, put: appMetaPut },
    posTransactions: { put: putTx, get: getTx },
    syncQueue: { where: () => ({ anyOf: () => ({ toArray: unsentQueue }) }) },
    transaction,
  },
}));

const getSalesRetentionStart = vi.fn(async () => 0);
vi.mock("@/lib/offline/retention", () => ({
  getSalesRetentionStart: () => getSalesRetentionStart(),
  getRetentionStartDate: () => "2026-10-02",
}));

describe("remote pos transaction pull sync contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appMetaGet.mockResolvedValue({
      key: "pos_transactions_last_sync_cursor",
      value: "1717200000000:tx-local-10",
    });
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
    });
  });

  it("keeps a local edit that has not been sent yet", async () => {
    unsentQueue.mockResolvedValueOnce([{ entityType: "pos_transaction", entityId: "tx-edited" }]);
    const base = {
      short_id: "TRX",
      kasir_user_id: "u",
      kasir_username: "kasir",
      payment_method: "cash",
      client_timestamp: 1717203600000,
      createdAt: 1717203600000,
      lines: [],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          cursor: "1717203600000:tx-other",
          transactions: [
            { ...base, id_transaksi: "tx-edited" },
            { ...base, id_transaksi: "tx-other" },
          ],
        }),
      }),
    );
    const { syncPosTransactionsFromServer } = await import("@/lib/offline/pos-transaction-history");
    await syncPosTransactionsFromServer();
    expect(putTx.mock.calls.map(([row]) => row.id_transaksi)).toEqual(["tx-other"]);
  });

  it("leaves sales older than the kept period on the server, unless the device has them", async () => {
    getSalesRetentionStart.mockResolvedValueOnce(2_000);
    getTx.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ id_transaksi: "tx-old-local" });
    const base = { short_id: "TRX", payment_method: "cash", createdAt: 1, lines: [] };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          cursor: "1717203600000:tx-new",
          transactions: [
            { ...base, id_transaksi: "tx-old", client_timestamp: 1_000 },
            { ...base, id_transaksi: "tx-old-local", client_timestamp: 1_000 },
            { ...base, id_transaksi: "tx-new", client_timestamp: 3_000 },
          ],
        }),
      }),
    );
    const { syncPosTransactionsFromServer } = await import("@/lib/offline/pos-transaction-history");
    await syncPosTransactionsFromServer();
    expect(putTx.mock.calls.map(([row]) => row.id_transaksi)).toEqual(["tx-old-local", "tx-new"]);
  });

  it("imports remote transactions and advances cursor using server createdAt", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        cursor: "1717203600000:tx-remote-1",
        transactions: [
          {
            id_transaksi: "tx-remote-1",
            short_id: "TRX-001",
            kasir_user_id: "user-2",
            kasir_username: "kasir-b",
            payment_method: "cash",
            subtotal_amount: 12000,
            item_discount: 0,
            order_discount: 0,
            total_amount: 12000,
            amount_received: 15000,
            change_amount: 3000,
            counts_for_cash: true,
            note: "sinkron dari device lain",
            client_timestamp: "2026-06-01T00:00:00.000Z",
            createdAt: "2026-06-01T01:00:00.000Z",
            lines: [
              {
                id_produk: "prod-1",
                nama_produk: "Kopi Susu",
                unit_price: 12000,
                qty: 1,
                line_discount: 0,
                line_total: 12000,
              },
            ],
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { syncPosTransactionsFromServer } = await import("@/lib/offline/pos-transaction-history");
    await syncPosTransactionsFromServer();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/sync/pos-transactions?cursor=1717200000000%3Atx-local-10",
      { cache: "no-store" },
    );
    expect(putTx).toHaveBeenCalledWith(
      expect.objectContaining({
        id_transaksi: "tx-remote-1",
        short_id: "TRX-001",
        client_timestamp: Date.parse("2026-06-01T00:00:00.000Z"),
        createdAt: Date.parse("2026-06-01T01:00:00.000Z"),
      }),
    );
    expect(appMetaPut).toHaveBeenCalledWith({
      key: "pos_transactions_last_sync_cursor",
      value: "1717203600000:tx-remote-1",
    });
  });

  it("falls back to the latest change timestamp when the server omits the cursor", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        transactions: [
          {
            id_transaksi: "tx-remote-1",
            short_id: "TRX-001",
            kasir_user_id: "user-2",
            kasir_username: "kasir-b",
            payment_method: "cash",
            subtotal_amount: 12000,
            item_discount: 0,
            order_discount: 0,
            total_amount: 12000,
            amount_received: 15000,
            change_amount: 3000,
            counts_for_cash: true,
            note: "sinkron dari device lain",
            client_timestamp: "2026-06-01T00:00:00.000Z",
            createdAt: "2026-06-01T01:00:00.000Z",
            editedAt: "2026-06-01T02:00:00.000Z",
            lines: [
              {
                id_produk: "prod-1",
                nama_produk: "Kopi Susu",
                unit_price: 12000,
                qty: 1,
                line_discount: 0,
                line_total: 12000,
              },
            ],
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { syncPosTransactionsFromServer } = await import("@/lib/offline/pos-transaction-history");
    await syncPosTransactionsFromServer();

    expect(appMetaPut).toHaveBeenCalledWith({
      key: "pos_transactions_last_sync_cursor",
      value: `${Date.parse("2026-06-01T02:00:00.000Z")}:tx-remote-1`,
    });
  });
});
