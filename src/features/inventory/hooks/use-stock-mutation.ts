import { offlineDb } from "@/lib/offline/db";
import {
  buildStockAdjustmentMutationEvent,
  buildStockInMutationEvent,
  type MutationBuilderInput,
} from "@/lib/inventory/mutation-event";
import { normalizeQuantityInput } from "@/lib/inventory/quantity";
import { recordStockEvent } from "@/lib/offline/stock-events";

type MutationKind = "STOCK_IN" | "STOCK_ADJUSTMENT";

type StockMutationInput = Omit<MutationBuilderInput, "id_user"> & {
  jenis_mutasi: MutationKind;
};

export async function persistStockMutation(input: StockMutationInput) {
  const activeSession = await offlineDb.localSessions.get("active");
  if (!activeSession?.userId) {
    throw new Error("Sesi user tidak ditemukan.");
  }

  const baseInput: MutationBuilderInput = {
    ...input,
    delta_qty: input.jenis_mutasi === "STOCK_IN" ? normalizeQuantityInput(String(input.delta_qty)) : input.delta_qty,
    id_user: activeSession.userId,
  };
  const event =
    input.jenis_mutasi === "STOCK_ADJUSTMENT"
      ? buildStockAdjustmentMutationEvent(baseInput)
      : buildStockInMutationEvent(baseInput);

  return offlineDb.transaction(
    "rw",
    offlineDb.products,
    offlineDb.inventoryMutationEvents,
    offlineDb.syncQueue,
    () => recordStockEvent(event, { requireProduct: input.jenis_mutasi === "STOCK_IN" }),
  );
}
