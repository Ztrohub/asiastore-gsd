import { prisma } from "@/lib/db/prisma";
import { applyStockChange } from "@/lib/inventory/unit-conversion";
import type { Prisma } from "@prisma/client";
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library";

export type InventoryDeltaEvent = {
  id_queue: string;
  id_transaksi: string;
  id_produk: string;
  id_user?: string;
  jenis_mutasi: "SALES_OUT" | "STOCK_IN" | "STOCK_ADJUSTMENT";
  unit_mutasi?: "SMALL" | "LARGE";
  delta_qty: number;
  logical_clock: number;
  received_seq: number;
  client_timestamp: number;
};

type ReplayResult = {
  appliedOrder: string[];
  acks: Array<{ id_queue: string; status: "acked" | "failed"; reason?: string }>;
  finalStockByProduct: Record<string, number>;
  transactionMode: "sequential";
  orderingPolicy: "fifo_server_receive_then_client_timestamp";
};

const KNOWN_REPLAY_FAILURE_REASONS = new Set([
  "MISSING_USER_ID",
  "PRODUCT_NOT_FOUND",
]);

function mapReplayFailureReason(error: unknown): string {
  if (
    error instanceof PrismaClientKnownRequestError &&
    error.code === "P2025"
  ) {
    return "PRODUCT_NOT_FOUND";
  }
  if (!(error instanceof Error)) {
    return "REPLAY_WRITE_FAILED";
  }
  if (KNOWN_REPLAY_FAILURE_REASONS.has(error.message)) {
    return error.message;
  }
  return "REPLAY_WRITE_FAILED";
}

function orderEvents(events: InventoryDeltaEvent[]) {
  return [...events].sort((a, b) => {
    if (a.received_seq !== b.received_seq) return a.received_seq - b.received_seq;
    return a.client_timestamp - b.client_timestamp;
  });
}

function normalizePersistedStock(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return value;
}

export async function applyInventoryDeltaBatch(events: InventoryDeltaEvent[]): Promise<ReplayResult> {
  const ordered = orderEvents(events);
  const finalStockByProduct: Record<string, number> = {};
  const appliedOrder: string[] = [];
  const acks: Array<{ id_queue: string; status: "acked" | "failed"; reason?: string }> = [];

  if (!process.env.DATABASE_URL) {
    for (const event of ordered) {
      acks.push({ id_queue: event.id_queue, status: "failed", reason: "SERVER_DB_UNAVAILABLE" });
    }
    return {
      appliedOrder,
      acks,
      finalStockByProduct,
      transactionMode: "sequential",
      orderingPolicy: "fifo_server_receive_then_client_timestamp",
    };
  }

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    for (const event of ordered) {
      try {
        const existing = await tx.inventoryMutationEvent.findUnique({
          where: { id_queue: event.id_queue },
          select: { id_queue: true },
        });
        if (!existing) {
          if (!event.id_user) {
            throw new Error("MISSING_USER_ID");
          }

          // Check the product before writing the event row, so a failed event
          // never leaves a stored row that would later be acked without stock.
          // Lock the row so two devices syncing at once cannot overwrite each other.
          await tx.$queryRaw`SELECT 1 FROM "Product" WHERE "id_produk" = ${event.id_produk} FOR UPDATE`;
          const currentProduct = await tx.product.findUnique({
            where: { id_produk: event.id_produk },
            select: {
              stok_saat_ini: true,
              stok_unit_besar_saat_ini: true,
              unit_large_name: true,
              unit_large_to_small: true,
            },
          });
          if (!currentProduct) {
            throw new Error("PRODUCT_NOT_FOUND");
          }

          // skipDuplicates uses ON CONFLICT DO NOTHING, so a concurrent duplicate
          // does not raise a database error. A raised error would abort the whole
          // interactive transaction and fail the other events in this batch.
          const inserted = await tx.inventoryMutationEvent.createMany({
            data: [
              {
                id_queue: event.id_queue,
                id_transaksi: event.id_transaksi,
                id_produk: event.id_produk,
                id_user: event.id_user,
                jenis_mutasi: event.jenis_mutasi,
                unit_mutasi: event.unit_mutasi ?? "SMALL",
                delta_qty: event.delta_qty,
                logical_clock: event.logical_clock,
                client_timestamp: new Date(event.client_timestamp),
              },
            ],
            skipDuplicates: true,
          });
          if (inserted.count === 0) {
            // Already recorded by an earlier or concurrent delivery: no stock change.
            acks.push({ id_queue: event.id_queue, status: "acked" });
            continue;
          }

          const next = applyStockChange(
            {
              ...currentProduct,
              stok_saat_ini: normalizePersistedStock(currentProduct.stok_saat_ini),
              stok_unit_besar_saat_ini: normalizePersistedStock(currentProduct.stok_unit_besar_saat_ini),
            },
            event,
          );
          if (next.opened > 0) {
            // Record the opened units too, so the events still add up to the stock per unit.
            const conversion = {
              id_transaksi: event.id_transaksi,
              id_produk: event.id_produk,
              id_user: event.id_user,
              jenis_mutasi: "STOCK_ADJUSTMENT" as const,
              logical_clock: event.logical_clock,
              client_timestamp: new Date(event.client_timestamp),
            };
            await tx.inventoryMutationEvent.createMany({
              data: [
                { ...conversion, id_queue: `${event.id_queue}-open-large`, unit_mutasi: "LARGE", delta_qty: -next.opened },
                {
                  ...conversion,
                  id_queue: `${event.id_queue}-open-small`,
                  unit_mutasi: "SMALL",
                  delta_qty: next.opened * next.factor,
                },
              ],
            });
          }

          await tx.product.update({
            where: { id_produk: event.id_produk },
            data: {
              stok_saat_ini: next.small,
              stok_unit_besar_saat_ini: next.large,
              last_synced_at: new Date(event.client_timestamp),
            },
          });
          finalStockByProduct[event.id_produk] = next.small;
          appliedOrder.push(event.id_queue);
        }
        acks.push({ id_queue: event.id_queue, status: "acked" });
      } catch (error) {
        acks.push({ id_queue: event.id_queue, status: "failed", reason: mapReplayFailureReason(error) });
      }
    }
  });

  return {
    appliedOrder,
    acks,
    finalStockByProduct,
    transactionMode: "sequential",
    orderingPolicy: "fifo_server_receive_then_client_timestamp",
  };
}
