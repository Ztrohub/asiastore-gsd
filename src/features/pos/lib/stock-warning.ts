import { getSellUnitOptions } from "@/features/pos/lib/product-units";
import { formatQuantityForDisplay, normalizeQuantityInput } from "@/lib/inventory/quantity";
import { getSellableStock } from "@/lib/inventory/unit-conversion";
import { getLargeUnitName, getSmallUnitName } from "@/lib/inventory/uom";
import type { InventoryMutationUnit, ProductRecord } from "@/lib/offline/db";

function getUnitStock(product: ProductRecord, unit: InventoryMutationUnit) {
  return unit === "LARGE" ? (product.stok_unit_besar_saat_ini ?? 0) : product.stok_saat_ini;
}

/** Tanda di baris produk. "empty" hanya jika semua unit yang bisa dijual habis. */
export function getStockFlag(product: ProductRecord): "minus" | "empty" | null {
  const options = getSellUnitOptions(product);
  const units = options.length > 0 ? options.map((option) => option.unit_mutasi) : ["SMALL" as const];
  const stocks = units.map((unit) => getUnitStock(product, unit));

  if (stocks.some((stock) => stock < 0)) return "minus";
  return units.every((unit) => getSellableStock(product, unit) === 0) ? "empty" : null;
}

/** Peringatan lunak: hanya teks, tidak pernah memblokir penjualan. */
export function getQtyStockWarning(
  product: ProductRecord | undefined,
  unit: InventoryMutationUnit,
  rawQty: string,
) {
  if (!product) return null;

  let qty: number;
  try {
    qty = normalizeQuantityInput(rawQty);
  } catch {
    return null;
  }

  const stock = getSellableStock(product, unit);
  const remaining = Math.round((stock - qty) * 10) / 10;
  if (remaining >= 0) return null;

  if (product.product_kind === "PACKAGE") {
    return `Stok komponen hanya cukup untuk ${formatQuantityForDisplay(stock)} paket`;
  }

  const unitName =
    unit === "LARGE" ? (getLargeUnitName(product) ?? "besar") : getSmallUnitName(product);
  const lead = stock > 0 ? "Stok tinggal" : "Stok saat ini";
  return `${lead} ${formatQuantityForDisplay(stock)} ${unitName}, akan menjadi ${formatQuantityForDisplay(remaining)} ${unitName}`;
}
