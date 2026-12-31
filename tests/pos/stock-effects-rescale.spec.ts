import { describe, expect, it } from "vitest";
import { diffStockEffectMaps, rescaleStockEffectSnapshot } from "@/features/pos/lib/stock-effects";
import type { StockEffectSnapshot } from "@/lib/offline/db";

const snapshot = (source_kind: "NORMAL" | "PACKAGE", deltas: Record<string, number>): StockEffectSnapshot => ({
  source_kind,
  effects: Object.entries(deltas).map(([id_produk, qty_delta]) => ({
    id_produk,
    nama_produk_snapshot: id_produk,
    unit_mutasi: "SMALL",
    qty_delta,
  })),
});

describe("stock effect after changing the qty of a saved line", () => {
  it("takes the extra qty of a normal product from stock", () => {
    const before = { id_produk: "a", nama_produk: "A", qty: 2, stock_effect_snapshot: snapshot("NORMAL", { a: -2 }) };
    const after = { ...before, qty: 18, stock_effect_snapshot: rescaleStockEffectSnapshot(before.stock_effect_snapshot, 2, 18) };
    expect(diffStockEffectMaps([before], [after])).toEqual([{ id_produk: "a", unit_mutasi: "SMALL", qty_delta: -16 }]);
  });

  it("keeps the recipe a package was sold with", () => {
    const sold = snapshot("PACKAGE", { a: -4, b: -1 });
    expect(rescaleStockEffectSnapshot(sold, 2, 6)?.effects.map((effect) => effect.qty_delta)).toEqual([-12, -3]);
  });
});
