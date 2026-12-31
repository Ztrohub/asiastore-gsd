import { roundStock } from "@/lib/inventory/quantity";
import type { InventoryMutationUnit, StockReceiptItemRecord } from "@/lib/offline/db";

export const RECEIPT_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// Stock that must be added to cancel a negative stock, so that receiving 10 on a stock
// of -5 ends at 10.
export function getNegativeStockCorrection(stock: number) {
  return stock < 0 ? roundStock(-stock) : 0;
}

type EffectItem = Pick<StockReceiptItemRecord, "id_produk" | "unit" | "qty" | "correction">;

export type StockChange = { id_produk: string; unit: InventoryMutationUnit; delta: number };

// What must happen to stock when the items of a receipt go from "before" to "after".
export function getReceiptStockChanges(before: EffectItem[], after: EffectItem[]): StockChange[] {
  const totals = new Map<string, StockChange>();
  const add = (item: EffectItem, sign: 1 | -1) => {
    const key = `${item.id_produk}|${item.unit}`;
    const current = totals.get(key) ?? { id_produk: item.id_produk, unit: item.unit, delta: 0 };
    current.delta = roundStock(current.delta + sign * (item.qty + item.correction));
    totals.set(key, current);
  };
  before.forEach((item) => add(item, -1));
  after.forEach((item) => add(item, 1));
  return [...totals.values()].filter((change) => change.delta !== 0);
}
