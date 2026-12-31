import type { ProductRecord } from "@/lib/offline/db";
import { cn } from "@/lib/utils";

type Props = { product: ProductRecord; className?: string };

export function AlternateNames({ product, className }: Props) {
  if (!product.alternate_names?.length) return null;
  return (
    <span className={cn("block text-xs text-muted-foreground", className)}>
      Nama lain: {product.alternate_names.join(", ")}
    </span>
  );
}
