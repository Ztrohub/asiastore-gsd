import { StockReceiptHistory } from "@/features/inventory/components/stock-receipt-history";

export default function StockReceiptsPage() {
  return (
    <main className="space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Barang Masuk</h1>
        <p className="text-sm text-muted-foreground">
          Riwayat barang masuk dari supplier. Mengubah atau menghapus transaksi ikut mengubah stok.
        </p>
      </header>
      <StockReceiptHistory />
    </main>
  );
}
