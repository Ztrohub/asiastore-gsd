"use client";

import { useEffect, useState, type FormEvent } from "react";
import { liveQuery } from "dexie";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RupiahInput } from "@/components/ui/rupiah-input";
import {
  closeCashSession,
  loadCashSummary,
  openCashSession,
  type CashSummary,
} from "@/features/cash/lib/cash-session";
import { formatCurrencyIdr } from "@/features/format/currency";
import { formatJakartaDateTime } from "@/features/format/datetime";
import { useLocalRole } from "@/hooks/use-local-role";
import { offlineDb, type CashSessionRecord } from "@/lib/offline/db";

const HISTORY_LIMIT = 14;

type SessionView = { session: CashSessionRecord; summary: CashSummary };

async function loadSessions() {
  const rows = await offlineDb.cashSessions.orderBy("opened_at").reverse().limit(HISTORY_LIMIT).toArray();
  // An open session always shows, even when many newer ones exist.
  const olderOpen = await offlineDb.cashSessions.filter((row) => !row.closed_at).toArray();
  const all = [...rows, ...olderOpen.filter((row) => !rows.some((item) => item.id === row.id))];
  const views: SessionView[] = [];
  for (const session of all) {
    views.push({ session, summary: await loadCashSummary(session) });
  }
  return views;
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-3 ${strong ? "font-semibold" : ""}`}>
      <dt className={strong ? undefined : "text-muted-foreground"}>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function OpenForm() {
  const [amount, setAmount] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await openCashSession(amount ?? 0);
      toast.success("Kas dibuka.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Kas gagal dibuka.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="max-w-sm space-y-4" onSubmit={handleSubmit}>
      <h2 className="font-semibold">Buka kas</h2>
      <label className="block space-y-1 text-sm">
        <span>Modal awal di laci</span>
        <RupiahInput autoFocus onValueChange={setAmount} placeholder="0" value={amount} />
      </label>
      <Button disabled={saving} type="submit">
        {saving ? "Menyimpan..." : "Buka kas"}
      </Button>
    </form>
  );
}

function CloseForm({ view, showTotals }: { view: SessionView; showTotals: boolean }) {
  const { session, summary } = view;
  const [counted, setCounted] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const expected = session.opening_cash + summary.cashTotal;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (counted === null) {
      toast.error("Isi jumlah uang di laci.");
      return;
    }
    setSaving(true);
    try {
      await closeCashSession(session.id, counted, note);
      toast.success("Kas ditutup.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Kas gagal ditutup.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="max-w-sm space-y-4" onSubmit={handleSubmit}>
      <div>
        <h2 className="font-semibold">Kas sedang terbuka</h2>
        <p className="text-sm text-muted-foreground">
          Dibuka {formatJakartaDateTime(session.opened_at)} oleh {session.opened_by_username}
        </p>
      </div>
      <dl className="space-y-1 text-sm">
        <Row label="Modal awal" value={formatCurrencyIdr(session.opening_cash)} />
        {showTotals ? (
          <>
            <Row label={`Tunai (${summary.cashCount} transaksi)`} value={formatCurrencyIdr(summary.cashTotal)} />
            <Row
              label={`Transfer (${summary.transferCount} transaksi)`}
              value={formatCurrencyIdr(summary.transferTotal)}
            />
            <Row label="Seharusnya di laci" strong value={formatCurrencyIdr(expected)} />
          </>
        ) : null}
      </dl>
      <label className="block space-y-1 text-sm">
        <span>Uang di laci sekarang</span>
        <RupiahInput onValueChange={setCounted} value={counted} />
      </label>
      {showTotals && counted !== null ? (
        <p className="text-sm">Selisih: {formatCurrencyIdr(counted - expected)}</p>
      ) : null}
      <label className="block space-y-1 text-sm">
        <span>Catatan (opsional)</span>
        <Input maxLength={300} onChange={(event) => setNote(event.target.value)} value={note} />
      </label>
      <Button disabled={saving} type="submit">
        {saving ? "Menyimpan..." : "Tutup kas"}
      </Button>
    </form>
  );
}

function ClosedSession({ view, showTotals }: { view: SessionView; showTotals: boolean }) {
  const { session, summary } = view;
  // Recomputed from the sales, so a sale that syncs in later is included.
  const expected = session.opening_cash + summary.cashTotal;
  const difference = (session.counted_cash ?? 0) - expected;
  const changedAfterClose = session.expected_cash !== undefined && session.expected_cash !== expected;

  return (
    <li className="space-y-2 py-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">
          {formatJakartaDateTime(session.opened_at)} s.d. {formatJakartaDateTime(session.closed_at!)}
        </p>
        {showTotals ? (
          <Badge variant={difference === 0 ? "secondary" : "destructive"}>
            {difference === 0 ? "Pas" : `Selisih ${formatCurrencyIdr(difference)}`}
          </Badge>
        ) : null}
      </div>
      <p className="text-muted-foreground">
        Dibuka {session.opened_by_username}, ditutup {session.closed_by_username}
      </p>
      <dl className="max-w-sm space-y-1">
        <Row label="Modal awal" value={formatCurrencyIdr(session.opening_cash)} />
        {showTotals ? (
          <>
            <Row label={`Tunai (${summary.cashCount} transaksi)`} value={formatCurrencyIdr(summary.cashTotal)} />
            <Row
              label={`Transfer (${summary.transferCount} transaksi)`}
              value={formatCurrencyIdr(summary.transferTotal)}
            />
            <Row label="Seharusnya di laci" value={formatCurrencyIdr(expected)} />
          </>
        ) : null}
        <Row label="Uang dihitung" strong value={formatCurrencyIdr(session.counted_cash ?? 0)} />
      </dl>
      {showTotals && changedAfterClose ? (
        <p className="text-muted-foreground">
          Transaksi berubah setelah kas ditutup. Saat ditutup, seharusnya{" "}
          {formatCurrencyIdr(session.expected_cash!)}.
        </p>
      ) : null}
      {session.note ? <p>Catatan: {session.note}</p> : null}
    </li>
  );
}

export function CashScreen() {
  // Same rule as the dashboard: sales totals are for the owner. A cashier counts the
  // drawer without seeing the expected amount.
  const showTotals = useLocalRole() === "OWNER";
  const [views, setViews] = useState<SessionView[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const subscription = liveQuery(loadSessions).subscribe({
      next: (value) => {
        setViews(value);
        setError(false);
      },
      error: () => setError(true),
    });
    return () => subscription.unsubscribe();
  }, []);

  if (error) {
    return (
      <p className="text-sm text-destructive" role="alert">
        Data kas gagal dibaca dari perangkat ini. Muat ulang halaman untuk mencoba lagi.
      </p>
    );
  }
  if (!views) return <p className="text-sm text-muted-foreground">Memuat data kas...</p>;

  const open = views.filter((view) => !view.session.closed_at);
  const closed = views.filter((view) => view.session.closed_at);

  return (
    <div className="space-y-4">
      <section className="space-y-8 rounded-xl border border-border bg-card p-5">
        {open.length === 0 ? <OpenForm /> : null}
        {open.map((view) => (
          <CloseForm key={view.session.id} showTotals={showTotals} view={view} />
        ))}
      </section>
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-semibold">Riwayat kas</h2>
        {closed.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">Belum ada kas yang ditutup.</p>
        ) : (
          <ul className="divide-y divide-border">
            {closed.map((view) => (
              <ClosedSession key={view.session.id} showTotals={showTotals} view={view} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
