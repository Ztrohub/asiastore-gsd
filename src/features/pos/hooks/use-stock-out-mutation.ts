"use client";

import { useCallback, useState } from "react";
import { offlineDb, type InventoryMutationUnit } from "@/lib/offline/db";
import { buildSalesOutMutationEvent, type MutationBuilderInput } from "@/lib/inventory/mutation-event";
import { normalizeQuantityInput } from "@/lib/inventory/quantity";
import type { InventoryMutationEventRecord } from "@/lib/offline/db";
import { recordStockEvent } from "@/lib/offline/stock-events";

type StockOutInput = Omit<MutationBuilderInput, "id_user" | "delta_qty"> & {
  delta_qty: number;
  unit_mutasi?: InventoryMutationUnit;
};

export async function persistStockOutMutation(input: StockOutInput): Promise<InventoryMutationEventRecord> {
  const activeSession = await offlineDb.localSessions.get("active");
  if (!activeSession?.userId) {
    throw new Error("Sesi user tidak ditemukan.");
  }

  const event = buildSalesOutMutationEvent({
    ...input,
    unit_mutasi: input.unit_mutasi ?? "SMALL",
    delta_qty: -normalizeQuantityInput(String(Math.abs(input.delta_qty))),
    id_user: activeSession.userId,
  });

  // A product missing on this device must not block the sale. The event is still
  // queued, and the server applies it to its own stock.
  return offlineDb.transaction(
    "rw",
    offlineDb.products,
    offlineDb.inventoryMutationEvents,
    offlineDb.syncQueue,
    () => recordStockEvent(event),
  );
}

export function useStockOutMutation() {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitStockOut = useCallback(async (input: StockOutInput) => {
    setSubmitting(true);
    setError(null);
    try {
      return await persistStockOutMutation(input);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal simpan stock out.";
      setError(message);
      throw err;
    } finally {
      setSubmitting(false);
    }
  }, []);

  return { submitStockOut, submitting, error };
}
