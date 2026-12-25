"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { SalesTrendChart } from "@/features/dashboard/components/sales-trend-chart";
import { useDashboardData } from "@/features/dashboard/hooks/use-dashboard-data";
import {
  findStockAlerts,
  LOW_STOCK_THRESHOLD,
  type StockAlert,
} from "@/features/dashboard/lib/dashboard-summary";
import { formatCurrencyIdr } from "@/features/format/currency";
import { formatJakartaDateTime } from "@/features/format/datetime";
import { useProductCatalog } from "@/features/inventory/hooks/use-product-catalog";
import { formatQuantityForDisplay } from "@/lib/inventory/quantity";
import { getLargeUnitName, getSmallUnitName } from "@/lib/inventory/uom";

const STOCK_ALERT_LIMIT = 5;
const STOCK_LEVEL_LABEL = { minus: "Minus", empty: "Habis", low: "Menipis" } as const;

function StatCard({ label, value, detail }: { label: string; value: string; detail: ReactNode }) {
  return (
    <article className="rounded-xl border border-border bg-card p-5">
      <h2 className="text-sm text-muted-foreground">{label}</h2>
      <p className="mt-2 text-2xl font-semibold">{value}</p>
      <div className="mt-1 text-sm text-muted-foreground">{detail}</div>
    </article>
  );
}

function Panel({
  title,
  link,
  children,
}: {
  title: string;
  link?: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-xl border border-border bg-card p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">{title}</h2>
        {link ? (
          <Link className="shrink-0 text-sm text-primary hover:underline" href={link.href}>
            {link.label}
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function EmptyText({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-sm text-muted-foreground">{children}</p>;
}

function describeStock({ product }: StockAlert) {
  const small = `${formatQuantityForDisplay(product.stok_saat_ini)} ${getSmallUnitName(product)}`;
  const largeUnit = getLargeUnitName(product);
  return largeUnit
    ? `${formatQuantityForDisplay(product.stok_unit_besar_saat_ini ?? 0)} ${largeUnit}, ${small}`
    : small;
}

export function DashboardOverview({ showSalesSummary }: { showSalesSummary: boolean }) {
  const { data, error } = useDashboardData();
  const { products, loading: productsLoading, error: productsError } = useProductCatalog();

  if (error) {
    return (
      <p className="text-sm text-destructive" role="alert">
        Data dashboard gagal dibaca dari database lokal. Muat ulang halaman untuk mencoba lagi.
      </p>
    );
  }
  if (!data) {
    return <p className="text-sm text-muted-foreground">Memuat dashboard...</p>;
  }

  const { sales, queue } = data;
  const { today, yesterday } = sales;
  const unsynced = queue.waiting + queue.failed;
  const stockAlerts = findStockAlerts(products);
  const hiddenAlerts = stockAlerts.length - STOCK_ALERT_LIMIT;

  return (
    <>
      <div className={`grid gap-4 sm:grid-cols-2 ${showSalesSummary ? "xl:grid-cols-4" : ""}`}>
        {showSalesSummary ? (
          <>
            <StatCard
              detail={`Kemarin ${formatCurrencyIdr(yesterday.revenue)}`}
              label="Omzet hari ini"
              value={formatCurrencyIdr(today.revenue)}
            />
            <StatCard
              detail={`Transfer ${formatCurrencyIdr(today.transfer)}`}
              label="Penjualan tunai hari ini"
              value={formatCurrencyIdr(today.cash)}
            />
          </>
        ) : null}
        <StatCard
          detail={
            showSalesSummary && today.count > 0
              ? `Rata-rata ${formatCurrencyIdr(Math.round(today.revenue / today.count))}`
              : `Kemarin ${yesterday.count} transaksi`
          }
          label="Transaksi hari ini"
          value={today.count.toLocaleString("id-ID")}
        />
        <StatCard
          detail={
            <Link className="text-primary hover:underline" href="/app/sync-queue">
              {queue.failed > 0 ? `${queue.failed} gagal, periksa antrean` : "Lihat antrean"}
            </Link>
          }
          label="Sinkronisasi"
          value={unsynced > 0 ? `${unsynced} belum terkirim` : "Semua terkirim"}
        />
      </div>

      {showSalesSummary ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <Panel title="Omzet 7 hari terakhir">
            <SalesTrendChart days={sales.days} />
          </Panel>
          <Panel title="Produk terlaris 7 hari terakhir">
            {sales.topProducts.length === 0 ? (
              <EmptyText>Belum ada penjualan dalam 7 hari terakhir.</EmptyText>
            ) : (
              <ol className="mt-3 divide-y divide-border text-sm">
                {sales.topProducts.map((product) => (
                  <li className="flex items-center justify-between gap-3 py-2.5" key={product.key}>
                    <div className="min-w-0">
                      <p className="truncate font-medium">{product.name}</p>
                      <p className="text-muted-foreground">
                        {formatQuantityForDisplay(product.qty)} {product.unitLabel ?? ""} terjual
                      </p>
                    </div>
                    <p className="shrink-0">{formatCurrencyIdr(product.revenue)}</p>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel link={{ href: "/app/transaksi", label: "Semua transaksi" }} title="Transaksi terakhir">
          {sales.recent.length === 0 ? (
            <EmptyText>Belum ada transaksi dalam 7 hari terakhir.</EmptyText>
          ) : (
            <ul className="mt-3 divide-y divide-border text-sm">
              {sales.recent.map((row) => (
                <li className="flex items-center justify-between gap-3 py-2.5" key={row.id_transaksi}>
                  <div className="min-w-0">
                    <p className="truncate font-medium">{row.short_id}</p>
                    <p className="text-muted-foreground">
                      {formatJakartaDateTime(row.client_timestamp)}, {row.kasir_username}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p>{formatCurrencyIdr(row.total_amount)}</p>
                    <p className="text-muted-foreground">
                      {row.payment_method === "cash" ? "Tunai" : "Transfer"}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel link={{ href: "/app/inventory", label: "Buka inventori" }} title="Stok perlu perhatian">
          {productsLoading ? <EmptyText>Memuat stok...</EmptyText> : null}
          {productsError ? <EmptyText>Data stok gagal dibaca.</EmptyText> : null}
          {!productsLoading && !productsError && stockAlerts.length === 0 ? (
            <EmptyText>
              {products.length === 0
                ? "Belum ada produk di perangkat ini."
                : `Tidak ada produk dengan stok ${LOW_STOCK_THRESHOLD} atau kurang.`}
            </EmptyText>
          ) : null}
          {stockAlerts.length > 0 ? (
            <ul className="mt-3 divide-y divide-border text-sm">
              {stockAlerts.slice(0, STOCK_ALERT_LIMIT).map((alert) => (
                <li
                  className="flex items-center justify-between gap-3 py-2.5"
                  key={alert.product.id_produk}
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{alert.product.nama_produk}</p>
                    <p className="text-muted-foreground">Sisa {describeStock(alert)}</p>
                  </div>
                  <Badge variant={alert.level === "low" ? "secondary" : "destructive"}>
                    {STOCK_LEVEL_LABEL[alert.level]}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : null}
          {hiddenAlerts > 0 ? <EmptyText>Dan {hiddenAlerts} produk lainnya.</EmptyText> : null}
        </Panel>
      </div>
    </>
  );
}
