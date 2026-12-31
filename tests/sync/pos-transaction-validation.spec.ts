import { describe, expect, it } from "vitest";
import {
  findTransactionIssue,
  isStorablePosTransaction,
} from "@/lib/sync/pos-transaction-validation";

const sale = {
  id_transaksi: "tx-1",
  short_id: "TRX-1",
  kasir_user_id: "u-1",
  kasir_username: "kasir",
  payment_method: "cash" as const,
  subtotal_amount: 10_000,
  item_discount: 0,
  order_discount: 1_000,
  total_amount: 9_000,
  amount_received: 10_000,
  counts_for_cash: true,
  client_timestamp: 1_780_000_000_000,
  lines: [
    { id_produk: "p", nama_produk: "A", unit_price: 10_000, qty: 1, line_discount: 0, line_total: 10_000 },
  ],
};

describe("pos transaction validation", () => {
  it("accepts a normal sale without remarks", () => {
    expect(isStorablePosTransaction(sale)).toBe(true);
    expect(findTransactionIssue(sale)).toBeNull();
  });

  it("accepts sales without the optional fields older app versions did not send", () => {
    const old: Record<string, unknown> = { ...sale };
    delete old.amount_received;
    expect(isStorablePosTransaction(old)).toBe(true);
    expect(isStorablePosTransaction({ ...sale, amount_received: null })).toBe(true);
  });

  it("keeps a sale with odd totals but marks it", () => {
    const odd = { ...sale, total_amount: 5_000 };
    expect(isStorablePosTransaction(odd)).toBe(true);
    expect(findTransactionIssue(odd)).toContain("Total");
    expect(findTransactionIssue({ ...sale, amount_received: 1_000 })).toContain("Uang diterima");
  });

  it("tolerates rounding on fractional quantities", () => {
    const line = { ...sale.lines[0], qty: 0.3, unit_price: 3_333, line_total: 999.9 };
    expect(
      findTransactionIssue({ ...sale, lines: [line, line], order_discount: 0, total_amount: 1_999 }),
    ).toBeNull();
  });

  it("refuses data that cannot be stored as a sale", () => {
    expect(isStorablePosTransaction(null)).toBe(false);
    expect(isStorablePosTransaction({ ...sale, lines: [] })).toBe(false);
    expect(isStorablePosTransaction({ ...sale, total_amount: Number.NaN })).toBe(false);
    expect(isStorablePosTransaction({ ...sale, payment_method: "gold" })).toBe(false);
  });
});
