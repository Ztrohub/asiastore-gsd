import { describe, expect, it } from "vitest";
import { isValidReceipt, isValidReceiptFinance } from "@/lib/db/stock-receipts";
import { parseAlternateNames } from "@/lib/inventory/alternate-names";
import { getNegativeStockCorrection, getReceiptStockChanges } from "@/lib/inventory/stock-receipt";

const item = (id_produk: string, qty: number, correction = 0, unit: "SMALL" | "LARGE" = "SMALL") => ({
  id_produk,
  unit,
  qty,
  correction,
});

describe("stock effect of a receipt", () => {
  it("replaces a negative stock and gives it back on delete", () => {
    const correction = getNegativeStockCorrection(-5);
    const items = [item("a", 10, correction)];
    expect(-5 + getReceiptStockChanges([], items)[0].delta).toBe(10);
    expect(10 + getReceiptStockChanges(items, [])[0].delta).toBe(-5);
    expect(getNegativeStockCorrection(3)).toBe(0);
  });

  it("applies only the difference of an edit, per product and unit", () => {
    const before = [item("a", 10, 5), item("b", 2), item("c", 1)];
    const after = [item("a", 12.5, 5), item("b", 2), item("a", 1, 0, "LARGE")];
    expect(getReceiptStockChanges(before, after)).toEqual([
      { id_produk: "a", unit: "SMALL", delta: 2.5 },
      { id_produk: "c", unit: "SMALL", delta: -1 },
      { id_produk: "a", unit: "LARGE", delta: 1 },
    ]);
  });
});

describe("alternate names", () => {
  it("drops blanks, repeats and the main name", () => {
    expect(parseAlternateNames(" Book, book ,, Buku,Notes  A5", "Buku")).toEqual(["Book", "Notes A5"]);
  });
});

describe("receipt payload", () => {
  const receipt = {
    id: "r",
    supplier_id: "s",
    supplier_name: "Toko",
    received_date: "2026-12-31",
    is_deleted: false,
    created_by_user_id: "u",
    created_by_username: "owner",
    created_at: 1,
    updated_at: 1,
    items: [{ id: "i", ...item("a", 1), nama_produk: "A", unit_label: "pcs" }],
  };

  it("accepts a good one and refuses broken ones", () => {
    expect(isValidReceipt(receipt)).toBe(true);
    expect(isValidReceipt({ ...receipt, items: [] })).toBe(false);
    expect(isValidReceipt({ ...receipt, items: [null] })).toBe(false);
    expect(isValidReceipt({ ...receipt, items: [{ ...receipt.items[0], qty: 0 }] })).toBe(false);
    expect(isValidReceipt({ ...receipt, received_date: "31-12-2026" })).toBe(false);
    const finance = { id: "r", payment_status: "PAID", updated_at: 1, prices: [{ item_id: "i", harga_beli: 5 }] };
    expect(isValidReceiptFinance(finance)).toBe(true);
    expect(isValidReceiptFinance({ ...finance, prices: [{ item_id: "i", harga_beli: 1.5 }] })).toBe(false);
  });
});
