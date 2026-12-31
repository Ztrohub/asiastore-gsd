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
import type { InventoryMutationUnit, ProductRecord } from "@/lib/offline/db";
import type { ProductSellUnitOption } from "@/features/pos/lib/product-units";
import { getQtyStockWarning } from "@/features/pos/lib/stock-warning";
import { formatCurrencyIdr } from "@/features/format/currency";

type Props = {
  open: boolean;
  defaultQty?: string;
  productName?: string;
  /** Isi untuk menampilkan peringatan stok. */
  stockProduct?: ProductRecord;
  unitOptions: ProductSellUnitOption[];
  defaultUnitMutasi: InventoryMutationUnit;
  integerOnly?: boolean;
  onClose: () => void;
  onConfirm: (payload: { qty: string; unit_mutasi: InventoryMutationUnit }) => void;
};

export function PosQtyDialog({
  open,
  defaultQty = "1",
  productName,
  stockProduct,
  unitOptions,
  defaultUnitMutasi,
  integerOnly = false,
  onClose,
  onConfirm,
}: Props) {
  const [qty, setQty] = useState(defaultQty);
  const [unitMutasi, setUnitMutasi] = useState<InventoryMutationUnit>(defaultUnitMutasi);
  const qtyInputRef = useRef<HTMLInputElement>(null);
  const { moveSelectedAction, registerActionRef, selectedAction, setSelectedAction } =
    useDialogActionNavigation({
      actions: ["cancel", "save"] as const,
      defaultAction: "save",
    });

  const stockWarning = getQtyStockWarning(stockProduct, unitMutasi, qty);
  const activeUnitIndex = Math.max(
    0,
    unitOptions.findIndex((item) => item.unit_mutasi === unitMutasi),
  );

  function moveUnit(delta: number) {
    if (unitOptions.length <= 1) return;
    const nextIndex = (activeUnitIndex + delta + unitOptions.length) % unitOptions.length;
    setUnitMutasi(unitOptions[nextIndex].unit_mutasi);
  }

  useEffect(() => {
    if (!open) return;
    qtyInputRef.current?.focus();
    qtyInputRef.current?.select();
  }, [open]);

  function submitSelectedAction() {
    if (selectedAction === "save") {
      onConfirm({ qty, unit_mutasi: unitMutasi });
      return;
    }
    onClose();
  }

  return (
    <Dialog onOpenChange={(next) => !next && onClose()} open={open}>
      <DialogContent
        className={posDialogClass}
        onKeyDown={(event) => {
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
          <DialogTitle>Qty Item</DialogTitle>
          <DialogDescription>{productName ?? "Produk"}</DialogDescription>
        </DialogHeader>

        {unitOptions.length > 1 ? (
          <div className="space-y-1">
            <p className="text-base 2xl:text-lg text-muted-foreground">Pilih unit</p>
            <div className="grid grid-cols-2 gap-2">
              {unitOptions.map((unit) => (
                <button
                  className={`rounded border px-2 py-2 text-left text-base 2xl:text-lg transition ${
                    unit.unit_mutasi === unitMutasi
                      ? "border-selected bg-primary/10 ring-2 ring-selected"
                      : "border-border hover:bg-muted"
                  }`}
                  key={unit.unit_mutasi}
                  onClick={() => setUnitMutasi(unit.unit_mutasi)}
                  type="button"
                >
                  <p className="font-medium">{unit.unit_label}</p>
                  <p className="text-sm 2xl:text-base text-muted-foreground">{formatCurrencyIdr(unit.unit_price)}</p>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <Input
          aria-label="Qty"
          autoFocus
          inputMode={integerOnly ? "numeric" : "decimal"}
          onChange={(event) => setQty(event.target.value)}
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") {
              event.preventDefault();
              event.stopPropagation();
              moveUnit(-1);
              return;
            }
            if (event.key === "ArrowRight") {
              event.preventDefault();
              event.stopPropagation();
              moveUnit(1);
              return;
            }
            if (event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              onConfirm({ qty, unit_mutasi: unitMutasi });
            }
          }}
          ref={qtyInputRef}
          value={qty}
        />
        {stockWarning ? (
          <p className="text-base 2xl:text-lg text-destructive" data-testid="qty-stock-warning" role="status">
            {stockWarning}
          </p>
        ) : null}
        <DialogFooter>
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
            onClick={() => onConfirm({ qty, unit_mutasi: unitMutasi })}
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
