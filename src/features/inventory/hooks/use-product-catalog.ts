"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { offlineDb, type ProductRecord, type SyncQueueRecord } from "@/lib/offline/db";
import { normalizeAlternateNames } from "@/lib/inventory/alternate-names";
import { normalizeProductMarketplace } from "@/lib/inventory/marketplace";
import { derivePackageCatalogRow } from "@/lib/inventory/package";
import { buildStockAdjustmentMutationEvent } from "@/lib/inventory/mutation-event";
import { QUEUE_CHANGED_EVENT } from "@/lib/offline/connectivity-events";
import { roundStock } from "@/lib/inventory/quantity";
import { recordStockEvent } from "@/lib/offline/stock-events";
import { enqueueDelta, markAcked } from "@/lib/offline/sync-queue";
import { normalizeProductUom } from "@/lib/inventory/uom";
import { postProductUpserts } from "@/lib/offline/inventory-sync-transport";
import {
  assertValidSpecialPriceRules,
  sortSpecialPriceRules,
  type ProductSpecialPriceRecord,
} from "@/lib/pricing/special-price";
import {
  buildProductCursorQuery,
  maxProductSyncCursor,
  parseProductSyncCursor,
  serializeProductSyncCursor,
} from "@/lib/sync/product-sync-cursor";

type ProductInput = {
  id_produk?: string;
  nama_produk: string;
  // Left out: keep the stored value.
  alternate_names?: string[];
  harga_beli?: number | null;
  harga_beli_unit_besar?: number | null;
  sku?: string;
  harga_jual: number;
  harga_jual_unit_besar?: number;
  stok_saat_ini?: number;
  stok_unit_besar_saat_ini?: number;
  is_active?: boolean;
  product_kind?: "NORMAL" | "PACKAGE";
  package_items?: ProductRecord["package_items"];
  is_marketplace?: boolean;
  marketplace_product_name?: string;
  marketplace_product_id?: string;
  marketplace_sku_id?: string;
  marketplace_large_product_id?: string;
  marketplace_large_sku_id?: string;
  unit_small_name?: string;
  unit_large_name?: string;
  unit_large_to_small?: number;
  allow_buy_in_small?: boolean;
  allow_buy_in_large?: boolean;
  allow_sell_in_small?: boolean;
  allow_sell_in_large?: boolean;
  special_prices?: ProductSpecialPriceRecord[];
};

const PRODUCT_SYNC_CURSOR_KEY = "inventory_products_last_sync_cursor";
const PRODUCT_SYNC_ROLE_KEY = "inventory_products_last_sync_role";
const PRODUCT_CATALOG_POLL_MS = 30_000;
const PRODUCT_SYNC_CURSOR_FUTURE_TOLERANCE_MS = 5 * 60 * 1_000;
const DEFAULT_PACKAGE_UNIT = "paket";

async function getProductSyncCursor() {
  const cursorMeta = await offlineDb.appMeta.get(PRODUCT_SYNC_CURSOR_KEY);
  const parsed = parseProductSyncCursor(cursorMeta?.value);
  if (!parsed) {
    return undefined;
  }
  if (parsed.timestamp > Date.now() + PRODUCT_SYNC_CURSOR_FUTURE_TOLERANCE_MS) {
    return undefined;
  }
  return serializeProductSyncCursor(parsed);
}

async function setProductSyncCursor(cursor: string) {
  const current = parseProductSyncCursor(await getProductSyncCursor());
  const incoming = parseProductSyncCursor(cursor);
  if (!incoming) {
    return current ? serializeProductSyncCursor(current) : undefined;
  }
  const nextCursor = serializeProductSyncCursor(maxProductSyncCursor(current, incoming));
  if (!nextCursor) {
    return undefined;
  }

  await offlineDb.appMeta.put({
    key: PRODUCT_SYNC_CURSOR_KEY,
    value: nextCursor,
  });

  return nextCursor;
}

function resolveCursor(value: unknown, fallback: string | undefined) {
  const parsed = parseProductSyncCursor(value);
  if (parsed) {
    return serializeProductSyncCursor(parsed);
  }
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return String(Math.trunc(value));
  }
  return fallback;
}

export function normalizeUpdatedAt(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return Date.now();
}

function parseUpdatedAtForCursor(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return undefined;
}

function validatePrice(harga: number, minimum = 100) {
  if (!Number.isInteger(harga)) {
    throw new Error("Harga jual harus bilangan bulat.");
  }
  if (harga < minimum || harga > 999999999) {
    throw new Error(`Harga jual harus antara ${minimum} dan 999999999.`);
  }
}

function validateOptionalPrice(harga: number | undefined) {
  if (harga === undefined) return;
  validatePrice(harga);
}

function optionalNumber(value: number | null | undefined) {
  return typeof value === "number" ? value : undefined;
}

function optionalString(value: string | null | undefined) {
  const normalized = value?.trim();
  return normalized ? normalized : undefined;
}

function normalizeProductKind(value: ProductInput["product_kind"] | ProductRecord["product_kind"]) {
  return value === "PACKAGE" ? "PACKAGE" : "NORMAL";
}

function normalizePackageItems(items: ProductRecord["package_items"]) {
  if (items === undefined) {
    return undefined;
  }

  const normalized = [];
  for (const item of items) {
    const componentProductId = item.component_product_id?.trim();
    if (!componentProductId) {
      throw new Error("ID produk komponen paket wajib diisi.");
    }
    if (item.component_unit !== "SMALL" && item.component_unit !== "LARGE") {
      throw new Error("Unit komponen paket tidak valid.");
    }
    if (!Number.isFinite(item.component_qty) || item.component_qty <= 0) {
      throw new Error("Qty komponen paket harus lebih dari 0.");
    }

    normalized.push({
      component_product_id: componentProductId,
      component_unit: item.component_unit,
      component_qty: item.component_qty,
    });
  }

  return normalized;
}

function normalizeSpecialPriceInput(
  nextRules: ProductSpecialPriceRecord[] | undefined,
  existingRules: ProductRecord["special_prices"],
) {
  if (nextRules === undefined) {
    return existingRules;
  }

  const normalizedRules = sortSpecialPriceRules(nextRules);
  assertValidSpecialPriceRules(normalizedRules);
  return normalizedRules;
}

function resolveCatalogProducts(rows: ProductRecord[]) {
  const normalizedRows = rows.map((row) => normalizeProductUom(row));
  const rowMap = new Map(normalizedRows.map((row) => [row.id_produk, row] as const));

  return normalizedRows.map((row) =>
    (row.product_kind ?? "NORMAL") === "PACKAGE"
      ? derivePackageCatalogRow(row, rowMap)
      : row,
  );
}

// "delta" tells the server to leave stock alone: every stock change travels as its own
// mutation. Rows queued by older app versions have no stock_mode and still send
// absolute stock.
function toProductSyncPayload(product: ProductRecord) {
  return { ...product, stock_mode: "delta" as const };
}

async function queueProductSync(product: ProductRecord) {
  return enqueueDelta({
    entityType: "inventory_product",
    entityId: product.id_produk,
    deltaPayload: JSON.stringify(toProductSyncPayload(product)),
    allowNegativeStock: true,
  });
}

function isRuntimeOnline() {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

function getPendingLocalProductLocks(queueRows: SyncQueueRecord[]) {
  const pendingProductIds = new Set<string>();
  const pendingMutationProductIds = new Set<string>();

  for (const row of queueRows) {
    const hasBlockingLocalSync = row.status === "pending" || row.status === "sent";
    if (!hasBlockingLocalSync) continue;
    if (row.entityType === "inventory_product") {
      pendingProductIds.add(row.entityId);
      continue;
    }
    if (row.entityType !== "inventory_mutation" && row.entityType !== "stock_receipt") {
      continue;
    }
    try {
      const payload = JSON.parse(row.deltaPayload) as {
        id_produk?: string;
        touched_product_ids?: string[];
      };
      if (payload.id_produk) {
        pendingMutationProductIds.add(payload.id_produk);
      }
      payload.touched_product_ids?.forEach((id) => pendingMutationProductIds.add(id));
    } catch {
      // Ignore malformed payload and keep best-effort server merge behavior.
    }
  }

  return { pendingProductIds, pendingMutationProductIds };
}

function buildCatalogProduct(input: ProductInput, existing: ProductRecord | undefined, now: number) {
  const productKind = normalizeProductKind(input.product_kind ?? existing?.product_kind);
  validatePrice(input.harga_jual, productKind === "PACKAGE" ? 0 : 100);
  validateOptionalPrice(input.harga_jual_unit_besar);
  const marketplaceState = normalizeProductMarketplace(input, existing);
  const normalizedPackageItems =
    productKind === "PACKAGE"
      ? normalizePackageItems(input.package_items ?? existing?.package_items ?? [])
      : undefined;
  if (productKind === "PACKAGE" && (!normalizedPackageItems || normalizedPackageItems.length === 0)) {
    throw new Error("Produk paket harus memiliki komponen.");
  }
  const specialPrices = normalizeSpecialPriceInput(input.special_prices, existing?.special_prices);
  return normalizeProductUom({
    ...(existing ?? {
      id_produk: input.id_produk ?? crypto.randomUUID(),
      nama_produk: "",
      harga_jual: input.harga_jual,
      stok_saat_ini: 0,
      is_active: true,
      updatedAt: now,
    }),
    nama_produk: input.nama_produk.trim(),
    alternate_names:
      input.alternate_names === undefined
        ? existing?.alternate_names
        : normalizeAlternateNames(input.alternate_names, input.nama_produk),
    harga_beli: input.harga_beli === undefined ? existing?.harga_beli : input.harga_beli,
    harga_beli_unit_besar:
      input.harga_beli_unit_besar === undefined
        ? existing?.harga_beli_unit_besar
        : input.harga_beli_unit_besar,
    product_kind: productKind,
    package_items: normalizedPackageItems,
    sku:
      input.sku === undefined ? existing?.sku : input.sku.trim() || undefined,
    ...marketplaceState,
    harga_jual: input.harga_jual,
    harga_jual_unit_besar:
      productKind === "PACKAGE"
        ? undefined
        : input.harga_jual_unit_besar ?? optionalNumber(existing?.harga_jual_unit_besar),
    // Stock changes are applied afterwards as mutations, never overwritten here.
    stok_saat_ini: existing?.stok_saat_ini ?? 0,
    stok_unit_besar_saat_ini: existing?.stok_unit_besar_saat_ini ?? 0,
    is_active: input.is_active ?? existing?.is_active ?? true,
    unit_small_name:
      productKind === "PACKAGE"
        ? input.unit_small_name ?? existing?.unit_small_name ?? DEFAULT_PACKAGE_UNIT
        : input.unit_small_name ?? existing?.unit_small_name,
    unit_large_name:
      productKind === "PACKAGE"
        ? undefined
        : input.unit_large_name ?? optionalString(existing?.unit_large_name),
    unit_large_to_small:
      productKind === "PACKAGE"
        ? undefined
        : input.unit_large_to_small ?? optionalNumber(existing?.unit_large_to_small),
    allow_buy_in_small:
      productKind === "PACKAGE"
        ? false
        : input.allow_buy_in_small ?? existing?.allow_buy_in_small,
    allow_buy_in_large:
      productKind === "PACKAGE"
        ? false
        : input.allow_buy_in_large ?? existing?.allow_buy_in_large,
    allow_sell_in_small:
      productKind === "PACKAGE"
        ? true
        : input.allow_sell_in_small ?? existing?.allow_sell_in_small,
    allow_sell_in_large:
      productKind === "PACKAGE"
        ? false
        : input.allow_sell_in_large ?? existing?.allow_sell_in_large,
    special_prices: specialPrices,
    updatedAt: now,
  });
}

// Saves the product and queues it. Call it inside a "rw" transaction that covers
// products and syncQueue.
export async function saveProductRecord(
  input: ProductInput,
  existing: ProductRecord | undefined,
  now: number,
) {
  const product = buildCatalogProduct(input, existing, now);
  await offlineDb.products.put(product);
  return { product, queueId: await queueProductSync(product) };
}

function getStockChanges(input: ProductInput, product: ProductRecord) {
  if ((product.product_kind ?? "NORMAL") === "PACKAGE") return [];
  const targets = [
    { unit: "SMALL" as const, target: input.stok_saat_ini, current: product.stok_saat_ini },
    {
      unit: "LARGE" as const,
      target: input.stok_unit_besar_saat_ini,
      current: product.stok_unit_besar_saat_ini ?? 0,
    },
  ];
  return targets.flatMap(({ unit, target, current }) => {
    if (target === undefined || !Number.isFinite(target)) return [];
    const delta = roundStock(target - current);
    return delta === 0 ? [] : [{ unit, delta }];
  });
}

export async function persistProductCatalog(input: ProductInput) {
  const now = Date.now();
  const session = await offlineDb.localSessions.get("active");

  const { product, queueId } = await offlineDb.transaction(
    "rw",
    offlineDb.products,
    offlineDb.inventoryMutationEvents,
    offlineDb.syncQueue,
    async () => {
      const existing = input.id_produk ? await offlineDb.products.get(input.id_produk) : undefined;
      const { product: base, queueId } = await saveProductRecord(input, existing, now);

      const changes = getStockChanges(input, base);
      if (changes.length > 0 && !session?.userId) {
        throw new Error("Sesi user tidak ditemukan.");
      }
      const product = { ...base };
      for (const [index, change] of changes.entries()) {
        await recordStockEvent(
          buildStockAdjustmentMutationEvent({
            id_transaksi: `product-edit-${base.id_produk}-${now}`,
            id_produk: base.id_produk,
            id_user: session!.userId,
            delta_qty: change.delta,
            unit_mutasi: change.unit,
            logical_clock: index + 1,
          }),
        );
        if (change.unit === "SMALL") {
          product.stok_saat_ini = roundStock(product.stok_saat_ini + change.delta);
        } else {
          product.stok_unit_besar_saat_ini = roundStock(
            (product.stok_unit_besar_saat_ini ?? 0) + change.delta,
          );
        }
      }
      return { product, queueId };
    },
  );

  if (isRuntimeOnline()) {
    try {
      await postProductUpserts([toProductSyncPayload(product)]);
      await markAcked(queueId);
      // Send the stock change right after the product instead of on the next tick.
      window.dispatchEvent(new Event(QUEUE_CHANGED_EVENT));
    } catch {
      // Keep queue pending for retry loop.
    }
  }

  return product;
}

async function fetchCatalog(cursor: string | undefined) {
  const response = await fetch(buildProductCursorQuery(cursor), { cache: "no-store" });
  if (!response.ok) return undefined;
  return (await response.json()) as {
    ok: boolean;
    cursor?: unknown;
    role?: string;
    products?: Array<ProductRecord & { updatedAt?: unknown }>;
  };
}

export function useProductCatalog() {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const syncPassRef = useRef<Promise<void> | null>(null);

  const refreshLocal = useCallback(async () => {
    const rows = await offlineDb.products.orderBy("nama_produk").toArray();
    setProducts(resolveCatalogProducts(rows.filter((item) => item.is_active)));
  }, []);

  const syncFromServer = useCallback(async () => {
    if (syncPassRef.current) {
      return syncPassRef.current;
    }

    syncPassRef.current = (async () => {
      try {
        const lastCursor = await getProductSyncCursor();
        let payload = await fetchCatalog(lastCursor);
        // The server leaves out purchase prices for a cashier. When the owner logs in on
        // the same device, fetch the whole catalog once so the prices are complete.
        const role = payload?.role;
        const roleChanged =
          role !== undefined && role !== (await offlineDb.appMeta.get(PRODUCT_SYNC_ROLE_KEY))?.value;
        if (roleChanged && role === "OWNER" && lastCursor) {
          payload = await fetchCatalog(undefined);
        }
        const serverProducts = payload?.products;
        if (!payload?.ok || !serverProducts) return;
        const serverUpdatedAts = serverProducts
          .map((product) => parseUpdatedAtForCursor(product.updatedAt))
          .filter((value): value is number => typeof value === "number");
        const maxFromRows =
          serverUpdatedAts.length > 0 ? Math.max(...serverUpdatedAts) : undefined;
        const nextCursor =
          resolveCursor(payload.cursor, maxFromRows ? String(maxFromRows) : lastCursor) ??
          (maxFromRows ? String(maxFromRows) : undefined) ??
          lastCursor;

        // Read the queue in the same transaction as the write, so a sale saved in
        // between cannot have its local stock overwritten by older server stock.
        await offlineDb.transaction("rw", offlineDb.products, offlineDb.syncQueue, async () => {
          const queueRows = await offlineDb.syncQueue
            .where("entityType")
            .anyOf("inventory_product", "inventory_mutation", "stock_receipt")
            .toArray();
          const { pendingProductIds, pendingMutationProductIds } =
            getPendingLocalProductLocks(queueRows);
          for (const product of serverProducts) {
            const hasLocalPendingChanges =
              pendingProductIds.has(product.id_produk) ||
              pendingMutationProductIds.has(product.id_produk);
            if (hasLocalPendingChanges) {
              continue;
            }
            const local =
              product.harga_beli === undefined
                ? await offlineDb.products.get(product.id_produk)
                : undefined;
            await offlineDb.products.put({
              ...(local && {
                harga_beli: local.harga_beli,
                harga_beli_unit_besar: local.harga_beli_unit_besar,
              }),
              ...normalizeProductUom(product),
              updatedAt: normalizeUpdatedAt(product.updatedAt),
            });
          }
        });
        if (typeof nextCursor === "string") {
          await setProductSyncCursor(nextCursor);
        }
        if (roleChanged) {
          await offlineDb.appMeta.put({ key: PRODUCT_SYNC_ROLE_KEY, value: role });
        }
        await refreshLocal();
      } catch {
        // Best-effort sync; local cache remains the source for offline continuity.
      }
    })().finally(() => {
      syncPassRef.current = null;
    });

    return syncPassRef.current;
  }, [refreshLocal]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await refreshLocal();
        if (mounted) setLoading(false);
        await syncFromServer();
      } catch (err) {
        if (!mounted) return;
        const message = err instanceof Error ? err.message : "Gagal memuat katalog produk.";
        setError(message);
        setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [refreshLocal, syncFromServer]);

  useEffect(() => {
    const syncOnReconnect = () => {
      syncFromServer().catch(() => undefined);
    };

    window.addEventListener("online", syncOnReconnect);
    return () => {
      window.removeEventListener("online", syncOnReconnect);
    };
  }, [syncFromServer]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      syncFromServer().catch(() => undefined);
    }, PRODUCT_CATALOG_POLL_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [syncFromServer]);

  const saveProduct = useCallback(
    async (input: ProductInput) => {
      const product = await persistProductCatalog(input);
      await refreshLocal();
      return product;
    },
    [refreshLocal],
  );

  return { products, loading, error, saveProduct, refreshLocal, syncFromServer };
}
