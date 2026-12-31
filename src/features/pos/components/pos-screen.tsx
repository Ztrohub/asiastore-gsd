"use client";

import Link from "next/link";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { PosCartItemDialog } from "@/features/pos/components/pos-cart-item-dialog";
import { PosCartPanel } from "@/features/pos/components/pos-cart-panel";
import { PosPaymentDialog } from "@/features/pos/components/pos-payment-dialog";
import { PosProductTable } from "@/features/pos/components/pos-product-table";
import { PosQtyDialog } from "@/features/pos/components/pos-qty-dialog";
import { PosReceiptPrompt } from "@/features/pos/components/pos-receipt-prompt";
import { PosRemoveDialog } from "@/features/pos/components/pos-remove-dialog";
import { PosTransactionSummaryPanel } from "@/features/pos/components/pos-transaction-summary-panel";
import { useProductCatalog } from "@/features/inventory/hooks/use-product-catalog";
import { usePosCart } from "@/features/pos/hooks/use-pos-cart";
import {
  usePosCheckout,
  type PosPaymentMethod,
  computeCheckoutTotals,
  normalizePackageQtyInput,
} from "@/features/pos/hooks/use-pos-checkout";
import { usePrinterBridgeSettings } from "@/features/pos/hooks/use-printer-bridge-settings";
import { useReceiptPrinting } from "@/features/pos/hooks/use-receipt-printing";
import { getSellUnitOptions } from "@/features/pos/lib/product-units";
import { normalizeQuantityInput } from "@/lib/inventory/quantity";
import type { InventoryMutationUnit, ProductRecord } from "@/lib/offline/db";
import { createProductSearch } from "@/lib/search/product-fuzzy-search";

type FocusMode = "products" | "cart";

type PosKeyboardEvent = {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  target: EventTarget | null;
  preventDefault: () => void;
};

function isEditableElement(target: HTMLElement | null) {
  if (!target) return false;
  const tag = target.tagName.toLowerCase();
  if (target.isContentEditable) return true;
  return tag === "input" || tag === "textarea" || tag === "select";
}

function getEffectiveUnitOptions(product: ProductRecord) {
  const options = getSellUnitOptions(product);
  if (options.length > 0) return options;
  return [
    {
      unit_mutasi: "SMALL" as InventoryMutationUnit,
      unit_label: product.unit_small_name?.trim() || "pcs",
      unit_price: product.harga_jual,
    },
  ];
}

export function PosScreen() {
  const { products, loading, refreshLocal } = useProductCatalog();
  const {
    lines,
    cartIndex,
    setCartIndex,
    note,
    setNote,
    upsertLine,
    updateLineBySubtotal,
    removeAt,
    clearCart,
  } = usePosCart();
  const { settings: printerSettings } = usePrinterBridgeSettings();

  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [productIndex, setProductIndex] = useState(0);
  const [focusMode, setFocusMode] = useState<FocusMode>("products");
  const [qtyOpen, setQtyOpen] = useState(false);
  const [qtyProductId, setQtyProductId] = useState<string | null>(null);
  const [qtyDialogKey, setQtyDialogKey] = useState(0);
  const [qtyDefaultUnit, setQtyDefaultUnit] = useState<InventoryMutationUnit>("SMALL");
  const [cartItemOpen, setCartItemOpen] = useState(false);
  const [cartItemDialogKey, setCartItemDialogKey] = useState(0);
  const [editingCartIndex, setEditingCartIndex] = useState<number | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteDialogKey, setDeleteDialogKey] = useState(0);
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidDialogKey, setVoidDialogKey] = useState(0);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentDialogKey, setPaymentDialogKey] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>("cash");
  const [orderDiscountInput, setOrderDiscountInput] = useState(0);

  const searchRef = useRef<HTMLInputElement>(null);
  const { submitCheckout, error: checkoutError } = usePosCheckout({ onCommitted: refreshLocal });
  const {
    pendingTransaction,
    receiptPromptVariant,
    promptReceipt,
    closePrompt,
    printOnceAndClose,
    printError,
    printing,
    printStatusMessage,
    printStatusType,
    clearPrintStatus,
  } = useReceiptPrinting();

  const searchProducts = useMemo(() => createProductSearch(products), [products]);
  const filteredProductResults = useMemo(
    () => searchProducts(deferredQuery),
    [deferredQuery, searchProducts],
  );
  const filteredProducts = useMemo(
    () => filteredProductResults.map((result) => result.product),
    [filteredProductResults],
  );

  const checkoutLines = useMemo(
    () =>
      lines.map((line) => ({
        id_produk: line.id_produk,
        nama_produk: line.nama_produk,
        unit_price: line.harga_jual,
        qty: line.qty,
        product_kind: line.product_kind,
        package_items: line.package_items,
        unit_mutasi: line.unit_mutasi,
        unit_label: line.unit_label,
        line_discount: line.line_discount,
        pricing_snapshot: line.pricing_snapshot,
      })),
    [lines],
  );
  const totals = useMemo(
    () => computeCheckoutTotals(checkoutLines, Math.max(0, Math.trunc(orderDiscountInput))),
    [checkoutLines, orderDiscountInput],
  );
  const safeProductIndex = Math.min(productIndex, Math.max(filteredProducts.length - 1, 0));
  const safeCartIndex = Math.min(cartIndex, Math.max(lines.length - 1, 0));
  const activeProduct = filteredProducts[safeProductIndex];
  // The product the qty dialog was opened for. The list behind it can still change.
  const qtyProduct = products.find((product) => product.id_produk === qtyProductId);
  const qtyProductIsPackage = (qtyProduct?.product_kind ?? "NORMAL") === "PACKAGE";
  const activeCartLine = lines[safeCartIndex];
  const editingCartLine = editingCartIndex === null ? undefined : lines[editingCartIndex];
  const hasBlockingDialog =
    qtyOpen || cartItemOpen || deleteOpen || voidOpen || paymentOpen || Boolean(pendingTransaction);

  const resetTransactionDraft = useCallback(() => {
    clearCart();
    setOrderDiscountInput(0);
    setQuery("");
    setProductIndex(0);
    setFocusMode("products");
    searchRef.current?.focus();
  }, [clearCart]);

  const openQtyForProduct = useCallback(
    (product: ProductRecord, index: number) => {
      const options = getEffectiveUnitOptions(product);
      setProductIndex(index);
      setQtyProductId(product.id_produk);
      setQtyDefaultUnit(options[0].unit_mutasi);
      setQtyDialogKey((prev) => prev + 1);
      setQtyOpen(true);
    },
    [],
  );

  const openCartItemDialog = useCallback(
    (index: number) => {
      if (!lines[index]) return;
      setEditingCartIndex(index);
      setCartItemDialogKey((prev) => prev + 1);
      setCartItemOpen(true);
    },
    [lines],
  );

  const openPayment = useCallback(
    (method: PosPaymentMethod) => {
      if (lines.length === 0) return;
      clearPrintStatus();
      setPaymentMethod(method);
      setPaymentDialogKey((prev) => prev + 1);
      setPaymentOpen(true);
    },
    [clearPrintStatus, lines.length],
  );

  const requestVoidTransaction = useCallback(() => {
    if (lines.length === 0) return;
    clearPrintStatus();
    setVoidDialogKey((prev) => prev + 1);
    setVoidOpen(true);
  }, [clearPrintStatus, lines.length]);

  const handlePosKeydown = useCallback(
    (event: PosKeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const isSearchTarget = target === searchRef.current;
      const isEditable = isEditableElement(target);

      if (!hasBlockingDialog && event.key === "F8" && lines.length > 0) {
        event.preventDefault();
        openPayment("cash");
        return;
      }
      if (!hasBlockingDialog && event.key === "F9" && lines.length > 0) {
        event.preventDefault();
        openPayment("bank_transfer");
        return;
      }
      if (!hasBlockingDialog && event.key === "F10" && lines.length > 0) {
        event.preventDefault();
        requestVoidTransaction();
        return;
      }

      if (hasBlockingDialog) return;

      if (isEditable && !isSearchTarget) return;

      const isPrintable =
        event.key.length === 1 && !event.altKey && !event.ctrlKey && !event.metaKey;

      if (isPrintable && !isSearchTarget) {
        event.preventDefault();
        setFocusMode("products");
        setQuery((prev) => `${prev}${event.key}`);
        setProductIndex(0);
        searchRef.current?.focus();
        return;
      }

      if (event.key === "Backspace" && !isSearchTarget) {
        event.preventDefault();
        setFocusMode("products");
        setQuery((prev) => prev.slice(0, -1));
        setProductIndex(0);
        searchRef.current?.focus();
        return;
      }

      if (event.key === "ArrowDown" && focusMode === "products") {
        event.preventDefault();
        setProductIndex((prev) => Math.min(prev + 1, Math.max(filteredProducts.length - 1, 0)));
        return;
      }
      if (event.key === "ArrowUp" && focusMode === "products") {
        event.preventDefault();
        setProductIndex((prev) => Math.max(prev - 1, 0));
        return;
      }
      if (event.key === "ArrowDown" && focusMode === "cart") {
        event.preventDefault();
        setCartIndex((prev) => Math.min(prev + 1, Math.max(lines.length - 1, 0)));
        return;
      }
      if (event.key === "ArrowUp" && focusMode === "cart") {
        event.preventDefault();
        setCartIndex((prev) => Math.max(prev - 1, 0));
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        setFocusMode("cart");
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        setFocusMode("products");
        searchRef.current?.focus();
        return;
      }
      if (event.key === "Enter" && focusMode === "products") {
        event.preventDefault();
        // Right after fast typing (or a barcode scan) the list still shows the previous
        // search. Look up what is typed now, or Enter would sell the wrong product.
        const product =
          deferredQuery === query ? activeProduct : searchProducts(query)[safeProductIndex]?.product;
        if (!product) return;
        openQtyForProduct(product, safeProductIndex);
        return;
      }
      if (event.key === "Enter" && focusMode === "cart") {
        event.preventDefault();
        if (!activeCartLine) return;
        openCartItemDialog(safeCartIndex);
        return;
      }
      if (event.key === "Delete" && focusMode === "cart" && activeCartLine) {
        event.preventDefault();
        setDeleteDialogKey((prev) => prev + 1);
        setDeleteOpen(true);
      }
    },
    [
      activeCartLine,
      activeProduct,
      deferredQuery,
      query,
      searchProducts,
      filteredProducts.length,
      focusMode,
      hasBlockingDialog,
      lines.length,
      openCartItemDialog,
      openPayment,
      openQtyForProduct,
      requestVoidTransaction,
      safeProductIndex,
      safeCartIndex,
      setCartIndex,
    ],
  );

  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!pendingTransaction) {
      searchRef.current?.focus();
    }
  }, [pendingTransaction]);

  useEffect(() => {
    const listener = (event: KeyboardEvent) => handlePosKeydown(event);
    window.addEventListener("keydown", listener);
    return () => {
      window.removeEventListener("keydown", listener);
    };
  }, [handlePosKeydown]);

  return (
    <section className="space-y-3 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
      {printStatusMessage ? (
        <div
          className={`rounded-md border px-3 py-2 text-sm ${
            printStatusType === "success"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-destructive/40 bg-destructive/10 text-destructive"
          }`}
        >
          {printStatusMessage}
        </div>
      ) : null}

      <div className="rounded-lg border border-border bg-card p-3 lg:flex-none">
        <Input
          aria-label="Cari produk"
          autoFocus
          onChange={(event) => {
            setQuery(event.target.value);
            setProductIndex(0);
            setFocusMode("products");
          }}
          onFocus={() => setFocusMode("products")}
          placeholder="Cari produk..."
          ref={searchRef}
          value={query}
        />
        <Link className="mt-2 inline-block text-xs text-primary underline underline-offset-2" href="/app/settings/printer">
          Pengaturan printer
        </Link>
      </div>

      <div
        className="grid gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)_auto] xl:grid-cols-[minmax(0,2.35fr)_minmax(0,1.55fr)_minmax(300px,360px)] xl:grid-rows-[minmax(0,1fr)] 2xl:grid-cols-[minmax(0,2.7fr)_minmax(0,1.8fr)_minmax(320px,380px)] [@media(min-width:1280px)_and_(max-height:560px)]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] [@media(min-width:1280px)_and_(max-height:560px)]:grid-rows-[minmax(0,1fr)_auto]"
        data-testid="pos-workspace"
      >
        <div className="space-y-2 lg:col-start-1 lg:row-span-2 lg:flex lg:min-h-0 lg:flex-col xl:row-span-1 [@media(min-width:1280px)_and_(max-height:560px)]:row-span-2">
          {loading ? <p className="text-sm text-muted-foreground">Memuat produk...</p> : null}
          <PosProductTable
            activeIndex={safeProductIndex}
            focusMode={focusMode}
            onSelect={(idx) => {
              setProductIndex(idx);
              setFocusMode("products");
            }}
            onSubmit={(product) => {
              const idx = filteredProducts.findIndex((row) => row.id_produk === product.id_produk);
              if (idx >= 0) openQtyForProduct(filteredProducts[idx], idx);
            }}
            results={filteredProductResults}
          />
        </div>
        <div className="space-y-2 lg:col-start-2 lg:row-start-1 lg:flex lg:min-h-0 lg:flex-col">
          <PosCartPanel
            activeIndex={safeCartIndex}
            focusMode={focusMode}
            lines={lines}
            onSelect={(idx) => {
              setCartIndex(idx);
              setFocusMode("cart");
              openCartItemDialog(idx);
            }}
          />
        </div>
        <div className="lg:col-start-2 lg:row-start-2 lg:mt-3 xl:col-start-3 xl:row-start-1 xl:mt-0 [@media(min-width:1280px)_and_(max-height:560px)]:col-start-2 [@media(min-width:1280px)_and_(max-height:560px)]:row-start-2 [@media(min-width:1280px)_and_(max-height:560px)]:mt-3">
          <PosTransactionSummaryPanel
            itemCount={lines.length}
            itemDiscountTotal={totals.itemDiscount}
            note={note}
            onCashCheckout={() => openPayment("cash")}
            onNoteChange={setNote}
            onOrderDiscountChange={(value) => setOrderDiscountInput(Math.max(0, Math.trunc(value)))}
            onTransferCheckout={() => openPayment("bank_transfer")}
            onVoidTransaction={requestVoidTransaction}
            orderDiscount={totals.orderDiscount}
            subtotal={totals.subtotal}
            total={totals.total}
          />
        </div>
      </div>

      {/* Closed dialogs are removed at once. While one is still fading out it keeps the
          keyboard focus, and the first letters of the next search would be lost. */}
      {qtyOpen ? (
        <PosQtyDialog
          key={`qty-${qtyDialogKey}`}
          defaultQty="1"
          defaultUnitMutasi={qtyDefaultUnit}
          integerOnly={qtyProductIsPackage}
          onClose={() => setQtyOpen(false)}
          onConfirm={(payload) => {
            try {
              if (!qtyProduct) return;
              const qty = qtyProductIsPackage
                ? normalizePackageQtyInput(payload.qty)
                : normalizeQuantityInput(payload.qty);
              const options = getEffectiveUnitOptions(qtyProduct);
              const selected = options.find((item) => item.unit_mutasi === payload.unit_mutasi) ?? options[0];
              upsertLine(qtyProduct, qty, selected);
              setQtyOpen(false);
              setFocusMode("products");
              searchRef.current?.focus();
            } catch {
              // keep dialog open for correction
            }
          }}
          open={qtyOpen}
          productName={qtyProduct?.nama_produk}
          stockProduct={qtyProduct}
          unitOptions={qtyProduct ? getEffectiveUnitOptions(qtyProduct) : []}
        />
      ) : null}

      {cartItemOpen ? (
        <PosCartItemDialog
          key={`cart-item-${cartItemDialogKey}`}
          line={editingCartLine}
          stockProduct={products.find((product) => product.id_produk === editingCartLine?.id_produk)}
          onClose={() => setCartItemOpen(false)}
          onDelete={() => {
            setCartItemOpen(false);
            setDeleteDialogKey((prev) => prev + 1);
            setDeleteOpen(true);
          }}
          onConfirm={({ qty, finalSubtotal }) => {
            if (editingCartIndex === null) return;
            updateLineBySubtotal(editingCartIndex, qty, finalSubtotal);
            setCartItemOpen(false);
            searchRef.current?.focus();
          }}
          open={cartItemOpen}
        />
      ) : null}

      {deleteOpen ? (
        <PosRemoveDialog
          key={`delete-${deleteDialogKey}`}
          itemName={activeCartLine?.nama_produk}
          onClose={() => setDeleteOpen(false)}
          onConfirm={() => {
            removeAt(safeCartIndex);
            setDeleteOpen(false);
            searchRef.current?.focus();
          }}
          open={deleteOpen}
        />
      ) : null}

      {voidOpen ? (
        <PosRemoveDialog
          confirmLabel="Kosongkan"
          description="Semua item, diskon, dan catatan transaksi akan dihapus."
          key={`void-${voidDialogKey}`}
          onClose={() => setVoidOpen(false)}
          onConfirm={() => {
            setVoidOpen(false);
            resetTransactionDraft();
          }}
          open={voidOpen}
          title="Kosongkan transaksi?"
        />
      ) : null}

      {paymentOpen ? (
        <PosPaymentDialog
          key={`payment-${paymentDialogKey}`}
          lines={checkoutLines}
          onClose={() => setPaymentOpen(false)}
          onSubmit={async ({ amountReceived }) => {
            const saved = await submitCheckout({
              lines: checkoutLines,
              payment_method: paymentMethod,
              amount_received: amountReceived,
              order_discount: totals.orderDiscount,
              note,
            });
            setPaymentOpen(false);
            resetTransactionDraft();
            promptReceipt(saved);
          }}
          open={paymentOpen}
          orderDiscount={totals.orderDiscount}
          paymentMethod={paymentMethod}
        />
      ) : null}

      {pendingTransaction ? (
        <PosReceiptPrompt
          key={pendingTransaction?.id_transaksi ?? "receipt-prompt"}
          onPrint={async () => {
            await printOnceAndClose(printerSettings);
          }}
          onSkip={() => {
            closePrompt();
          }}
          open={Boolean(pendingTransaction)}
          printError={printError ?? checkoutError}
          printing={printing}
          transaction={pendingTransaction}
          variant={receiptPromptVariant}
        />
      ) : null}
    </section>
  );
}
