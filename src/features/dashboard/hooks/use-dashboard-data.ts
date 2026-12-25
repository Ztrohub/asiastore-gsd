"use client";

import { useEffect, useState } from "react";
import { liveQuery } from "dexie";
import {
  getJakartaDayStart,
  getTrendRange,
  summarizeSales,
  type SalesSummary,
} from "@/features/dashboard/lib/dashboard-summary";
import { offlineDb } from "@/lib/offline/db";

export type DashboardData = {
  sales: SalesSummary;
  queue: { waiting: number; failed: number };
};

async function loadDashboardData(todayStart: number): Promise<DashboardData> {
  const { start, end } = getTrendRange(todayStart);
  const [transactions, waiting, failed] = await Promise.all([
    offlineDb.posTransactions
      .where("client_timestamp")
      .between(start, end, true, false)
      .toArray(),
    offlineDb.syncQueue.where("status").anyOf("pending", "sent").count(),
    offlineDb.syncQueue.where("status").equals("failed").count(),
  ]);

  return { sales: summarizeSales(transactions, todayStart), queue: { waiting, failed } };
}

/** Membaca database lokal secara reaktif, sehingga tetap berjalan saat offline. */
export function useDashboardData() {
  const [todayStart, setTodayStart] = useState(() => getJakartaDayStart(Date.now()));
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    // Layar kasir bisa terbuka melewati tengah malam.
    const timer = window.setInterval(() => setTodayStart(getJakartaDayStart(Date.now())), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const subscription = liveQuery(() => loadDashboardData(todayStart)).subscribe({
      next: (value) => {
        setData(value);
        setError(false);
      },
      error: () => setError(true),
    });
    return () => subscription.unsubscribe();
  }, [todayStart]);

  return { data, error };
}
