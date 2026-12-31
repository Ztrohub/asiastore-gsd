import { roundStock } from "@/lib/inventory/quantity";
import type { InventoryMutationType, InventoryMutationUnit } from "@/lib/offline/db";

type UnitStock = { small: number; large: number };
type UnitProduct = {
  unit_large_name?: string | null;
  unit_large_to_small?: number | null;
  stok_saat_ini: number;
  stok_unit_besar_saat_ini?: number | null;
};

function getFactor(product: UnitProduct) {
  const factor = product.unit_large_to_small;
  if (!product.unit_large_name?.trim()) return null;
  return typeof factor === "number" && Number.isInteger(factor) && factor >= 2 ? factor : null;
}

/**
 * Stock after one change. A sale in the small unit opens as many large units as it needs
 * (3 dus + 1 pcs, 15 pcs per dus, sell 2 pcs: 2 dus + 14 pcs). When the large units run out
 * too, the small stock goes negative. Other changes never convert, so a counted stock stays as typed.
 *
 * The device and the server both use this. Each works from its own stock, and the device
 * downloads the server's result after syncing.
 */
export function applyStockChange(
  product: UnitProduct,
  change: { jenis_mutasi: InventoryMutationType; unit_mutasi?: InventoryMutationUnit; delta_qty: number },
): UnitStock & { opened: number; factor: number } {
  const small = product.stok_saat_ini;
  const large = product.stok_unit_besar_saat_ini ?? 0;
  const factor = getFactor(product) ?? 0;

  if (change.unit_mutasi === "LARGE") {
    return { small, large: roundStock(large + change.delta_qty), opened: 0, factor };
  }

  const nextSmall = roundStock(small + change.delta_qty);
  const isSale = change.jenis_mutasi === "SALES_OUT" && change.delta_qty < 0;
  const opened =
    isSale && factor > 0 && nextSmall < 0
      ? Math.min(Math.ceil(-nextSmall / factor), Math.max(0, Math.floor(large)))
      : 0;

  return {
    small: roundStock(nextSmall + opened * factor),
    large: roundStock(large - opened),
    opened,
    factor,
  };
}

/** How much can be sold in a unit. For the small unit this includes large units that can be opened. */
export function getSellableStock(product: UnitProduct, unit: InventoryMutationUnit) {
  const large = product.stok_unit_besar_saat_ini ?? 0;
  if (unit === "LARGE") return large;
  return roundStock(product.stok_saat_ini + Math.max(0, Math.floor(large)) * (getFactor(product) ?? 0));
}
