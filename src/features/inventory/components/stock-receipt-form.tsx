"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RupiahInput } from "@/components/ui/rupiah-input";
import { getJakartaDate } from "@/features/format/datetime";
import { AlternateNames } from "@/features/inventory/components/alternate-names";
import { ProductFormDialog } from "@/features/inventory/components/product-form-dialog";
import { SearchPicker, type PickerOption } from "@/features/inventory/components/search-picker";
import { SupplierDialog } from "@/features/inventory/components/supplier-dialog";
import type { useProductCatalog } from "@/features/inventory/hooks/use-product-catalog";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useLocalRole } from "@/hooks/use-local-role";
import { formatQuantityForDisplay, normalizeQuantityInput, roundStock } from "@/lib/inventory/quantity";
import { getNegativeStockCorrection } from "@/lib/inventory/stock-receipt";
import { allowsLargeUnit, allowsSmallUnit, getLargeUnitName, getSmallUnitName } from "@/lib/inventory/uom";
import {
  offlineDb,
  type InventoryMutationUnit,
  type ProductRecord,
  type StockReceiptRecord,
  type SupplierRecord,
} from "@/lib/offline/db";
import { saveStockReceipt } from "@/lib/offline/stock-receipts";
import { createProductSearch, getProductMatchIndices, highlightMatchedText } from "@/lib/search/product-fuzzy-search";

const MAX_RESULTS = 50;

type Line = {
  key: string;
  item_id?: string;
  id_produk: string;
  nama_produk: string;
  unit: InventoryMutationUnit;
  unit_label: string;
  qty: string;
  // undefined: not touched and not known on this device.
  harga_beli?: number | null;
  // undefined: keep the current selling price.
  harga_jual?: number | null;
};

type Draft = {
  supplierId: string | null;
  // null: today, also when the page stays open past midnight.
  date: string | null;
  note: string;
  lines: Line[];
};

const EMPTY_DRAFT: Draft = { supplierId: null, date: null, note: "", lines: [] };

// Survives moving to another menu, so a half-entered delivery is not lost when a
// customer comes in. Cleared after saving.
let unsavedDraft: Draft = EMPTY_DRAFT;

type Props = {
  products: ProductRecord[];
  // Set to edit an existing receipt instead of adding one.
  receipt?: StockReceiptRecord;
  saveProduct: ReturnType<typeof useProductCatalog>["saveProduct"];
  onSaved?: () => Promise<void> | void;
};

const loadSuppliers = () => offlineDb.suppliers.orderBy("name").toArray();

function toDraft(receipt: StockReceiptRecord): Draft {
  return {
    supplierId: receipt.supplier_id,
    date: receipt.received_date,
    note: receipt.note ?? "",
    lines: receipt.items.map((item) => ({
      key: item.id,
      item_id: item.id,
      id_produk: item.id_produk,
      nama_produk: item.nama_produk,
      unit: item.unit,
      unit_label: item.unit_label,
      qty: String(item.qty).replace(".", ","),
      harga_beli: item.harga_beli,
    })),
  };
}

function getUnitOptions(product: ProductRecord) {
  const options: Array<{ unit: InventoryMutationUnit; label: string }> = [];
  if (allowsSmallUnit(product, "purchase")) {
    options.push({ unit: "SMALL", label: getSmallUnitName(product) });
  }
  if (allowsLargeUnit(product, "purchase")) {
    options.push({ unit: "LARGE", label: getLargeUnitName(product) });
  }
  return options;
}

function getCost(product: ProductRecord, unit: InventoryMutationUnit) {
  return unit === "SMALL" ? product.harga_beli : product.harga_beli_unit_besar;
}

function getSellingPrice(product: ProductRecord, unit: InventoryMutationUnit) {
  if (unit === "SMALL") return product.harga_jual;
  return allowsLargeUnit(product, "sale") ? (product.harga_jual_unit_besar ?? null) : null;
}

function parseQty(text: string) {
  try {
    return normalizeQuantityInput(text);
  } catch {
    return 0;
  }
}

export function StockReceiptForm({ products, receipt, saveProduct, onSaved }: Props) {
  const isOwner = useLocalRole() === "OWNER";
  const suppliers = useLiveQuery(loadSuppliers);
  const [draft, setDraft] = useState<Draft>(() => (receipt ? toDraft(receipt) : unsavedDraft));
  const [supplierQuery, setSupplierQuery] = useState<string | null>(null);
  const [supplierDialog, setSupplierDialog] = useState<{ supplier?: SupplierRecord; name?: string } | null>(null);
  const [productQuery, setProductQuery] = useState("");
  const [newProductName, setNewProductName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const productInputRef = useRef<HTMLInputElement>(null);
  const linesRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!receipt) unsavedDraft = draft;
  }, [draft, receipt]);

  // After adding an item, continue in its qty box.
  useEffect(() => {
    if (!focusKey) return;
    const input = linesRef.current?.querySelector<HTMLInputElement>(`[data-line="${focusKey}"] input`);
    input?.focus();
    input?.select();
  }, [focusKey]);

  const productsById = useMemo(
    () => new Map(products.map((product) => [product.id_produk, product])),
    [products],
  );
  const searchProducts = useMemo(() => createProductSearch(products), [products]);
  // Not deferred: Enter must pick from the results of what is typed now.
  const results = useMemo(
    () => searchProducts(productQuery).slice(0, MAX_RESULTS),
    [productQuery, searchProducts],
  );

  const supplier = suppliers?.find((row) => row.id === draft.supplierId);
  const supplierText = supplierQuery ?? supplier?.name ?? "";
  const supplierFilter = (supplierQuery ?? "").trim().toLowerCase();
  const total = draft.lines.reduce(
    (sum, line) => sum + Math.round(parseQty(line.qty) * (line.harga_beli ?? 0)),
    0,
  );

  function patch(changes: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...changes }));
  }

  function patchLine(key: string, changes: Partial<Line>) {
    setDraft((current) => ({
      ...current,
      lines: current.lines.map((line) => (line.key === key ? { ...line, ...changes } : line)),
    }));
  }

  function pickSupplier(id: string) {
    patch({ supplierId: id });
    setSupplierQuery(null);
    productInputRef.current?.focus();
  }

  function addProduct(product: ProductRecord) {
    setProductQuery("");
    // Take the first unit that is not in the list yet.
    const options = getUnitOptions(product);
    const free = options.find(
      ({ unit }) => !draft.lines.some((line) => line.id_produk === product.id_produk && line.unit === unit),
    );
    if (!free) {
      const existing = draft.lines.find((line) => line.id_produk === product.id_produk);
      toast.info(`${product.nama_produk} sudah ada di daftar.`);
      setFocusKey(null);
      if (existing) window.setTimeout(() => setFocusKey(existing.key), 0);
      return;
    }
    const line: Line = {
      key: crypto.randomUUID(),
      id_produk: product.id_produk,
      nama_produk: product.nama_produk,
      unit: free.unit,
      unit_label: free.label,
      qty: "",
      harga_beli: getCost(product, free.unit),
    };
    setDraft((current) => ({ ...current, lines: [...current.lines, line] }));
    setFocusKey(line.key);
  }

  // Enter walks through the boxes of a line, then goes back to the product search.
  function handleLineKeyDown(event: React.KeyboardEvent<HTMLLIElement>) {
    if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    const inputs = [...event.currentTarget.querySelectorAll("input")];
    const next = inputs[inputs.indexOf(event.target) + 1] ?? productInputRef.current;
    next?.focus();
    next?.select();
  }

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    try {
      await saveStockReceipt({
        id: receipt?.id,
        supplier_id: draft.supplierId ?? "",
        received_date: draft.date ?? getJakartaDate(),
        note: draft.note,
        lines: draft.lines.map((line) => {
          const qty = parseQty(line.qty);
          if (qty <= 0) throw new Error(`Isi qty ${line.nama_produk}.`);
          const product = productsById.get(line.id_produk);
          const currentPrice = product ? getSellingPrice(product, line.unit) : null;
          if (line.harga_jual === null) throw new Error(`Isi harga jual ${line.nama_produk}.`);
          return {
            item_id: line.item_id,
            id_produk: line.id_produk,
            unit: line.unit,
            qty,
            harga_beli: line.harga_beli,
            harga_jual: line.harga_jual === currentPrice ? undefined : line.harga_jual,
          };
        }),
      });
      toast.success(receipt ? "Perubahan barang masuk disimpan." : "Barang masuk disimpan.");
      if (!receipt) setDraft(EMPTY_DRAFT);
      await onSaved?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Barang masuk gagal disimpan.");
    } finally {
      setSaving(false);
    }
  }

  const supplierOptions: PickerOption[] = [
    ...(suppliers ?? [])
      .filter((row) => `${row.name} ${row.phone ?? ""}`.toLowerCase().includes(supplierFilter))
      .map((row) => ({
        key: row.id,
        label: (
          <span className="flex justify-between gap-3">
            <span>{row.name}</span>
            <span className="text-muted-foreground">{row.phone}</span>
          </span>
        ),
        onPick: () => pickSupplier(row.id),
      })),
    {
      key: "new",
      label: supplierFilter ? `+ Daftarkan supplier "${supplierQuery?.trim()}"` : "+ Supplier baru",
      onPick: () => setSupplierDialog({ name: supplierQuery?.trim() }),
    },
  ];

  const productOptions: PickerOption[] = results.map(({ product, matches }) => ({
    key: product.id_produk,
    label: (
      <span className="flex items-start justify-between gap-3">
        <span>
          {highlightMatchedText(product.nama_produk, getProductMatchIndices(matches, "nama_produk"))}
          <AlternateNames product={product} />
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          Stok {formatQuantityForDisplay(product.stok_saat_ini)} {getSmallUnitName(product)}
        </span>
      </span>
    ),
    onPick: () => addProduct(product),
  }));
  if (isOwner) {
    productOptions.push({
      key: "new",
      label: productQuery.trim() ? `+ Daftarkan barang "${productQuery.trim()}"` : "+ Barang baru",
      onPick: () => setNewProductName(productQuery.trim()),
    });
  }

  function renderLine(line: Line) {
    const product = productsById.get(line.id_produk);
    const units = product ? getUnitOptions(product) : [];
    if (!units.some((option) => option.unit === line.unit)) {
      units.push({ unit: line.unit, label: line.unit_label });
    }
    const original = receipt?.items.find((item) => item.id === line.item_id && item.unit === line.unit);
    const stock = product
      ? line.unit === "SMALL"
        ? product.stok_saat_ini
        : (product.stok_unit_besar_saat_ini ?? 0)
      : null;
    const base = stock === null ? null : roundStock(stock - (original ? original.qty + original.correction : 0));
    const correction = original?.correction ?? getNegativeStockCorrection(base ?? 0);
    const sellingPrice = product ? getSellingPrice(product, line.unit) : null;

    return (
      <li
        className="space-y-2 rounded-md border border-border p-3"
        data-line={line.key}
        key={line.key}
        onKeyDown={handleLineKeyDown}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-medium">{line.nama_produk}</p>
            {base !== null ? (
              <p className="text-xs text-muted-foreground">
                Stok {formatQuantityForDisplay(stock ?? 0)} menjadi{" "}
                {formatQuantityForDisplay(roundStock(base + correction + parseQty(line.qty)))} {line.unit_label}
                {correction > 0 ? " (stok minus ditimpa)" : ""}
              </p>
            ) : null}
          </div>
          <Button
            aria-label={`Hapus ${line.nama_produk}`}
            onClick={() =>
              setDraft((current) => ({
                ...current,
                lines: current.lines.filter((other) => other.key !== line.key),
              }))
            }
            size="sm"
            type="button"
            variant="outline"
          >
            <X aria-hidden />
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <label className="block space-y-1 text-xs font-medium">
            <span>Qty masuk</span>
            <Input
              inputMode="decimal"
              onChange={(event) => patchLine(line.key, { qty: event.target.value })}
              value={line.qty}
            />
          </label>
          <label className="block space-y-1 text-xs font-medium">
            <span>Unit</span>
            <select
              className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm font-normal"
              disabled={units.length < 2}
              onChange={(event) => {
                const next = units.find((option) => option.unit === event.target.value);
                if (!next || !product) return;
                patchLine(line.key, {
                  unit: next.unit,
                  unit_label: next.label,
                  harga_beli: getCost(product, next.unit),
                  harga_jual: undefined,
                });
              }}
              value={line.unit}
            >
              {units.map((option) => (
                <option key={option.unit} value={option.unit}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          {isOwner ? (
            <label className="block space-y-1 text-xs font-medium">
              <span>Harga beli / {line.unit_label}</span>
              <RupiahInput
                onValueChange={(harga_beli) => patchLine(line.key, { harga_beli })}
                value={line.harga_beli ?? null}
              />
            </label>
          ) : null}
          {isOwner && sellingPrice !== null ? (
            <label className="block space-y-1 text-xs font-medium">
              <span>Harga jual / {line.unit_label}</span>
              <RupiahInput
                onValueChange={(harga_jual) => patchLine(line.key, { harga_jual })}
                value={line.harga_jual === undefined ? sellingPrice : line.harga_jual}
              />
            </label>
          ) : null}
        </div>
      </li>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1">
          <SearchPicker
            emptyText="Supplier tidak ditemukan."
            id="receipt-supplier"
            label="Supplier"
            onQueryChange={setSupplierQuery}
            options={supplierOptions}
            placeholder="Cari atau daftarkan supplier..."
            query={supplierText}
          />
          {supplier ? (
            <p className="text-xs text-muted-foreground">
              Dipilih: {supplier.name}
              {supplier.phone ? `, ${supplier.phone}` : ""}
            </p>
          ) : null}
        </div>
        <label className="block space-y-1 text-xs font-medium">
          <span>Tanggal masuk</span>
          <Input
            onChange={(event) => patch({ date: event.target.value })}
            type="date"
            value={draft.date ?? getJakartaDate()}
          />
        </label>
      </div>

      <SearchPicker
        emptyText="Barang tidak ditemukan."
        id="receipt-product"
        inputRef={productInputRef}
        label="Tambah barang"
        onQueryChange={setProductQuery}
        options={productOptions}
        placeholder="Cari nama, nama lain, atau SKU..."
        query={productQuery}
      />

      {draft.lines.length === 0 ? (
        <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
          Belum ada barang. Cari barang di atas lalu tekan Enter.
        </p>
      ) : (
        <ul className="space-y-2" ref={linesRef}>
          {draft.lines.map(renderLine)}
        </ul>
      )}

      <label className="block space-y-1 text-xs font-medium">
        <span>Catatan (opsional)</span>
        <Input maxLength={1000} onChange={(event) => patch({ note: event.target.value })} value={draft.note} />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          {draft.lines.length} barang
          {isOwner ? `, total beli Rp${total.toLocaleString("id-ID")}` : ""}
        </p>
        <Button disabled={saving} onClick={handleSave} type="button">
          {saving ? "Menyimpan..." : receipt ? "Simpan Perubahan" : "Simpan Barang Masuk"}
        </Button>
      </div>

      {supplierDialog ? (
        <SupplierDialog
          initialName={supplierDialog.name}
          onClose={() => setSupplierDialog(null)}
          onSaved={(saved) => {
            setSupplierDialog(null);
            pickSupplier(saved.id);
          }}
        />
      ) : null}
      {newProductName !== null ? (
        <ProductFormDialog
          initialName={newProductName}
          onClose={() => setNewProductName(null)}
          onSubmit={async (payload) => {
            addProduct(await saveProduct(payload));
          }}
          open
        />
      ) : null}
    </div>
  );
}
