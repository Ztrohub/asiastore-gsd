import type { PosTransactionBatchInput } from "@/lib/db/pos-transactions";

const MAX_INT32 = 2_147_483_647;

function isText(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}

function isAmount(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_INT32;
}

function isOptionalNumber(value: unknown) {
  return value === undefined || value === null || (typeof value === "number" && Number.isFinite(value));
}

// Only rejects what the database could not store as a sale. Anything merely odd is
// kept and marked by findTransactionIssue, because an offline sale did happen.
export function isStorablePosTransaction(value: unknown): value is PosTransactionBatchInput {
  if (!value || typeof value !== "object") return false;
  const tx = value as Record<string, unknown>;
  return (
    isText(tx.id_transaksi) &&
    isText(tx.short_id) &&
    isText(tx.kasir_user_id) &&
    isText(tx.kasir_username) &&
    (tx.payment_method === "cash" || tx.payment_method === "bank_transfer") &&
    [tx.subtotal_amount, tx.item_discount, tx.order_discount, tx.total_amount].every(isAmount) &&
    [tx.amount_received, tx.change_amount, tx.editedAt, tx.deletedAt].every(isOptionalNumber) &&
    typeof tx.client_timestamp === "number" &&
    Number.isFinite(tx.client_timestamp) &&
    Array.isArray(tx.lines) &&
    tx.lines.length > 0 &&
    tx.lines.every((line: Record<string, unknown> | null) =>
      Boolean(
        line &&
          isText(line.id_produk) &&
          isText(line.nama_produk) &&
          typeof line.qty === "number" &&
          Number.isFinite(line.qty) &&
          line.qty > 0 &&
          [line.unit_price, line.line_discount, line.line_total].every(isAmount),
      ),
    )
  );
}

export function findTransactionIssue(tx: PosTransactionBatchInput): string | null {
  // Each line may be off by less than one rupiah when a price does not divide evenly.
  const tolerance = tx.lines.length + 1;
  const lineSum = tx.lines.reduce((sum, line) => sum + line.line_total, 0);
  if (Math.abs(lineSum - tx.order_discount - tx.total_amount) > tolerance) {
    return "Total tidak sama dengan jumlah item dikurangi diskon.";
  }
  if (
    tx.payment_method === "cash" &&
    typeof tx.amount_received === "number" &&
    tx.amount_received + tolerance < tx.total_amount
  ) {
    return "Uang diterima kurang dari total.";
  }
  if (tx.counts_for_cash !== (tx.payment_method === "cash")) {
    return "Penanda kas tidak sesuai metode pembayaran.";
  }
  return null;
}
