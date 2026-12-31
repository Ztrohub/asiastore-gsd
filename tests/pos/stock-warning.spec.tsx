import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PosProductTable } from "@/features/pos/components/pos-product-table";
import { PosQtyDialog } from "@/features/pos/components/pos-qty-dialog";
import { getQtyStockWarning, getStockFlag } from "@/features/pos/lib/stock-warning";
import type { ProductRecord } from "@/lib/offline/db";

function product(overrides: Partial<ProductRecord> = {}): ProductRecord {
  return {
    id_produk: "p-1",
    nama_produk: "Obeng",
    harga_jual: 15000,
    stok_saat_ini: 3,
    is_active: true,
    updatedAt: 1,
    ...overrides,
  };
}

const twoUnits = {
  allow_sell_in_large: true,
  harga_jual_unit_besar: 100000,
  unit_large_name: "dus",
  unit_large_to_small: 12,
};

describe("getStockFlag", () => {
  it("flags minus and empty stock only", () => {
    expect(getStockFlag(product())).toBeNull();
    expect(getStockFlag(product({ stok_saat_ini: 0 }))).toBe("empty");
    expect(getStockFlag(product({ stok_saat_ini: -4 }))).toBe("minus");
  });

  it("looks at every unit that can be sold", () => {
    const base = { ...twoUnits, stok_saat_ini: 0 };
    expect(getStockFlag(product({ ...base, stok_unit_besar_saat_ini: 2 }))).toBeNull();
    expect(getStockFlag(product({ ...base, stok_unit_besar_saat_ini: 0 }))).toBe("empty");
    expect(getStockFlag(product({ ...base, stok_unit_besar_saat_ini: -1 }))).toBe("minus");
  });
});

describe("getQtyStockWarning", () => {
  it("warns only when the sale makes stock negative", () => {
    expect(getQtyStockWarning(product(), "SMALL", "3")).toBeNull();
    expect(getQtyStockWarning(product(), "SMALL", "5")).toBe(
      "Stok tinggal 3 pcs, akan menjadi -2 pcs",
    );
    expect(getQtyStockWarning(product({ stok_saat_ini: -4 }), "SMALL", "1")).toBe(
      "Stok saat ini -4 pcs, akan menjadi -5 pcs",
    );
  });

  it("handles decimals, large units, packages, and unfinished input", () => {
    expect(getQtyStockWarning(product({ stok_saat_ini: 0.3 }), "SMALL", "0,3")).toBeNull();
    expect(getQtyStockWarning(product({ stok_saat_ini: 0.3 }), "SMALL", "0,4")).toContain("-0,1 pcs");
    expect(
      getQtyStockWarning(product({ ...twoUnits, stok_unit_besar_saat_ini: 1 }), "LARGE", "2"),
    ).toBe("Stok tinggal 1 dus, akan menjadi -1 dus");
    expect(getQtyStockWarning(product({ product_kind: "PACKAGE" }), "SMALL", "4")).toBe(
      "Stok komponen hanya cukup untuk 3 paket",
    );
    expect(getQtyStockWarning(product(), "SMALL", "")).toBeNull();
    expect(getQtyStockWarning(undefined, "SMALL", "9")).toBeNull();
  });
});

describe("stock warning in POS", () => {
  it("shows the flag on the product row", () => {
    render(
      <PosProductTable
        activeIndex={0}
        focusMode="products"
        onSelect={() => undefined}
        onSubmit={() => undefined}
        results={[
          { product: product({ stok_saat_ini: -4 }), score: 0, matches: [] },
          { product: product({ id_produk: "p-2" }), score: 0, matches: [] },
        ]}
      />,
    );

    expect(screen.getByTestId("product-row-0")).toHaveTextContent("Stok minus");
    expect(screen.getByTestId("product-row-1")).not.toHaveTextContent("Stok minus");
  });

  it("never adds a step: Enter still confirms while the warning is visible", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <PosQtyDialog
        defaultUnitMutasi="SMALL"
        onClose={() => undefined}
        onConfirm={onConfirm}
        open
        productName="Obeng"
        stockProduct={product()}
        unitOptions={[{ unit_mutasi: "SMALL", unit_label: "pcs", unit_price: 15000 }]}
      />,
    );

    expect(screen.queryByTestId("qty-stock-warning")).not.toBeInTheDocument();
    await user.keyboard("5");
    expect(screen.getByTestId("qty-stock-warning")).toHaveTextContent("akan menjadi -2 pcs");
    await user.keyboard("{Enter}");
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith({ qty: "5", unit_mutasi: "SMALL" });
  });
});
