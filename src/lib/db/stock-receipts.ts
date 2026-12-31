import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { roundStock } from "@/lib/inventory/quantity";
import { getReceiptStockChanges, RECEIPT_DATE_PATTERN } from "@/lib/inventory/stock-receipt";

const MAX_ITEMS = 500;
const MAX_QTY = 10_000_000;
const PAGE_SIZE = 200;
const HISTORY_PAGE_SIZE = 50;
// A row written by a slow transaction can become visible after a newer one was read.
const CURSOR_OVERLAP_MS = 60_000;

export class StockReceiptError extends Error {
  constructor(readonly code: "PRODUCT_NOT_FOUND" | "RECEIPT_NOT_FOUND") {
    super(code);
  }
}

export type SupplierInput = { id: string; name: string; phone?: string; updated_at: number };

export type ReceiptInput = {
  id: string;
  supplier_id: string;
  supplier_name: string;
  received_date: string;
  note?: string;
  is_deleted: boolean;
  created_by_user_id: string;
  created_by_username: string;
  edited_by_username?: string;
  created_at: number;
  updated_at: number;
  items: Array<{
    id: string;
    id_produk: string;
    nama_produk: string;
    unit: "SMALL" | "LARGE";
    unit_label: string;
    qty: number;
    correction: number;
  }>;
};

export type ReceiptFinanceInput = {
  id: string;
  payment_status: "PAID" | "UNPAID";
  paid_at?: number;
  updated_at: number;
  prices: Array<{ item_id: string; harga_beli: number | null }>;
};

function isText(value: unknown, max = 200) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

function isOptionalText(value: unknown, max = 200) {
  return value === undefined || (typeof value === "string" && value.length <= max);
}

function isTime(value: unknown) {
  return Number.isInteger(value) && (value as number) > 0 && (value as number) < 8.64e15;
}

export function isValidSupplier(value: unknown): value is SupplierInput {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return isText(row.id) && isText(row.name, 120) && isOptionalText(row.phone, 40) && isTime(row.updated_at);
}

export function isValidReceipt(value: unknown): value is ReceiptInput {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  if (
    ![row.id, row.supplier_id, row.supplier_name, row.created_by_user_id, row.created_by_username].every(
      (item) => isText(item),
    ) ||
    typeof row.received_date !== "string" ||
    !RECEIPT_DATE_PATTERN.test(row.received_date) ||
    !isOptionalText(row.note, 1_000) ||
    !isOptionalText(row.edited_by_username) ||
    typeof row.is_deleted !== "boolean" ||
    !isTime(row.created_at) ||
    !isTime(row.updated_at) ||
    !Array.isArray(row.items) ||
    row.items.length === 0 ||
    row.items.length > MAX_ITEMS
  ) {
    return false;
  }
  const items = row.items as Array<Record<string, unknown> | null>;
  if (new Set(items.map((item) => item?.id)).size !== items.length) return false;
  return items.every(
    (item) =>
      item !== null &&
      typeof item === "object" &&
      [item.id, item.id_produk, item.unit_label].every((text) => isText(text)) &&
      isText(item.nama_produk, 500) &&
      (item.unit === "SMALL" || item.unit === "LARGE") &&
      typeof item.qty === "number" &&
      item.qty > 0 &&
      item.qty <= MAX_QTY &&
      typeof item.correction === "number" &&
      item.correction >= 0 &&
      item.correction <= MAX_QTY,
  );
}

export function isValidReceiptFinance(value: unknown): value is ReceiptFinanceInput {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    isText(row.id) &&
    (row.payment_status === "PAID" || row.payment_status === "UNPAID") &&
    (row.paid_at === undefined || isTime(row.paid_at)) &&
    isTime(row.updated_at) &&
    Array.isArray(row.prices) &&
    row.prices.length <= MAX_ITEMS &&
    row.prices.every(
      (price) =>
        price &&
        isText(price.item_id) &&
        (price.harga_beli === null ||
          (Number.isInteger(price.harga_beli) && price.harga_beli >= 0 && price.harga_beli <= 999_999_999)),
    )
  );
}

export async function listSuppliers() {
  const rows = await prisma.supplier.findMany({ orderBy: { name: "asc" } });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    phone: row.phone ?? undefined,
    updated_at: row.client_updated_at.getTime(),
  }));
}

export async function saveSupplier(input: SupplierInput) {
  const data = {
    name: input.name.trim(),
    phone: input.phone?.trim() || null,
    client_updated_at: new Date(input.updated_at),
  };
  await prisma.$transaction([
    prisma.supplier.createMany({ data: [{ id: input.id, ...data }], skipDuplicates: true }),
    prisma.supplier.updateMany({
      where: { id: input.id, client_updated_at: { lt: data.client_updated_at } },
      data,
    }),
  ]);
}

async function applyStockChanges(
  trx: Prisma.TransactionClient,
  input: ReceiptInput,
  userId: string,
  isNew: boolean,
  changes: ReturnType<typeof getReceiptStockChanges>,
) {
  for (const [index, change] of changes.entries()) {
    const field = change.unit === "SMALL" ? "stok_saat_ini" : "stok_unit_besar_saat_ini";
    const product = await trx.product.findUnique({
      where: { id_produk: change.id_produk },
      select: { stok_saat_ini: true, stok_unit_besar_saat_ini: true },
    });
    if (!product) continue;
    await trx.product.update({
      where: { id_produk: change.id_produk },
      data: { [field]: roundStock(product[field] + change.delta), last_synced_at: new Date() },
    });
    await trx.inventoryMutationEvent.create({
      data: {
        id_queue: `receipt-${input.id}-${input.updated_at}-${change.id_produk}-${change.unit}`,
        id_transaksi: input.id,
        id_produk: change.id_produk,
        id_user: userId,
        jenis_mutasi: isNew ? "STOCK_IN" : "STOCK_ADJUSTMENT",
        unit_mutasi: change.unit,
        delta_qty: change.delta,
        logical_clock: index + 1,
        client_timestamp: new Date(input.updated_at),
      },
    });
  }
}

// Saves the receipt and moves stock in one database transaction. The stock change is
// worked out here from the stored receipt, so sending the same version twice, or two
// devices editing the same receipt, cannot make stock and receipt disagree.
export async function saveStockReceipt(
  input: ReceiptInput,
  userId: string,
  touchedProductIds: string[] = [],
) {
  await prisma.$transaction(
    async (trx) => {
      await trx.$queryRaw`SELECT 1 FROM "StockReceipt" WHERE "id" = ${input.id} FOR UPDATE`;
      const existing = await trx.stockReceipt.findUnique({
        where: { id: input.id },
        include: { items: true },
      });
      if (existing && input.updated_at <= existing.content_updated_at.getTime()) {
        // A newer edit from another device already won. Mark the rows as changed, so the
        // sending device downloads them again and drops its own version.
        await trx.stockReceipt.update({ where: { id: input.id }, data: { updatedAt: new Date() } });
        await trx.product.updateMany({
          where: { id_produk: { in: touchedProductIds } },
          data: { last_synced_at: new Date() },
        });
        return;
      }

      const before = existing && !existing.is_deleted ? existing.items : [];
      const after = input.is_deleted ? [] : input.items;
      // Always lock in the same order, so two receipts saved at once cannot deadlock.
      const productIds = [...new Set([...before, ...after].map((item) => item.id_produk))].sort();
      for (const id of productIds) {
        await trx.$queryRaw`SELECT 1 FROM "Product" WHERE "id_produk" = ${id} FOR UPDATE`;
      }
      const found = await trx.product.findMany({
        where: { id_produk: { in: productIds } },
        select: { id_produk: true },
      });
      const foundIds = new Set(found.map((product) => product.id_produk));
      if (after.some((item) => !foundIds.has(item.id_produk))) {
        throw new StockReceiptError("PRODUCT_NOT_FOUND");
      }

      const data = {
        supplier_id: input.supplier_id,
        supplier_name: input.supplier_name,
        received_date: input.received_date,
        note: input.note || null,
        is_deleted: input.is_deleted,
        edited_by_username: input.edited_by_username ?? null,
        content_updated_at: new Date(input.updated_at),
      };
      await trx.stockReceipt.upsert({
        where: { id: input.id },
        update: data,
        create: {
          id: input.id,
          ...data,
          created_by_user_id: input.created_by_user_id,
          created_by_username: input.created_by_username,
          created_at: new Date(input.created_at),
        },
      });
      await trx.stockReceiptItem.deleteMany({
        where: { receipt_id: input.id, id: { notIn: input.items.map((item) => item.id) } },
      });
      // harga_beli is not in this payload. It is kept for items that stay.
      const knownItems = new Set(existing?.items.map((item) => item.id));
      for (const [position, item] of input.items.entries()) {
        const itemData = {
          id_produk: item.id_produk,
          nama_produk: item.nama_produk,
          unit: item.unit,
          unit_label: item.unit_label,
          qty: roundStock(item.qty),
          correction: roundStock(item.correction),
          position,
        };
        if (knownItems.has(item.id)) {
          await trx.stockReceiptItem.update({ where: { id: item.id }, data: itemData });
        } else {
          await trx.stockReceiptItem.create({
            data: { id: item.id, receipt_id: input.id, ...itemData },
          });
        }
      }

      await applyStockChanges(trx, input, userId, !existing, getReceiptStockChanges(before, after));
    },
    { timeout: 30_000 },
  );
}

export async function saveReceiptFinance(input: ReceiptFinanceInput) {
  await prisma.$transaction(
    async (trx) => {
      await trx.$queryRaw`SELECT 1 FROM "StockReceipt" WHERE "id" = ${input.id} FOR UPDATE`;
      const existing = await trx.stockReceipt.findUnique({
        where: { id: input.id },
        select: { finance_updated_at: true },
      });
      if (!existing) throw new StockReceiptError("RECEIPT_NOT_FOUND");
      if (existing.finance_updated_at && input.updated_at <= existing.finance_updated_at.getTime()) {
        await trx.stockReceipt.update({ where: { id: input.id }, data: { updatedAt: new Date() } });
        return;
      }

      await trx.stockReceipt.update({
        where: { id: input.id },
        data: {
          payment_status: input.payment_status,
          paid_at: input.payment_status === "PAID" ? new Date(input.paid_at ?? input.updated_at) : null,
          finance_updated_at: new Date(input.updated_at),
        },
      });
      for (const price of input.prices) {
        await trx.stockReceiptItem.updateMany({
          where: { id: price.item_id, receipt_id: input.id },
          data: { harga_beli: price.harga_beli },
        });
      }
    },
    { timeout: 30_000 },
  );
}

type ReceiptRow = Prisma.StockReceiptGetPayload<{ include: { items: true } }>;

function toClientReceipt(row: ReceiptRow, includePrices: boolean) {
  return {
    id: row.id,
    supplier_id: row.supplier_id,
    supplier_name: row.supplier_name,
    received_date: row.received_date,
    note: row.note ?? undefined,
    payment_status: row.payment_status === "PAID" ? "PAID" : "UNPAID",
    paid_at: row.paid_at?.getTime(),
    is_deleted: row.is_deleted,
    created_by_user_id: row.created_by_user_id,
    created_by_username: row.created_by_username,
    edited_by_username: row.edited_by_username ?? undefined,
    created_at: row.created_at.getTime(),
    updated_at: row.content_updated_at.getTime(),
    finance_updated_at: row.finance_updated_at?.getTime(),
    items: row.items.map((item) => ({
      id: item.id,
      id_produk: item.id_produk,
      nama_produk: item.nama_produk,
      unit: item.unit,
      unit_label: item.unit_label,
      qty: item.qty,
      correction: item.correction,
      ...(includePrices ? { harga_beli: item.harga_beli } : {}),
    })),
  };
}

export async function listStockReceipts(options: { since: number; after?: string; includePrices: boolean }) {
  const rows = await prisma.stockReceipt.findMany({
    where: options.after
      ? {
          OR: [
            { updatedAt: { gt: new Date(options.since) } },
            { updatedAt: new Date(options.since), id: { gt: options.after } },
          ],
        }
      : { updatedAt: { gte: new Date(Math.max(0, options.since - CURSOR_OVERLAP_MS)) } },
    include: { items: { orderBy: { position: "asc" } } },
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    take: PAGE_SIZE,
  });
  const last = rows.at(-1);
  return {
    has_more: rows.length === PAGE_SIZE,
    since: last?.updatedAt.getTime() ?? options.since,
    after: last?.id,
    receipts: rows.map((row) => toClientReceipt(row, options.includePrices)),
  };
}

export async function listOlderStockReceipts(options: {
  before: string;
  skip: number;
  supplierId?: string;
  includePrices: boolean;
}) {
  const rows = await prisma.stockReceipt.findMany({
    where: {
      is_deleted: false,
      received_date: { lt: options.before },
      supplier_id: options.supplierId,
    },
    include: { items: { orderBy: { position: "asc" } } },
    orderBy: [{ received_date: "desc" }, { created_at: "desc" }, { id: "desc" }],
    skip: options.skip,
    take: HISTORY_PAGE_SIZE + 1,
  });
  return {
    has_more: rows.length > HISTORY_PAGE_SIZE,
    receipts: rows
      .slice(0, HISTORY_PAGE_SIZE)
      .map((row) => toClientReceipt(row, options.includePrices)),
  };
}
