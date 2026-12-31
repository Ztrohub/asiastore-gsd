"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Boxes,
  LayoutDashboard,
  PackagePlus,
  Printer,
  ReceiptText,
  RefreshCw,
  ShoppingCart,
  Users,
  Wallet,
} from "lucide-react";
import { useLocalRole } from "@/hooks/use-local-role";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/app", label: "Dashboard", icon: LayoutDashboard },
  { href: "/app/pos", label: "POS", icon: ShoppingCart },
  { href: "/app/transaksi", label: "Transaksi", icon: ReceiptText },
  { href: "/app/kas", label: "Kas", icon: Wallet },
  { href: "/app/inventory", label: "Inventori", icon: Boxes },
  { href: "/app/barang-masuk", label: "Barang Masuk", icon: PackagePlus },
  { href: "/app/sync-queue", label: "Antrean Sinkron", icon: RefreshCw },
  { href: "/app/pengguna", label: "Pengguna", icon: Users, ownerOnly: true },
  { href: "/app/settings/printer", label: "Printer", icon: Printer },
];

export function AppNav() {
  const pathname = usePathname();
  const role = useLocalRole();

  return (
    <nav className="space-y-1 text-sm">
      {LINKS.filter((link) => !link.ownerOnly || role === "OWNER").map(({ href, label, icon: Icon }) => {
        const active = href === "/app" ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2 hover:bg-muted",
              active && "bg-primary/10 font-medium",
            )}
            href={href}
            key={href}
          >
            <Icon aria-hidden className={cn("size-4 text-muted-foreground", active && "text-primary")} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
