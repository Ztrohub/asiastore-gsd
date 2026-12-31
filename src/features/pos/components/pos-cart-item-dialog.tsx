"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  getDialogActionButtonClass,
  isDialogActionNavigationTarget,
  useDialogActionNavigation,
} from "@/components/ui/dialog-actions";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { posDialogClass } from "@/features/pos/lib/dialog-size";
import { Input } from "@/components/ui/input";
import { formatCurrencyIdr } from "@/features/format/currency";
import type { PosCartLine } from "@/features/pos/hooks/use-pos-cart";
import { getQtyStockWarning } from "@/features/pos/lib/stock-warning";
import { resolveLinePricing } from "@/features/pos/lib/special-pricing";
import { normalizeQuantityInput } from "@/lib/inventory/quantity";
import type { ProductRecord } from "@/lib/offline/db";
import { normalizePackageQtyInput } from "@/features/pos/hooks/use-pos-checkout";

type Props = {
  open: boolean;
  line?: PosCartLine;
  /** Isi untuk menampilkan peringatan stok. */
  stockProduct?: ProductRecord;
  onClose: () => void;
  onDelete: () => void;
  onConfirm: (payload: { qty: number; finalSubtotal: number }) => void;
};

function getFinalSubtotal(line?: PosCartLine) {
  if (!line) return 0;
  const automaticSubtotal = line.pricing_snapshot?.automatic_subtotal ?? line.harga_jual * line.qty;
  return Math.max(0, Math.trunc(automaticSubtotal - line.line_discount));
}

function hasSubtotalOverride(line?: PosCartLine) {
  if (!line) return false;
  const automaticSubtotal = line.pricing_snapshot?.automatic_subtotal ?? line.harga_jual * line.qty;
  return getFinalSubtotal(line) !== Math.max(0, Math.trunc(automaticSubtotal));
}

function resolveAutomaticSubtotalPreview(line: PosCartLine | undefined, rawQty: string) {
  if (!line) return 0;

  const normalized = rawQty.trim().replace(",", ".");
  const parsed = Number(normalized || "0");
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }

  const qty =
    (line.product_kind ?? "NORMAL") === "PACKAGE"
      ? Math.trunc(parsed)
      : Math.trunc(parsed * 10) / 10;

  try {
    return resolveLinePricing({
      qty,
      unit_mutasi: line.unit_mutasi,
      baseUnitPrice: line.pricing_snapshot?.base_unit_price ?? line.harga_jual,
      rules: line.pricing_snapshot?.rules ?? [],
    }).automatic_subtotal;
  } catch {
    return Math.max(0, Math.trunc((line.pricing_snapshot?.base_unit_price ?? line.harga_jual) * qty));
  }
}

export function PosCartItemDialog({
  open,
  line,
  stockProduct,
  onClose,
  onDelete,
  onConfirm,
}: Props) {
  const [qtyInput, setQtyInput] = useState(line ? String(line.qty) : "1");
  const [finalSubtotalInput, setFinalSubtotalInput] = useState(String(getFinalSubtotal(line)));
  const [hasManualSubtotalOverride, setHasManualSubtotalOverride] = useState(hasSubtotalOverride(line));
  const qtyInputRef = useRef<HTMLInputElement>(null);
  const { moveSelectedAction, registerActionRef, selectedAction, setSelectedAction } =
    useDialogActionNavigation({
      actions: ["delete", "cancel", "save"] as const,
      defaultAction: "save",
    });

  const unitPrice = line?.harga_jual ?? 0;
  const automaticSubtotalPreview = resolveAutomaticSubtotalPreview(line, qtyInput);
  const stockWarning = getQtyStockWarning(stockProduct, line?.unit_mutasi ?? "SMALL", qtyInput);
  const integerOnly = (line?.product_kind ?? "NORMAL") === "PACKAGE";

  function submit() {
    const qty = integerOnly ? normalizePackageQtyInput(qtyInput) : normalizeQuantityInput(qtyInput);
    const finalSubtotal = Math.max(0, Math.trunc(Number(finalSubtotalInput || "0")));
    onConfirm({ qty, finalSubtotal });
  }

  function submitSelectedAction() {
    if (selectedAction === "delete") {
      onDelete();
      return;
    }
    if (selectedAction === "save") {
      submit();
      return;
    }
    onClose();
  }

  useEffect(() => {
    if (!open) return;
    qtyInputRef.current?.focus();
    qtyInputRef.current?.select();
  }, [open]);

  return (
    <Dialog onOpenChange={(next) => !next && onClose()} open={open}>
      <DialogContent
        className={posDialogClass}
        onKeyDown={(event) => {
          if (event.key === "Delete") {
            event.preventDefault();
            event.stopPropagation();
            onDelete();
            return;
          }
          if (
            (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
            isDialogActionNavigationTarget(event.target)
          ) {
            event.preventDefault();
            event.stopPropagation();
            moveSelectedAction(event.key === "ArrowRight" ? 1 : -1);
            return;
          }
          if (event.key === "Enter" && isDialogActionNavigationTarget(event.target)) {
            event.preventDefault();
            event.stopPropagation();
            submitSelectedAction();
          }
        }}
        showCloseButton={false}
      >
        <DialogHeader>
          <DialogTitle>Edit Item Keranjang</DialogTitle>
          <DialogDescription>{line?.nama_produk ?? "Item"}</DialogDescription>
        </DialogHeader>

        <div className="space-y-1 text-base 2xl:text-lg">
          <p>
            Harga satuan: <span className="font-medium">{formatCurrencyIdr(unitPrice)}</span>
          </p>
          <p>
            Subtotal sebelum diskon:{" "}
            <span className="font-medium">{formatCurrencyIdr(Math.max(0, automaticSubtotalPreview))}</span>
          </p>
        </div>

        <label className="space-y-1 text-base 2xl:text-lg">
          <span>Qty</span>
          <Input
            aria-label="Qty Item Keranjang"
            autoFocus
            inputMode={integerOnly ? "numeric" : "decimal"}
            onChange={(event) => {
              const nextQtyInput = event.target.value;
              setQtyInput(nextQtyInput);
              if (hasManualSubtotalOverride) return;
              setFinalSubtotalInput(String(Math.max(0, Math.trunc(resolveAutomaticSubtotalPreview(line, nextQtyInput)))));
            }}
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.stopPropagation();
                submit();
              }
            }}
            ref={qtyInputRef}
            value={qtyInput}
          />
        </label>
        {stockWarning ? (
          <p className="text-base 2xl:text-lg text-destructive" data-testid="qty-stock-warning" role="status">
            {stockWarning}
          </p>
        ) : null}

        <label className="space-y-1 text-base 2xl:text-lg">
          <span>Subtotal akhir item (setelah diskon)</span>
          <Input
            aria-label="Subtotal Akhir Item"
            inputMode="numeric"
            onChange={(event) => {
              const nextValue = event.target.value;
              setFinalSubtotalInput(nextValue);
              const normalizedSubtotal = Math.max(0, Math.trunc(Number(nextValue || "0")));
              setHasManualSubtotalOverride(
                normalizedSubtotal !== Math.max(0, Math.trunc(automaticSubtotalPreview)),
              );
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.stopPropagation();
                submit();
              }
            }}
            value={finalSubtotalInput}
          />
        </label>

        <DialogFooter>
          <Button
            className={getDialogActionButtonClass({
              selected: selectedAction === "delete",
              variant: "solid",
            })}
            onClick={onDelete}
            onFocus={() => setSelectedAction("delete")}
            ref={registerActionRef("delete")}
            type="button"
            variant="destructive"
          >
            Hapus
          </Button>
          <Button
            className={getDialogActionButtonClass({
              selected: selectedAction === "cancel",
              variant: "outline",
            })}
            onClick={onClose}
            onFocus={() => setSelectedAction("cancel")}
            ref={registerActionRef("cancel")}
            type="button"
            variant="outline"
          >
            Batal
          </Button>
          <Button
            className={getDialogActionButtonClass({
              selected: selectedAction === "save",
              variant: "solid",
            })}
            onClick={submit}
            onFocus={() => setSelectedAction("save")}
            ref={registerActionRef("save")}
            type="button"
          >
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
