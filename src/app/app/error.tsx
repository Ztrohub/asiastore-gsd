"use client";

import { Button } from "@/components/ui/button";

export default function AppErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="flex min-h-[60vh] flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">Halaman gagal ditampilkan</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        Data yang sudah tersimpan di perangkat ini tidak hilang. Coba lagi, atau muat ulang halaman.
      </p>
      <div className="flex gap-2">
        <Button onClick={reset}>Coba lagi</Button>
        <Button onClick={() => window.location.reload()} variant="outline">
          Muat ulang
        </Button>
      </div>
    </main>
  );
}
