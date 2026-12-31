"use client";

import { Badge } from "@/components/ui/badge";
import { AlternateNames } from "@/features/inventory/components/alternate-names";
import { useScrollActiveRow } from "@/features/pos/hooks/use-scroll-active-row";
import { getStockFlag } from "@/features/pos/lib/stock-warning";
import { cn } from "@/lib/utils";
import { formatQuantityForDisplay } from "@/lib/inventory/quantity";
import { getLargeUnitName, getSmallUnitName } from "@/lib/inventory/uom";
import type { ProductRecord } from "@/lib/offline/db";
import {
  getProductMatchIndices,
  highlightMatchedText,
  type ProductSearchResult,
} from "@/lib/search/product-fuzzy-search";

type Props = {
  results: ProductSearchResult[];
  activeIndex: number;
  focusMode: "products" | "cart";
  onSelect: (index: number) => void;
  onSubmit: (product: ProductRecord) => void;
};

export function PosProductTable({ results, activeIndex, focusMode, onSelect, onSubmit }: Props) {
  const listRef = useScrollActiveRow<HTMLDivElement>(activeIndex, focusMode === "products");

  if (results.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-muted/30 p-3 text-sm text-muted-foreground">
        Produk tidak ditemukan
      </div>
    );
  }

  return (
    <div
      className="max-h-[26rem] overflow-auto rounded-lg border border-border lg:min-h-0 lg:flex-1 lg:max-h-none"
      data-testid="product-table"
      ref={listRef}
    >
      {results.map((result, idx) => (
        <button
          className={cn(
            "flex w-full items-center justify-between border-b border-border px-3 py-2.5 text-left text-lg leading-6 xl:text-xl xl:leading-7 2xl:py-3 2xl:text-2xl 2xl:leading-8",
            focusMode === "products" && activeIndex === idx
              ? "bg-primary/10 ring-2 ring-selected ring-inset"
              : "hover:bg-muted/60",
          )}
          data-active={focusMode === "products" && activeIndex === idx ? "true" : "false"}
          data-testid={`product-row-${idx}`}
          key={result.product.id_produk}
          onClick={() => onSelect(idx)}
          onDoubleClick={() => onSubmit(result.product)}
          type="button"
        >
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="min-w-0 font-medium">
                {highlightMatchedText(
                  result.product.nama_produk,
                  getProductMatchIndices(result.matches, "nama_produk"),
                )}
              </span>
              <StockBadge product={result.product} />
            </span>
            <AlternateNames className="text-sm xl:text-base 2xl:text-lg" product={result.product} />
            <span className="block text-sm text-muted-foreground xl:text-base 2xl:text-lg">
              <StockLabel product={result.product} />
            </span>
          </span>
          <span className="shrink-0 pl-3 text-right font-medium">
            Rp{result.product.harga_jual.toLocaleString("id-ID")}
          </span>
        </button>
      ))}
    </div>
  );
}

function StockBadge({ product }: { product: ProductRecord }) {
  const flag = getStockFlag(product);
  if (!flag) return null;
  return (
    <Badge className="xl:h-6 xl:text-sm" variant="destructive">
      {flag === "minus" ? "Stok minus" : "Habis"}
    </Badge>
  );
}

function StockAmount({ value, unit }: { value: number; unit: string }) {
  return (
    <span className={value <= 0 ? "text-destructive" : undefined}>
      {formatQuantityForDisplay(value)} {unit}
    </span>
  );
}

function StockLabel({ product }: { product: ProductRecord }) {
  const largeUnitName = getLargeUnitName(product);

  return (
    <>
      Stok: <StockAmount unit={getSmallUnitName(product)} value={product.stok_saat_ini} />
      {largeUnitName ? (
        <>
          {" | "}
          <StockAmount unit={largeUnitName} value={product.stok_unit_besar_saat_ini ?? 0} />
        </>
      ) : null}
    </>
  );
}
