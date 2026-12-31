import Dexie, { type EntityTable } from "dexie";
import type { PosLinePricingSnapshot, ProductSpecialPriceRecord } from "@/lib/pricing/special-price";

export type CredentialCacheRecord = {
  userId: string;
  username: string;
  encryptedVerifier: string;
  salt: string;
  iv: string;
  iterations: number;
  passwordVersion: number;
  role: "OWNER" | "CASHIER";
  updatedAt: number;
};

export type LocalSessionRecord = {
  key: "active";
  userId: string;
  username: string;
  role: "OWNER" | "CASHIER";
  passwordVersion: number;
  lastActivityAt: number;
  mustReloginAt: number;
};

export type SyncQueueRecord = {
  id?: number;
  status: "pending" | "sent" | "acked" | "failed";
  attemptCount: number;
  nextRetryAt: number;
  lastAttemptAt?: number;
  lastErrorReason?: string;
  lastErrorCode?: string;
  lastErrorAt?: number;
  entityType: string;
  entityId: string;
  deltaPayload: string;
  allowNegativeStock: boolean;
  createdAt: number;
};

export type AppMetaRecord = {
  key: string;
  value: string;
};

export type InventoryMutationType = "SALES_OUT" | "STOCK_IN" | "STOCK_ADJUSTMENT";
export type InventoryMutationUnit = "SMALL" | "LARGE";
export type ProductKind = "NORMAL" | "PACKAGE";

export type PackageItemRecord = {
  component_product_id: string;
  component_unit: InventoryMutationUnit;
  component_qty: number;
};

export type InventoryMutationEventRecord = {
  id_queue: string;
  id_transaksi: string;
  id_produk: string;
  id_user: string;
  jenis_mutasi: InventoryMutationType;
  unit_mutasi: InventoryMutationUnit;
  delta_qty: number;
  logical_clock: number;
  client_timestamp: number;
  createdAt: number;
};

export type ProductRecord = {
  id_produk: string;
  nama_produk: string;
  sku?: string;
  harga_jual: number;
  harga_jual_unit_besar?: number;
  // Other names the product is known by. Only used for searching, never printed.
  alternate_names?: string[];
  // Purchase prices. Only the owner may see them.
  harga_beli?: number | null;
  harga_beli_unit_besar?: number | null;
  stok_saat_ini: number;
  stok_unit_besar_saat_ini?: number;
  is_active: boolean;
  product_kind?: ProductKind;
  package_items?: PackageItemRecord[];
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
  updatedAt: number;
};

export type PosPaymentMethod = "cash" | "bank_transfer";

export type StockEffectSnapshot = {
  source_kind: "NORMAL" | "PACKAGE";
  effects: Array<{
    id_produk: string;
    nama_produk_snapshot: string;
    unit_mutasi: InventoryMutationUnit;
    qty_delta: number;
  }>;
};

export type PosTransactionLineRecord = {
  id_produk: string;
  nama_produk: string;
  unit_price: number;
  qty: number;
  unit_mutasi?: InventoryMutationUnit;
  unit_label?: string;
  line_discount: number;
  line_total: number;
  pricing_snapshot?: PosLinePricingSnapshot;
  stock_effect_snapshot?: StockEffectSnapshot;
};

export type PosTransactionRecord = {
  id_transaksi: string;
  short_id: string;
  kasir_user_id: string;
  kasir_username: string;
  payment_method: PosPaymentMethod;
  subtotal_amount: number;
  item_discount: number;
  order_discount: number;
  total_amount: number;
  amount_received?: number;
  change_amount?: number;
  counts_for_cash: boolean;
  note?: string;
  // Set by the server when the numbers of a synced sale do not add up.
  review_reason?: string;
  is_deleted?: boolean;
  editedAt?: number;
  editedByUserId?: string;
  editedByUsername?: string;
  deletedAt?: number;
  deletedByUserId?: string;
  deletedByUsername?: string;
  lines: PosTransactionLineRecord[];
  client_timestamp: number;
  createdAt: number;
};

// One cash drawer period for the store, from opening to closing.
export type CashSessionRecord = {
  id: string;
  opened_at: number;
  opened_by_user_id: string;
  opened_by_username: string;
  opening_cash: number;
  closed_at?: number;
  closed_by_user_id?: string;
  closed_by_username?: string;
  counted_cash?: number;
  expected_cash?: number;
  note?: string;
};

export type SupplierRecord = {
  id: string;
  name: string;
  phone?: string;
  updated_at: number;
};

export type StockReceiptItemRecord = {
  id: string;
  id_produk: string;
  nama_produk: string;
  unit: InventoryMutationUnit;
  unit_label: string;
  qty: number;
  // Stock added on top of qty to cancel a negative stock at the time of receipt.
  correction: number;
  // Only the owner may see it.
  harga_beli?: number | null;
};

// One delivery from a supplier. Its stock effect is qty + correction of every item.
export type StockReceiptRecord = {
  id: string;
  supplier_id: string;
  supplier_name: string;
  // yyyy-mm-dd, Jakarta calendar date
  received_date: string;
  note?: string;
  payment_status: "PAID" | "UNPAID";
  paid_at?: number;
  is_deleted: boolean;
  created_by_user_id: string;
  created_by_username: string;
  edited_by_username?: string;
  created_at: number;
  updated_at: number;
  // Last change of payment status or purchase prices, synced apart from the rest.
  finance_updated_at?: number;
  items: StockReceiptItemRecord[];
};

function normalizeInventoryMutationUnit(value: unknown): InventoryMutationUnit | undefined {
  return value === "SMALL" || value === "LARGE" ? value : undefined;
}

export function normalizeStockEffectSnapshot(value: unknown): StockEffectSnapshot | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  const candidate = value as {
    source_kind?: unknown;
    effects?: unknown;
  };
  const sourceKind =
    candidate.source_kind === "NORMAL" || candidate.source_kind === "PACKAGE"
      ? candidate.source_kind
      : undefined;
  if (!sourceKind || !Array.isArray(candidate.effects)) {
    return undefined;
  }

  const effects: StockEffectSnapshot["effects"] = [];
  for (const entry of candidate.effects) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return undefined;
    }

    const effect = entry as {
      id_produk?: unknown;
      nama_produk_snapshot?: unknown;
      unit_mutasi?: unknown;
      qty_delta?: unknown;
    };
    const idProduk = typeof effect.id_produk === "string" ? effect.id_produk.trim() : "";
    const namaProdukSnapshot =
      typeof effect.nama_produk_snapshot === "string" ? effect.nama_produk_snapshot.trim() : "";
    const unitMutasi = normalizeInventoryMutationUnit(effect.unit_mutasi);
    const qtyDelta =
      typeof effect.qty_delta === "number" && Number.isFinite(effect.qty_delta)
        ? effect.qty_delta
        : undefined;

    if (!idProduk || !namaProdukSnapshot || !unitMutasi || qtyDelta === undefined) {
      return undefined;
    }

    effects.push({
      id_produk: idProduk,
      nama_produk_snapshot: namaProdukSnapshot,
      unit_mutasi: unitMutasi,
      qty_delta: qtyDelta,
    });
  }

  return {
    source_kind: sourceKind,
    effects,
  };
}

class LocalPosDatabase extends Dexie {
  credentialCache!: EntityTable<CredentialCacheRecord, "username">;
  localSessions!: EntityTable<LocalSessionRecord, "key">;
  syncQueue!: EntityTable<SyncQueueRecord, "id">;
  appMeta!: EntityTable<AppMetaRecord, "key">;
  inventoryMutationEvents!: EntityTable<InventoryMutationEventRecord, "id_queue">;
  products!: EntityTable<ProductRecord, "id_produk">;
  posTransactions!: EntityTable<PosTransactionRecord, "id_transaksi">;
  cashSessions!: EntityTable<CashSessionRecord, "id">;
  suppliers!: EntityTable<SupplierRecord, "id">;
  stockReceipts!: EntityTable<StockReceiptRecord, "id">;

  constructor() {
    super("asiatek-pos-local-db");
    this.version(1).stores({
      credentialCache: "username, updatedAt, passwordVersion, role",
      localSessions: "key, username, lastActivityAt, mustReloginAt",
      syncQueue:
        "++id, status, attemptCount, nextRetryAt, entityType, entityId, createdAt",
      appMeta: "key",
    });
    this.version(2).stores({
      credentialCache: "username, userId, updatedAt, passwordVersion, role",
      localSessions: "key, username, lastActivityAt, mustReloginAt",
      syncQueue:
        "++id, status, attemptCount, nextRetryAt, entityType, entityId, createdAt",
      appMeta: "key",
    });
    this.version(3).stores({
      credentialCache: "username, userId, updatedAt, passwordVersion, role",
      localSessions: "key, username, lastActivityAt, mustReloginAt",
      syncQueue:
        "++id, status, attemptCount, nextRetryAt, entityType, entityId, createdAt",
      appMeta: "key",
      inventoryMutationEvents:
        "id_queue, id_transaksi, id_produk, id_user, jenis_mutasi, client_timestamp, logical_clock",
    });
    this.version(4).stores({
      credentialCache: "username, userId, updatedAt, passwordVersion, role",
      localSessions: "key, username, lastActivityAt, mustReloginAt",
      syncQueue:
        "++id, status, attemptCount, nextRetryAt, entityType, entityId, createdAt",
      appMeta: "key",
      inventoryMutationEvents:
        "id_queue, id_transaksi, id_produk, id_user, jenis_mutasi, client_timestamp, logical_clock",
      products: "id_produk, nama_produk, sku, harga_jual, stok_saat_ini, is_active, updatedAt",
    });
    this.version(5).stores({
      credentialCache: "username, userId, updatedAt, passwordVersion, role",
      localSessions: "key, username, lastActivityAt, mustReloginAt",
      syncQueue:
        "++id, status, attemptCount, nextRetryAt, entityType, entityId, createdAt",
      appMeta: "key",
      inventoryMutationEvents:
        "id_queue, id_transaksi, id_produk, id_user, jenis_mutasi, unit_mutasi, client_timestamp, logical_clock",
      products:
        "id_produk, nama_produk, sku, harga_jual, harga_jual_unit_besar, stok_saat_ini, stok_unit_besar_saat_ini, is_active, updatedAt",
    });
    this.version(6).stores({
      credentialCache: "username, userId, updatedAt, passwordVersion, role",
      localSessions: "key, username, lastActivityAt, mustReloginAt",
      syncQueue:
        "++id, status, attemptCount, nextRetryAt, entityType, entityId, createdAt",
      appMeta: "key",
      inventoryMutationEvents:
        "id_queue, id_transaksi, id_produk, id_user, jenis_mutasi, unit_mutasi, client_timestamp, logical_clock",
      products:
        "id_produk, nama_produk, sku, harga_jual, harga_jual_unit_besar, stok_saat_ini, stok_unit_besar_saat_ini, is_active, updatedAt",
      posTransactions: "id_transaksi, short_id, payment_method, counts_for_cash, client_timestamp, createdAt",
    });
    this.version(7).stores({
      credentialCache: "username, userId, updatedAt, passwordVersion, role",
      localSessions: "key, username, lastActivityAt, mustReloginAt",
      syncQueue:
        "++id, status, attemptCount, nextRetryAt, entityType, entityId, createdAt",
      appMeta: "key",
      inventoryMutationEvents:
        "id_queue, id_transaksi, id_produk, id_user, jenis_mutasi, unit_mutasi, client_timestamp, logical_clock",
      products:
        "id_produk, nama_produk, sku, harga_jual, harga_jual_unit_besar, stok_saat_ini, stok_unit_besar_saat_ini, is_active, updatedAt",
      posTransactions:
        "id_transaksi, short_id, payment_method, counts_for_cash, is_deleted, client_timestamp, createdAt",
    });
    this.version(8).stores({
      credentialCache: "username, userId, updatedAt, passwordVersion, role",
      localSessions: "key, username, lastActivityAt, mustReloginAt",
      syncQueue:
        "++id, status, attemptCount, nextRetryAt, entityType, entityId, createdAt",
      appMeta: "key",
      inventoryMutationEvents:
        "id_queue, id_transaksi, id_produk, id_user, jenis_mutasi, unit_mutasi, client_timestamp, logical_clock",
      products:
        "id_produk, nama_produk, sku, product_kind, harga_jual, harga_jual_unit_besar, stok_saat_ini, stok_unit_besar_saat_ini, is_active, updatedAt",
      posTransactions:
        "id_transaksi, short_id, payment_method, counts_for_cash, is_deleted, client_timestamp, createdAt",
    });
    // Only adds a table. Tables not named here are kept as they are.
    this.version(9).stores({ cashSessions: "id, opened_at" });
    // Only adds tables.
    this.version(10).stores({
      suppliers: "id, name",
      stockReceipts: "id, supplier_id, received_date",
    });
  }
}

export const offlineDb = new LocalPosDatabase();
