import { describe, expect, it } from "vitest";
import {
  findStockAlerts,
  getJakartaDayStart,
  summarizeSales,
} from "@/features/dashboard/lib/dashboard-summary";
import type { PosTransactionRecord, ProductRecord } from "@/lib/offline/db";

const today = getJakartaDayStart(Date.parse("2026-06-10T05:00:00.000Z"));

function tx(at: string, total: number, extra: Partial<PosTransactionRecord> = {}) {
  const timestamp = Date.parse(at);
  return {
    id_transaksi: `${at}-${total}`,
    short_id: "TRX",
    kasir_user_id: "u1",
    kasir_username: "kasir",
    payment_method: "cash",
    subtotal_amount: total,
    item_discount: 0,
    order_discount: 0,
    total_amount: total,
    counts_for_cash: true,
    client_timestamp: timestamp,
    createdAt: timestamp,
    lines: [
      { id_produk: "p1", nama_produk: "Baut", unit_price: total, qty: 1, line_discount: 0, line_total: total },
    ],
    ...extra,
  } as PosTransactionRecord;
}

function product(id: string, small: number, extra: Partial<ProductRecord> = {}): ProductRecord {
  return {
    id_produk: id,
    nama_produk: id,
    harga_jual: 1000,
    stok_saat_ini: small,
    is_active: true,
    updatedAt: 0,
    ...extra,
  };
}

describe("summarizeSales", () => {
  it("splits days at midnight Jakarta time", () => {
    const result = summarizeSales(
      [tx("2026-06-09T16:59:59.999Z", 1000), tx("2026-06-09T17:00:00.000Z", 2000)],
      today,
    );
    expect(result.yesterday.revenue).toBe(1000);
    expect(result.today.revenue).toBe(2000);
  });

  it("separates payment methods and ignores deleted or out-of-range transactions", () => {
    const result = summarizeSales(
      [
        tx("2026-06-10T03:00:00.000Z", 5000),
        tx("2026-06-10T04:00:00.000Z", 7000, { payment_method: "bank_transfer" }),
        tx("2026-06-10T04:30:00.000Z", 9000, { is_deleted: true }),
        tx("2026-06-03T16:59:59.999Z", 11000),
        tx("2026-06-03T17:00:00.000Z", 300),
      ],
      today,
    );
    expect(result.today).toMatchObject({ revenue: 12000, count: 2, cash: 5000, transfer: 7000 });
    expect(result.days.map((day) => day.revenue)).toEqual([300, 0, 0, 0, 0, 0, 12000]);
    expect(result.topProducts).toEqual([
      expect.objectContaining({ name: "Baut", qty: 3, revenue: 12300 }),
    ]);
    expect(result.recent.map((row) => row.total_amount)).toEqual([7000, 5000, 300]);
  });
});

describe("findStockAlerts", () => {
  it("orders by severity, counts large units, and skips packages", () => {
    const large = { unit_large_name: "dus", unit_large_to_small: 12 };
    const alerts = findStockAlerts([
      product("low", 5),
      product("ok", 6),
      product("empty", 0),
      product("stock-in-large-unit", 0, { ...large, stok_unit_besar_saat_ini: 2 }),
      product("minus", -2, { ...large, stok_unit_besar_saat_ini: 3 }),
      product("package", 0, { product_kind: "PACKAGE" }),
      product("inactive", 0, { is_active: false }),
    ]);
    expect(alerts.map((alert) => [alert.product.id_produk, alert.level])).toEqual([
      ["minus", "minus"],
      ["empty", "empty"],
      ["low", "low"],
    ]);
  });
});
