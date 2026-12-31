"use client";

import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrencyIdr } from "@/features/format/currency";
import { formatCalendarDate, formatJakartaDateTime } from "@/features/format/datetime";
import { SearchPicker, type PickerOption } from "@/features/inventory/components/search-picker";
import { StockReceiptForm } from "@/features/inventory/components/stock-receipt-form";
import { SupplierDialog } from "@/features/inventory/components/supplier-dialog";
import { useProductCatalog } from "@/features/inventory/hooks/use-product-catalog";
import { PosRemoveDialog } from "@/features/pos/components/pos-remove-dialog";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useLocalRole } from "@/hooks/use-local-role";
import { formatQuantityForDisplay } from "@/lib/inventory/quantity";
import { offlineDb, type StockReceiptRecord, type SupplierRecord } from "@/lib/offline/db";
import { fetchOlderReceipts } from "@/lib/offline/stock-receipt-sync";
import { deleteStockReceipt, keepReceiptLocally, setStockReceiptPaid } from "@/lib/offline/stock-receipts";

const PAGE_SIZE = 20;

const loadSuppliers = () => offlineDb.suppliers.orderBy("name").toArray();

function getTotal(receipt: StockReceiptRecord) {
  return receipt.items.reduce((sum, item) => sum + Math.round(item.qty * (item.harga_beli ?? 0)), 0);
}

export function StockReceiptHistory() {
  const isOwner = useLocalRole() === "OWNER";
  const { products, saveProduct, refreshLocal } = useProductCatalog();
  const suppliers = useLiveQuery(loadSuppliers);
  const [supplierId, setSupplierId] = useState("");
  // null: not typing, show the chosen supplier.
  const [supplierQuery, setSupplierQuery] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [older, setOlder] = useState<{ rows: StockReceiptRecord[]; hasMore: boolean }>({
    rows: [],
    hasMore: true,
  });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<StockReceiptRecord | "new" | null>(null);
  const [deleting, setDeleting] = useState<StockReceiptRecord | null>(null);
  const [supplierListOpen, setSupplierListOpen] = useState(false);
  const [supplierDialog, setSupplierDialog] = useState<{ supplier?: SupplierRecord } | null>(null);

  const loadReceipts = useCallback(async () => {
    const rows = supplierId
      ? await offlineDb.stockReceipts.where("supplier_id").equals(supplierId).toArray()
      : await offlineDb.stockReceipts.toArray();
    return rows;
  }, [supplierId]);
  const local = useLiveQuery(loadReceipts);

  // The copy on this device wins over one downloaded earlier: it may have newer edits.
  const receipts = useMemo(() => {
    const byId = new Map(older.rows.map((row) => [row.id, row]));
    local?.forEach((row) => byId.set(row.id, row));
    return [...byId.values()]
      .filter((row) => !row.is_deleted && (!supplierId || row.supplier_id === supplierId))
      .sort((a, b) => b.received_date.localeCompare(a.received_date) || b.created_at - a.created_at);
  }, [local, older.rows, supplierId]);
  const visible = receipts.slice(0, limit);

  // A renamed supplier shows its current name.
  const supplierNames = new Map(suppliers?.map((supplier) => [supplier.id, supplier.name]));
  const nameOf = (receipt: StockReceiptRecord) =>
    supplierNames.get(receipt.supplier_id) ?? receipt.supplier_name;

  function filterBySupplier(id: string) {
    setSupplierQuery(null);
    if (id === supplierId) return;
    setSupplierId(id);
    setLimit(PAGE_SIZE);
    setOlder({ rows: [], hasMore: true });
  }

  const supplierFilter = (supplierQuery ?? "").trim().toLowerCase();
  const filterOptions: PickerOption[] = (suppliers ?? [])
    .filter((supplier) => `${supplier.name} ${supplier.phone ?? ""}`.toLowerCase().includes(supplierFilter))
    .map((supplier) => ({
      key: supplier.id,
      label: supplier.name,
      onPick: () => filterBySupplier(supplier.id),
    }));
  if (!supplierFilter) {
    filterOptions.unshift({ key: "all", label: "Semua supplier", onPick: () => filterBySupplier("") });
  }

  async function run(action: () => Promise<void>, success: string) {
    try {
      await action();
      toast.success(success);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Perubahan gagal disimpan.");
    }
  }

  async function loadOlder() {
    setLoadingOlder(true);
    try {
      const page = await fetchOlderReceipts({ supplierId, skip: older.rows.length });
      setOlder((current) => ({ rows: [...current.rows, ...page.receipts], hasMore: page.has_more }));
      setLimit((current) => current + page.receipts.length);
      if (page.receipts.length === 0) toast.info("Tidak ada data yang lebih lama.");
    } catch {
      toast.error("Data lama hanya bisa dibuka saat online.");
    } finally {
      setLoadingOlder(false);
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full sm:w-72">
          <SearchPicker
            emptyText="Supplier tidak ditemukan."
            id="receipt-filter-supplier"
            label="Filter supplier"
            // Text that was typed but not picked does not filter, so do not leave it there.
            onBlur={() => {
              if (supplierQuery?.trim() === "") filterBySupplier("");
              setSupplierQuery(null);
            }}
            onQueryChange={setSupplierQuery}
            options={filterOptions}
            placeholder="Semua supplier, ketik untuk mencari..."
            query={supplierQuery ?? supplierNames.get(supplierId) ?? ""}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setSupplierListOpen(true)} type="button" variant="outline">
            Daftar supplier
          </Button>
          <Button onClick={() => setEditing("new")} type="button">
            Catat barang masuk
          </Button>
        </div>
      </div>

      {local && receipts.length === 0 ? (
        <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
          Belum ada transaksi barang masuk{supplierId ? " dari supplier ini" : ""}.
        </p>
      ) : null}

      <ul className="space-y-3">
        {visible.map((receipt) => {
          const isOpen = openId === receipt.id;
          const isPaid = receipt.payment_status === "PAID";
          const unpriced = receipt.items.filter((item) => typeof item.harga_beli !== "number").length;
          return (
            <li className="rounded-xl border border-border bg-card p-4" key={receipt.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {nameOf(receipt)}
                    <Badge variant={isPaid ? "secondary" : "destructive"}>
                      {isPaid ? "Lunas" : "Belum lunas"}
                    </Badge>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {formatCalendarDate(receipt.received_date)}, {receipt.items.length} barang
                  </p>
                  {isOwner ? (
                    <p className="text-sm">
                      Total <span className="font-semibold">{formatCurrencyIdr(getTotal(receipt))}</span>
                      {unpriced > 0 ? (
                        <span className="text-destructive"> ({unpriced} barang belum ada harga beli)</span>
                      ) : null}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    aria-expanded={isOpen}
                    onClick={() => setOpenId(isOpen ? null : receipt.id)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {isOpen ? "Tutup detail" : "Detail"}
                  </Button>
                  {isOwner ? (
                    <Button
                      onClick={() =>
                        run(
                          async () => {
                            await keepReceiptLocally(receipt);
                            await setStockReceiptPaid(receipt.id, !isPaid);
                          },
                          isPaid ? "Status kembali ke belum lunas." : "Tagihan ditandai lunas.",
                        )
                      }
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      {isPaid ? "Batalkan lunas" : "Lunasi"}
                    </Button>
                  ) : null}
                  <Button onClick={() => keepReceiptLocally(receipt).then(() => setEditing(receipt))} size="sm" type="button" variant="outline">
                    Ubah
                  </Button>
                  <Button onClick={() => setDeleting(receipt)} size="sm" type="button" variant="outline">
                    Hapus
                  </Button>
                </div>
              </div>

              {isOpen ? (
                <div className="mt-3 space-y-2 border-t border-border pt-3 text-sm">
                  <ul className="space-y-1">
                    {receipt.items.map((item) => (
                      <li className="flex justify-between gap-3" key={item.id}>
                        <span>
                          {item.nama_produk}
                          <span className="block text-xs text-muted-foreground">
                            {formatQuantityForDisplay(item.qty)} {item.unit_label}
                            {isOwner && typeof item.harga_beli === "number"
                              ? ` x ${formatCurrencyIdr(item.harga_beli)}`
                              : ""}
                            {item.correction > 0
                              ? `, menimpa stok minus ${formatQuantityForDisplay(item.correction)}`
                              : ""}
                          </span>
                        </span>
                        {isOwner ? (
                          <span className="shrink-0">
                            {typeof item.harga_beli === "number"
                              ? formatCurrencyIdr(Math.round(item.qty * item.harga_beli))
                              : "Harga beli belum diisi"}
                          </span>
                        ) : null}
                      </li>
                    ))}
                    {isOwner ? (
                      <li className="flex justify-between gap-3 border-t border-border pt-2 font-semibold">
                        <span>Total</span>
                        <span>{formatCurrencyIdr(getTotal(receipt))}</span>
                      </li>
                    ) : null}
                  </ul>
                  {receipt.note ? <p>Catatan: {receipt.note}</p> : null}
                  <p className="text-xs text-muted-foreground">
                    Dicatat {formatJakartaDateTime(receipt.created_at)} oleh {receipt.created_by_username}
                    {receipt.edited_by_username
                      ? `, terakhir diubah ${formatJakartaDateTime(receipt.updated_at)} oleh ${receipt.edited_by_username}`
                      : ""}
                    {receipt.paid_at ? `, lunas ${formatJakartaDateTime(receipt.paid_at)}` : ""}
                  </p>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      {receipts.length > limit ? (
        <Button onClick={() => setLimit((current) => current + PAGE_SIZE)} type="button" variant="outline">
          Tampilkan lebih banyak
        </Button>
      ) : older.hasMore ? (
        <Button disabled={loadingOlder} onClick={loadOlder} type="button" variant="outline">
          {loadingOlder ? "Memuat..." : "Muat data lebih dari 90 hari"}
        </Button>
      ) : null}

      <Dialog onOpenChange={(open) => !open && setEditing(null)} open={editing !== null}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Catat Barang Masuk" : "Ubah Barang Masuk"}</DialogTitle>
            <DialogDescription>
              {editing === "new"
                ? "Pilih supplier, tanggal, lalu barang yang datang."
                : "Stok disesuaikan dengan selisih perubahan."}
            </DialogDescription>
          </DialogHeader>
          {editing ? (
            <StockReceiptForm
              onSaved={async () => {
                setEditing(null);
                await refreshLocal();
              }}
              products={products.filter((product) => product.product_kind !== "PACKAGE")}
              receipt={editing === "new" ? undefined : editing}
              saveProduct={saveProduct}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <PosRemoveDialog
        confirmLabel="Hapus"
        description={
          deleting
            ? `Barang masuk dari ${nameOf(deleting)} tanggal ${formatCalendarDate(deleting.received_date)} akan dihapus dan stoknya dikembalikan seperti sebelum barang masuk. Harga jual tidak berubah.`
            : undefined
        }
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          const receipt = deleting;
          setDeleting(null);
          if (!receipt) return;
          run(async () => {
            await keepReceiptLocally(receipt);
            await deleteStockReceipt(receipt.id);
            await refreshLocal();
          }, "Transaksi barang masuk dihapus.");
        }}
        open={deleting !== null}
        title="Hapus transaksi barang masuk?"
      />

      <Dialog onOpenChange={setSupplierListOpen} open={supplierListOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Daftar Supplier</DialogTitle>
            <DialogDescription>{suppliers?.length ?? 0} supplier terdaftar.</DialogDescription>
          </DialogHeader>
          <ul className="divide-y divide-border text-sm">
            {suppliers?.map((supplier) => (
              <li className="flex items-center justify-between gap-3 py-2" key={supplier.id}>
                <span>
                  {supplier.name}
                  <span className="block text-xs text-muted-foreground">{supplier.phone ?? "Tanpa nomor telepon"}</span>
                </span>
                <Button onClick={() => setSupplierDialog({ supplier })} size="sm" type="button" variant="outline">
                  Ubah
                </Button>
              </li>
            ))}
          </ul>
          <Button onClick={() => setSupplierDialog({})} type="button">
            Tambah supplier
          </Button>
        </DialogContent>
      </Dialog>
      {supplierDialog ? (
        <SupplierDialog
          onClose={() => setSupplierDialog(null)}
          onSaved={() => {
            setSupplierDialog(null);
            toast.success("Supplier disimpan.");
          }}
          supplier={supplierDialog.supplier}
        />
      ) : null}
    </section>
  );
}
