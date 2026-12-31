import { applyStockChange } from "@/lib/inventory/unit-conversion";
import { offlineDb, type InventoryMutationEventRecord } from "@/lib/offline/db";

// Applies one stock change to the local product and queues it for the server.
// Call it inside a "rw" transaction that covers products, inventoryMutationEvents
// and syncQueue, so the stock and the queue row are saved together or not at all.
export async function recordStockEvent(
  event: InventoryMutationEventRecord,
  options?: { requireProduct?: boolean },
) {
  const product = await offlineDb.products.get(event.id_produk);
  if (!product && options?.requireProduct) {
    throw new Error("Produk tidak ditemukan.");
  }

  const now = Date.now();
  if (product) {
    const next = applyStockChange(product, event);
    await offlineDb.products.put({
      ...product,
      stok_saat_ini: next.small,
      stok_unit_besar_saat_ini: next.large,
      updatedAt: now,
    });
  }

  await offlineDb.inventoryMutationEvents.add(event);
  await offlineDb.syncQueue.add({
    status: "pending",
    attemptCount: 0,
    nextRetryAt: now,
    entityType: "inventory_mutation",
    entityId: event.id_queue,
    deltaPayload: JSON.stringify(event),
    allowNegativeStock: true,
    createdAt: now,
  });

  return event;
}
