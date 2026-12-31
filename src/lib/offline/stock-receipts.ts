import { saveProductRecord } from "@/features/inventory/hooks/use-product-catalog";
import { roundStock } from "@/lib/inventory/quantity";
import {
  getNegativeStockCorrection,
  getReceiptStockChanges,
  RECEIPT_DATE_PATTERN,
  type StockChange,
} from "@/lib/inventory/stock-receipt";
import { getLargeUnitName, getSmallUnitName } from "@/lib/inventory/uom";
import { QUEUE_CHANGED_EVENT } from "@/lib/offline/connectivity-events";
import {
  offlineDb,
  type InventoryMutationUnit,
  type ProductRecord,
  type StockReceiptItemRecord,
  type StockReceiptRecord,
  type SupplierRecord,
} from "@/lib/offline/db";
import { getRetentionStartDate } from "@/lib/offline/retention";
import { enqueueDelta } from "@/lib/offline/sync-queue";

export type ReceiptLineInput = {
  // Set when the line already exists in the receipt being edited.
  item_id?: string;
  id_produk: string;
  unit: InventoryMutationUnit;
  qty: number;
  // undefined: not touched. null: cleared. Ignored unless the user is the owner.
  harga_beli?: number | null;
  // Only set when the selling price must change. Ignored unless the user is the owner.
  harga_jual?: number;
};

export type ReceiptInput = {
  id?: string;
  supplier_id: string;
  received_date: string;
  note?: string;
  lines: ReceiptLineInput[];
};

async function requireSession() {
  const session = await offlineDb.localSessions.get("active");
  if (!session?.userId) throw new Error("Sesi user tidak ditemukan.");
  return session;
}

function notifyQueueChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(QUEUE_CHANGED_EVENT));
}

export function normalizeSupplierName(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

export async function saveSupplier(input: { id?: string; name: string; phone?: string }) {
  const name = normalizeSupplierName(input.name);
  const phone = input.phone?.trim() || undefined;
  if (!name || name.length > 120) throw new Error("Nama supplier wajib diisi, maksimal 120 karakter.");
  if (phone && phone.length > 40) throw new Error("Nomor telepon maksimal 40 karakter.");

  const supplier = await offlineDb.transaction(
    "rw",
    offlineDb.suppliers,
    offlineDb.syncQueue,
    async () => {
      const same = await offlineDb.suppliers
        .filter((row) => row.id !== input.id && row.name.toLowerCase() === name.toLowerCase())
        .first();
      if (same) throw new Error(`Supplier "${same.name}" sudah terdaftar.`);
      const existing = input.id ? await offlineDb.suppliers.get(input.id) : undefined;
      const record: SupplierRecord = {
        id: existing?.id ?? crypto.randomUUID(),
        name,
        phone,
        updated_at: Math.max(Date.now(), (existing?.updated_at ?? 0) + 1),
      };
      await offlineDb.suppliers.put(record);
      await enqueueDelta({
        entityType: "supplier",
        entityId: record.id,
        deltaPayload: JSON.stringify(record),
        allowNegativeStock: true,
      });
      return record;
    },
  );
  notifyQueueChanged();
  return supplier;
}

function getStock(product: ProductRecord, unit: InventoryMutationUnit) {
  return unit === "SMALL" ? product.stok_saat_ini : (product.stok_unit_besar_saat_ini ?? 0);
}

async function applyLocalStock(changes: StockChange[], now: number) {
  for (const change of changes) {
    const product = await offlineDb.products.get(change.id_produk);
    if (!product) continue;
    const field = change.unit === "SMALL" ? "stok_saat_ini" : "stok_unit_besar_saat_ini";
    await offlineDb.products.put({
      ...product,
      [field]: roundStock(getStock(product, change.unit) + change.delta),
      updatedAt: now,
    });
  }
}

// The purchase prices and payment status are not in this payload: a cashier may send it,
// and the server keeps what it has.
async function queueReceipt(receipt: StockReceiptRecord, before: StockReceiptItemRecord[]) {
  const touched = new Set([...before, ...receipt.items].map((item) => item.id_produk));
  await enqueueDelta({
    entityType: "stock_receipt",
    entityId: receipt.id,
    deltaPayload: JSON.stringify({
      receipt: {
        id: receipt.id,
        supplier_id: receipt.supplier_id,
        supplier_name: receipt.supplier_name,
        received_date: receipt.received_date,
        note: receipt.note,
        is_deleted: receipt.is_deleted,
        created_by_user_id: receipt.created_by_user_id,
        created_by_username: receipt.created_by_username,
        edited_by_username: receipt.edited_by_username,
        created_at: receipt.created_at,
        updated_at: receipt.updated_at,
        items: receipt.items.map(({ id, id_produk, nama_produk, unit, unit_label, qty, correction }) => ({
          id,
          id_produk,
          nama_produk,
          unit,
          unit_label,
          qty,
          correction,
        })),
      },
      touched_product_ids: [...touched],
    }),
    allowNegativeStock: true,
  });
}

async function queueReceiptFinance(receipt: StockReceiptRecord) {
  await enqueueDelta({
    entityType: "stock_receipt_finance",
    entityId: receipt.id,
    deltaPayload: JSON.stringify({
      id: receipt.id,
      payment_status: receipt.payment_status,
      paid_at: receipt.paid_at,
      updated_at: receipt.finance_updated_at,
      // A price this device does not know is left out, so the server keeps it.
      prices: receipt.items
        .filter((item) => item.harga_beli !== undefined)
        .map((item) => ({ item_id: item.id, harga_beli: item.harga_beli })),
    }),
    allowNegativeStock: true,
  });
}

// Puts a receipt downloaded from older history on this device, so it can be edited here.
export async function keepReceiptLocally(receipt: StockReceiptRecord) {
  await offlineDb.transaction("rw", offlineDb.stockReceipts, async () => {
    if (!(await offlineDb.stockReceipts.get(receipt.id))) await offlineDb.stockReceipts.put(receipt);
  });
}

// An old delivery entered or edited later must not replace the latest purchase price.
async function hasNewerReceipt(receipt: StockReceiptRecord, item: StockReceiptItemRecord) {
  // Newer receipts of that time may already be gone from this device.
  if (receipt.received_date < getRetentionStartDate()) return true;
  const newer = await offlineDb.stockReceipts
    .where("received_date")
    .above(receipt.received_date)
    .filter(
      (row) =>
        row.id !== receipt.id &&
        !row.is_deleted &&
        row.items.some((other) => other.id_produk === item.id_produk && other.unit === item.unit),
    )
    .first();
  return Boolean(newer);
}

async function updateProductPrices(
  receipt: StockReceiptRecord,
  lines: ReceiptLineInput[],
  now: number,
) {
  for (const [index, line] of lines.entries()) {
    const item = receipt.items[index];
    const product = await offlineDb.products.get(line.id_produk);
    if (!product) continue;
    const isSmall = line.unit === "SMALL";
    const currentCost = isSmall ? product.harga_beli : product.harga_beli_unit_besar;
    const newCost =
      typeof line.harga_beli === "number" &&
      line.harga_beli !== currentCost &&
      !(await hasNewerReceipt(receipt, item))
        ? line.harga_beli
        : undefined;
    if (newCost === undefined && line.harga_jual === undefined) continue;

    await saveProductRecord(
      {
        id_produk: product.id_produk,
        nama_produk: product.nama_produk,
        harga_jual: isSmall ? (line.harga_jual ?? product.harga_jual) : product.harga_jual,
        harga_jual_unit_besar: isSmall ? undefined : line.harga_jual,
        harga_beli: isSmall ? newCost : undefined,
        harga_beli_unit_besar: isSmall ? undefined : newCost,
      },
      product,
      now,
    );
  }
}

function assertValidInput(input: ReceiptInput) {
  if (!RECEIPT_DATE_PATTERN.test(input.received_date)) throw new Error("Isi tanggal masuk barang.");
  if (input.lines.length === 0) throw new Error("Tambahkan minimal satu barang.");
  const keys = new Set(input.lines.map((line) => `${line.id_produk}|${line.unit}`));
  if (keys.size !== input.lines.length) {
    throw new Error("Ada barang dengan unit yang sama lebih dari satu baris. Gabungkan qty-nya.");
  }
  if (input.lines.some((line) => !(line.qty > 0))) throw new Error("Qty harus lebih dari 0.");
}

// Saves the receipt, its stock effect and the queue rows together, or not at all.
export async function saveStockReceipt(input: ReceiptInput) {
  assertValidInput(input);
  const session = await requireSession();
  const isOwner = session.role === "OWNER";

  const receipt = await offlineDb.transaction(
    "rw",
    [offlineDb.products, offlineDb.stockReceipts, offlineDb.suppliers, offlineDb.syncQueue],
    async () => {
      const supplier = await offlineDb.suppliers.get(input.supplier_id);
      if (!supplier) throw new Error("Pilih supplier dulu.");
      const existing = input.id ? await offlineDb.stockReceipts.get(input.id) : undefined;
      if (input.id && (!existing || existing.is_deleted)) {
        throw new Error("Transaksi barang masuk tidak ditemukan.");
      }
      const before = existing?.items ?? [];
      const now = Date.now();

      const items: StockReceiptItemRecord[] = [];
      for (const line of input.lines) {
        const product = await offlineDb.products.get(line.id_produk);
        const kept = before.find(
          (item) =>
            item.id === line.item_id && item.id_produk === line.id_produk && item.unit === line.unit,
        );
        if (!product && !kept) throw new Error("Produk tidak ditemukan.");
        // Stock as it would be without this receipt.
        const ownEffect = before
          .filter((item) => item.id_produk === line.id_produk && item.unit === line.unit)
          .reduce((total, item) => total + item.qty + item.correction, 0);
        items.push({
          id: kept?.id ?? crypto.randomUUID(),
          id_produk: line.id_produk,
          nama_produk: kept?.nama_produk ?? product!.nama_produk,
          unit: line.unit,
          unit_label:
            kept?.unit_label ??
            (line.unit === "SMALL" ? getSmallUnitName(product!) : getLargeUnitName(product!)),
          qty: line.qty,
          correction:
            kept?.correction ??
            getNegativeStockCorrection(roundStock(getStock(product!, line.unit) - ownEffect)),
          harga_beli: isOwner && line.harga_beli !== undefined ? line.harga_beli : kept?.harga_beli,
        });
      }

      const pricesChanged = items.some(
        (item) =>
          (item.harga_beli ?? null) !==
          (before.find((other) => other.id === item.id)?.harga_beli ?? null),
      );
      const record: StockReceiptRecord = {
        id: existing?.id ?? crypto.randomUUID(),
        supplier_id: supplier.id,
        supplier_name: supplier.name,
        received_date: input.received_date,
        note: input.note?.trim() || undefined,
        payment_status: existing?.payment_status ?? "UNPAID",
        paid_at: existing?.paid_at,
        is_deleted: false,
        created_by_user_id: existing?.created_by_user_id ?? session.userId,
        created_by_username: existing?.created_by_username ?? session.username,
        edited_by_username: existing ? session.username : undefined,
        created_at: existing?.created_at ?? now,
        updated_at: Math.max(now, (existing?.updated_at ?? 0) + 1),
        finance_updated_at: pricesChanged
          ? Math.max(now, (existing?.finance_updated_at ?? 0) + 1)
          : existing?.finance_updated_at,
        items,
      };

      await applyLocalStock(getReceiptStockChanges(before, items), now);
      if (isOwner) await updateProductPrices(record, input.lines, now);
      await offlineDb.stockReceipts.put(record);
      await queueReceipt(record, before);
      if (pricesChanged) await queueReceiptFinance(record);
      return record;
    },
  );
  notifyQueueChanged();
  return receipt;
}

// Takes back everything the receipt did to stock. Prices stay as they are.
export async function deleteStockReceipt(id: string) {
  const session = await requireSession();
  await offlineDb.transaction(
    "rw",
    [offlineDb.products, offlineDb.stockReceipts, offlineDb.syncQueue],
    async () => {
      const existing = await offlineDb.stockReceipts.get(id);
      if (!existing || existing.is_deleted) return;
      const now = Date.now();
      const record: StockReceiptRecord = {
        ...existing,
        is_deleted: true,
        edited_by_username: session.username,
        updated_at: Math.max(now, existing.updated_at + 1),
      };
      await applyLocalStock(getReceiptStockChanges(existing.items, []), now);
      await offlineDb.stockReceipts.put(record);
      await queueReceipt(record, existing.items);
    },
  );
  notifyQueueChanged();
}

export async function setStockReceiptPaid(id: string, paid: boolean) {
  const session = await requireSession();
  if (session.role !== "OWNER") throw new Error("Hanya owner yang boleh mengubah status pembayaran.");
  await offlineDb.transaction("rw", offlineDb.stockReceipts, offlineDb.syncQueue, async () => {
    const existing = await offlineDb.stockReceipts.get(id);
    if (!existing || existing.is_deleted) throw new Error("Transaksi barang masuk tidak ditemukan.");
    const now = Date.now();
    const record: StockReceiptRecord = {
      ...existing,
      payment_status: paid ? "PAID" : "UNPAID",
      paid_at: paid ? now : undefined,
      finance_updated_at: Math.max(now, (existing.finance_updated_at ?? 0) + 1),
    };
    await offlineDb.stockReceipts.put(record);
    await queueReceiptFinance(record);
  });
  notifyQueueChanged();
}
