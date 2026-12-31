import { CashScreen } from "@/features/cash/components/cash-screen";

export default function CashPage() {
  return (
    <main className="space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Kas</h1>
        <p className="text-sm text-muted-foreground">
          Buka kas di awal hari dan tutup di akhir hari. Penjualan tetap bisa jalan walau kas belum dibuka.
        </p>
      </header>
      <CashScreen />
    </main>
  );
}
