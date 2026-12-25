import { getLargeFactor } from "@/lib/inventory/uom";
import type { PosTransactionRecord, ProductRecord } from "@/lib/offline/db";

const DAY_MS = 86_400_000;
const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1_000;

export const DASHBOARD_TREND_DAYS = 7;
export const LOW_STOCK_THRESHOLD = 5;

/** Awal hari (00:00 WIB) untuk sebuah timestamp, dalam epoch ms. */
export function getJakartaDayStart(timestamp: number) {
  return Math.floor((timestamp + JAKARTA_OFFSET_MS) / DAY_MS) * DAY_MS - JAKARTA_OFFSET_MS;
}

export function getTrendRange(todayStart: number) {
  return {
    start: todayStart - (DASHBOARD_TREND_DAYS - 1) * DAY_MS,
    end: todayStart + DAY_MS,
  };
}

export type TopProduct = {
  key: string;
  name: string;
  unitLabel?: string;
  qty: number;
  revenue: number;
};

export type SalesSummary = ReturnType<typeof summarizeSales>;

export function summarizeSales(transactions: PosTransactionRecord[], todayStart: number) {
  const { start, end } = getTrendRange(todayStart);
  const days = Array.from({ length: DASHBOARD_TREND_DAYS }, (_, index) => ({
    dayStart: start + index * DAY_MS,
    revenue: 0,
    count: 0,
    cash: 0,
    transfer: 0,
  }));
  const products = new Map<string, TopProduct>();
  const active = transactions.filter(
    (row) => !row.is_deleted && row.client_timestamp >= start && row.client_timestamp < end,
  );

  for (const row of active) {
    const day = days[Math.floor((row.client_timestamp - start) / DAY_MS)];
    day.revenue += row.total_amount;
    day.count += 1;
    if (row.payment_method === "cash") {
      day.cash += row.total_amount;
    } else {
      day.transfer += row.total_amount;
    }

    for (const line of row.lines) {
      const key = `${line.id_produk}:${line.unit_mutasi ?? "SMALL"}`;
      const current = products.get(key) ?? {
        key,
        name: line.nama_produk,
        unitLabel: line.unit_label,
        qty: 0,
        revenue: 0,
      };
      current.qty += line.qty;
      current.revenue += line.line_total;
      products.set(key, current);
    }
  }

  return {
    days,
    today: days[days.length - 1],
    yesterday: days[days.length - 2],
    topProducts: [...products.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    recent: [...active].sort((a, b) => b.client_timestamp - a.client_timestamp).slice(0, 5),
  };
}

export type StockAlert = {
  product: ProductRecord;
  level: "minus" | "empty" | "low";
  total: number;
};

/** Produk paket dilewati karena stoknya turunan dari stok komponen. */
export function findStockAlerts(products: ProductRecord[]): StockAlert[] {
  const alerts: StockAlert[] = [];

  for (const product of products) {
    if (!product.is_active || product.product_kind === "PACKAGE") continue;
    const small = product.stok_saat_ini;
    const large = product.stok_unit_besar_saat_ini ?? 0;
    const total = small + large * (getLargeFactor(product) ?? 1);

    if (small < 0 || large < 0) {
      alerts.push({ product, level: "minus", total });
    } else if (total === 0) {
      alerts.push({ product, level: "empty", total });
    } else if (total <= LOW_STOCK_THRESHOLD) {
      alerts.push({ product, level: "low", total });
    }
  }

  const order = { minus: 0, empty: 1, low: 2 };
  return alerts.sort((a, b) => order[a.level] - order[b.level] || a.total - b.total);
}
