"use client";

import { RupiahInput } from "@/components/ui/rupiah-input";
import { formatCurrencyIdr } from "@/features/format/currency";

type Props = {
  itemCount: number;
  subtotal: number;
  itemDiscountTotal: number;
  orderDiscount: number;
  total: number;
  note: string;
  onNoteChange: (value: string) => void;
  onOrderDiscountChange: (value: number) => void;
  onCashCheckout: () => void;
  onTransferCheckout: () => void;
  onVoidTransaction: () => void;
};

export function PosTransactionSummaryPanel({
  itemCount,
  subtotal,
  itemDiscountTotal,
  orderDiscount,
  total,
  note,
  onNoteChange,
  onOrderDiscountChange,
  onCashCheckout,
  onTransferCheckout,
  onVoidTransaction,
}: Props) {
  const disabled = itemCount === 0;

  return (
    <div
      className="space-y-2 rounded-lg border border-border p-3 xl:flex xl:h-full xl:min-h-0 xl:flex-col xl:overflow-hidden"
      data-testid="transaction-summary-panel"
    >
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">Ringkasan</p>
        <p className="text-xs text-muted-foreground">{itemCount} item</p>
      </div>

      <label className="block space-y-1 text-sm">
        <span className="text-muted-foreground">Diskon total transaksi (IDR)</span>
        <RupiahInput
          className="h-9 bg-background"
          data-testid="order-discount-input"
          onFocus={(event) => event.currentTarget.select()}
          onValueChange={(value) => onOrderDiscountChange(value ?? 0)}
          value={orderDiscount}
        />
      </label>

      <div className="space-y-1 rounded-md border border-border/70 bg-muted/30 p-2 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">Subtotal Keranjang</span>
          <span>{formatCurrencyIdr(subtotal)}</span>
        </div>
        {itemDiscountTotal > 0 ? (
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Diskon Item</span>
            <span>- {formatCurrencyIdr(itemDiscountTotal)}</span>
          </div>
        ) : null}
        {orderDiscount > 0 ? (
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Diskon Transaksi</span>
            <span>- {formatCurrencyIdr(orderDiscount)}</span>
          </div>
        ) : null}
        <div className="flex items-center justify-between border-t border-border/80 pt-1 font-semibold">
          <span>Total</span>
          <span className="text-2xl" data-testid="cart-total">{formatCurrencyIdr(total)}</span>
        </div>
      </div>

      <label className="space-y-1 text-sm xl:flex xl:min-h-0 xl:flex-1 xl:flex-col">
        <span>Catatan transaksi (opsional)</span>
        <textarea
          className="h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring xl:min-h-[3.5rem] xl:flex-1 xl:resize-none"
          data-testid="transaction-note"
          onChange={(event) => onNoteChange(event.target.value)}
          value={note}
        />
      </label>

      <div className="space-y-2 xl:mt-auto">
        <div className="grid grid-cols-2 gap-2">
          <button
            className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="checkout-cash-button"
            disabled={disabled}
            onClick={onCashCheckout}
            type="button"
          >
            Tunai (F8)
          </button>
          <button
            className="rounded-md border border-primary px-3 py-2 text-sm font-medium text-primary transition hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="checkout-transfer-button"
            disabled={disabled}
            onClick={onTransferCheckout}
            type="button"
          >
            Transfer (F9)
          </button>
        </div>
        <button
          className="w-full rounded-md bg-destructive px-3 py-2 text-sm font-medium text-destructive-foreground transition hover:bg-destructive/90 disabled:cursor-not-allowed disabled:opacity-50"
          data-testid="void-button"
          disabled={disabled}
          onClick={onVoidTransaction}
          type="button"
        >
          Kosongkan (F10)
        </button>
      </div>
    </div>
  );
}
