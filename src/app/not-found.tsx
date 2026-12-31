import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-[60vh] flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-2xl font-semibold">Halaman tidak ditemukan</h1>
      <Link className="text-sm text-primary underline underline-offset-2" href="/app/pos">
        Buka POS
      </Link>
    </main>
  );
}
