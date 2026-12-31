import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StockReceiptForm } from "@/features/inventory/components/stock-receipt-form";
import type { ProductRecord } from "@/lib/offline/db";

const saveStockReceipt = vi.fn();
let role: "OWNER" | "CASHIER" = "OWNER";

vi.mock("@/lib/offline/stock-receipts", () => ({
  saveStockReceipt: (...args: unknown[]) => saveStockReceipt(...args),
  saveSupplier: vi.fn(),
}));
vi.mock("@/hooks/use-local-role", () => ({ useLocalRole: () => role }));
vi.mock("@/hooks/use-live-query", () => {
  const suppliers = [{ id: "s-1", name: "Toko Maju", updated_at: 1 }];
  return { useLiveQuery: () => suppliers };
});

const products: ProductRecord[] = [
  { id_produk: "p-1", nama_produk: "Buku", alternate_names: ["Book"], harga_jual: 5000, stok_saat_ini: -5, is_active: true, updatedAt: 1 },
  { id_produk: "p-2", nama_produk: "Teh Tarik", harga_jual: 8000, stok_saat_ini: 2, is_active: true, updatedAt: 1 },
];

function pick(label: string, text: string) {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: "Enter" });
}

describe("stock receipt form", () => {
  beforeEach(() => {
    saveStockReceipt.mockReset().mockResolvedValue({});
  });

  it("records several items by keyboard, found by another name, and resets after saving", async () => {
    role = "OWNER";
    render(<StockReceiptForm products={products} saveProduct={vi.fn()} />);
    pick("Supplier", "maju");
    pick("Tambah barang", "book");
    const qty = screen.getByLabelText("Qty masuk");
    expect(qty).toHaveFocus();
    fireEvent.change(qty, { target: { value: "10" } });
    expect(screen.getByText(/Stok -5 menjadi 10 pcs \(stok minus ditimpa\)/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Harga beli / pcs"), { target: { value: "3000" } });
    const price = screen.getByLabelText("Harga jual / pcs");
    expect(price).toHaveValue("5.000");
    fireEvent.change(price, { target: { value: "6000" } });
    fireEvent.keyDown(price, { key: "Enter" });
    expect(screen.getByLabelText("Tambah barang")).toHaveFocus();

    pick("Tambah barang", "teh");
    fireEvent.change(screen.getAllByLabelText("Qty masuk")[1], { target: { value: "2,5" } });
    fireEvent.click(screen.getByRole("button", { name: "Simpan Barang Masuk" }));

    await waitFor(() => expect(saveStockReceipt).toHaveBeenCalledTimes(1));
    expect(saveStockReceipt.mock.calls[0][0]).toMatchObject({
      supplier_id: "s-1",
      lines: [
        { id_produk: "p-1", unit: "SMALL", qty: 10, harga_beli: 3000, harga_jual: 6000 },
        { id_produk: "p-2", unit: "SMALL", qty: 2.5, harga_jual: undefined },
      ],
    });
    await waitFor(() => expect(screen.queryByLabelText("Qty masuk")).not.toBeInTheDocument());
  });

  it("keeps an unsaved delivery when the user leaves and comes back", () => {
    const first = render(<StockReceiptForm products={products} saveProduct={vi.fn()} />);
    pick("Tambah barang", "teh");
    first.unmount();
    render(<StockReceiptForm products={products} saveProduct={vi.fn()} />);
    expect(screen.getByLabelText("Hapus Teh Tarik")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Hapus Teh Tarik"));
  });

  it("hides prices and new products from a cashier", () => {
    role = "CASHIER";
    render(<StockReceiptForm products={products} saveProduct={vi.fn()} />);
    pick("Tambah barang", "teh");
    expect(screen.getByLabelText("Qty masuk")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Harga/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Tambah barang"));
    expect(screen.queryByText("+ Barang baru")).not.toBeInTheDocument();
  });
});
