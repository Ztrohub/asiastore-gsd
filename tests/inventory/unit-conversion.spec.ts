import { describe, expect, it } from "vitest";
import { applyStockChange, getSellableStock } from "@/lib/inventory/unit-conversion";

const product = (small: number, large: number, factor: number | null = 15) => ({
  stok_saat_ini: small,
  stok_unit_besar_saat_ini: large,
  unit_large_name: factor ? "dus" : null,
  unit_large_to_small: factor,
});
const sell = (qty: number) => ({ jenis_mutasi: "SALES_OUT" as const, unit_mutasi: "SMALL" as const, delta_qty: -qty });

describe("opening large units for a sale", () => {
  it.each([
    ["opens one", product(1, 3), 2, { small: 14, large: 2 }],
    ["opens nothing when enough", product(5, 3), 5, { small: 0, large: 3 }],
    ["opens several", product(1, 3), 32, { small: 14, large: 0 }],
    ["goes negative when all are open", product(1, 3), 50, { small: -4, large: 0 }],
    ["clears an older negative stock", product(-5, 3), 2, { small: 8, large: 2 }],
    ["does not open a part of a unit", product(0, 0.5), 1, { small: -1, large: 0.5 }],
    ["keeps one decimal", product(0.3, 1), 0.5, { small: 14.8, large: 0 }],
    ["does nothing without a large unit", product(1, 3, null), 2, { small: -1, large: 3 }],
    ["ignores a negative large stock", product(1, -2), 2, { small: -1, large: -2 }],
  ])("%s", (_name, stock, qty, expected) => {
    expect(applyStockChange(stock, sell(qty))).toMatchObject(expected);
  });

  it("only converts sales in the small unit", () => {
    const stock = product(1, 3);
    expect(applyStockChange(stock, { ...sell(2), jenis_mutasi: "STOCK_ADJUSTMENT" })).toMatchObject({ small: -1, large: 3 });
    expect(applyStockChange(stock, { ...sell(4), unit_mutasi: "LARGE" })).toMatchObject({ small: 1, large: -1 });
  });

  it("counts large units as sellable small stock", () => {
    expect(getSellableStock(product(1, 3), "SMALL")).toBe(46);
    expect(getSellableStock(product(1, 3), "LARGE")).toBe(3);
    expect(getSellableStock(product(1, 3, null), "SMALL")).toBe(1);
  });
});
