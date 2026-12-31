"use client";

import { cn } from "@/lib/utils";
import type { PosCartLine } from "@/features/pos/hooks/use-pos-cart";
import { useScrollActiveRow } from "@/features/pos/hooks/use-scroll-active-row";
import { formatCurrencyIdr } from "@/features/format/currency";
import { formatQuantityForDisplay } from "@/lib/inventory/quantity";

type Props = {
  lines: PosCartLine[];
  activeIndex: number;
  onSelect: (idx: number) => void;
  focusMode: "products" | "cart";
};

export function PosCartPanel({
  lines,
  activeIndex,
  onSelect,
  focusMode,
}: Props) {
  const listRef = useScrollActiveRow<HTMLDivElement>(activeIndex, focusMode === "cart");

  return (
    <div
      className={cn(
        "space-y-3 rounded-lg border p-3 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:overflow-hidden",
        focusMode === "cart" ? "border-selected ring-2 ring-selected/80" : "border-border",
      )}
      data-testid="cart-panel"
    >
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">Keranjang</p>
        <p className="text-xs text-muted-foreground">{lines.length} item</p>
      </div>

      {lines.length === 0 ? (
        <p className="rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">
          Belum ada item.
        </p>
      ) : (
        <div
          className="max-h-80 space-y-1 overflow-auto rounded-md border border-border/80 bg-background/40 p-1 lg:min-h-0 lg:flex-1 lg:max-h-none"
          data-testid="cart-list"
          ref={listRef}
        >
          {lines.map((line, idx) => (
            <button
              className={cn(
                "grid w-full grid-cols-[minmax(0,1fr)_auto] gap-2 rounded px-2 py-2 text-left text-base 2xl:text-xl",
                focusMode === "cart" && activeIndex === idx
                  ? "bg-primary/10 ring-2 ring-selected ring-inset"
                  : "hover:bg-muted",
              )}
              data-active={focusMode === "cart" && activeIndex === idx ? "true" : "false"}
              data-testid={`cart-row-${idx}`}
              key={line.id_produk}
              onClick={() => onSelect(idx)}
              type="button"
            >
              {(() => {
                const breakdown = line.pricing_snapshot?.breakdown ?? [];
                const automaticSubtotal =
                  line.pricing_snapshot?.automatic_subtotal ?? line.qty * line.harga_jual;

                return (
                  <>
              <div className="min-w-0 space-y-1">
                <p
                  className="break-words whitespace-normal font-medium leading-6 2xl:leading-7"
                  data-testid={`cart-row-name-${idx}`}
                >
                  {line.nama_produk}
                </p>
                {breakdown.length > 0 ? (
                  <div className="space-y-0.5 text-sm text-muted-foreground 2xl:text-base">
                    {breakdown.map((row, breakdownIndex) => (
                      <p key={`${line.id_produk}-breakdown-${breakdownIndex}`}>
                        {formatQuantityForDisplay(row.qty)} x {formatCurrencyIdr(row.unit_price)}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground 2xl:text-base">
                    {formatQuantityForDisplay(line.qty)} x {formatCurrencyIdr(line.harga_jual)}
                  </p>
                )}
              </div>
              <div className="space-y-1 text-right">
                <p className="font-medium leading-6 2xl:leading-7">{formatCurrencyIdr(automaticSubtotal)}</p>
                {line.line_discount > 0 ? (
                  <p className="text-sm text-muted-foreground 2xl:text-base">
                    - {formatCurrencyIdr(line.line_discount)}
                  </p>
                ) : null}
              </div>
                  </>
                );
              })()}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
