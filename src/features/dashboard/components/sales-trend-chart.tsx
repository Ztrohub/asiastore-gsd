"use client";

import { useState } from "react";
import type { SalesSummary } from "@/features/dashboard/lib/dashboard-summary";
import { formatCurrencyIdr } from "@/features/format/currency";

const dayFormat = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  weekday: "short",
  day: "numeric",
});

export function SalesTrendChart({ days }: { days: SalesSummary["days"] }) {
  const [activeDay, setActiveDay] = useState<number | null>(null);
  const max = Math.max(...days.map((day) => day.revenue), 1);
  const total = days.reduce((sum, day) => sum + day.revenue, 0);
  const active = days.find((day) => day.dayStart === activeDay);

  return (
    <div>
      <p aria-live="polite" className="mt-1 text-sm">
        {active ? (
          <>
            {dayFormat.format(active.dayStart)}:{" "}
            <span className="font-semibold">{formatCurrencyIdr(active.revenue)}</span> dari{" "}
            {active.count} transaksi
          </>
        ) : (
          <>
            Total: <span className="font-semibold">{formatCurrencyIdr(total)}</span>
          </>
        )}
      </p>
      <ul className="mt-4 flex h-48 gap-2" onMouseLeave={() => setActiveDay(null)}>
        {days.map((day, index) => (
          <li className="min-w-0 flex-1" key={day.dayStart}>
            <button
              aria-label={`${dayFormat.format(day.dayStart)}: ${formatCurrencyIdr(day.revenue)}, ${day.count} transaksi`}
              className="flex h-full w-full flex-col rounded-md outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
              onBlur={() => setActiveDay(null)}
              onClick={() => setActiveDay(day.dayStart)}
              onFocus={() => setActiveDay(day.dayStart)}
              onMouseEnter={() => setActiveDay(day.dayStart)}
              type="button"
            >
              <span className="flex w-full flex-1 items-end justify-center border-b border-border">
                <span
                  className="w-full max-w-10 rounded-t bg-primary"
                  style={{
                    height: `${(day.revenue / max) * 100}%`,
                    minHeight: day.revenue > 0 ? 2 : 0,
                  }}
                />
              </span>
              <span className="mx-auto w-min pt-2 text-center text-xs text-muted-foreground sm:w-auto">
                {index === days.length - 1 ? "Hari ini" : dayFormat.format(day.dayStart)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
