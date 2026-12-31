import { PosTransactionsScreen } from "@/features/pos/components/pos-transactions-screen";

export default function TransactionsPage() {
  return (
    <main className="space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Transaksi</h1>
        <p className="text-sm text-muted-foreground">
          Riwayat transaksi di perangkat ini, bisa disaring menurut tanggal.
        </p>
      </header>
      <PosTransactionsScreen />
    </main>
  );
}
