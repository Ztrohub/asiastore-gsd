import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { BASE, login, readStore, startServer, stopServer } from "./helpers";

const DAY_MS = 24 * 60 * 60 * 1_000;

type Product = {
  id_produk: string;
  nama_produk: string;
  harga_jual: number;
  harga_beli?: number | null;
  stok_saat_ini: number;
  alternate_names?: string[];
};
type Receipt = {
  id: string;
  supplier_id: string;
  payment_status: string;
  is_deleted: boolean;
  updated_at: number;
  items: Array<{ id: string; id_produk: string; qty: number; correction: number; harga_beli?: number | null }>;
};
type Sale = { id_transaksi: string };

async function readProducts(context: BrowserContext) {
  const response = await context.request.get(`${BASE}/api/inventory/products`);
  return ((await response.json()) as { products: Product[] }).products;
}

async function readReceipts(context: BrowserContext) {
  const response = await context.request.get(`${BASE}/api/inventory/stock-receipts?since=0`);
  return ((await response.json()) as { receipts: Receipt[] }).receipts;
}

async function createProduct(context: BrowserContext, name: string, stock: number) {
  const product = {
    id_produk: `p-${name}`,
    nama_produk: name,
    harga_jual: 5_000,
    harga_beli: 777,
    stok_saat_ini: stock,
    is_active: true,
    alternate_names: [`alias${name}`],
    updatedAt: Date.now(),
  };
  const response = await context.request.post(`${BASE}/api/inventory/products`, { data: { products: [product] } });
  expect(response.status(), await response.text()).toBe(200);
  return product;
}

async function waitUntilSent(page: Page) {
  await expect
    .poll(
      async () =>
        (await readStore<{ status: string; entityType: string; lastErrorReason?: string }>(page, "syncQueue"))
          .filter((row) => row.status !== "acked")
          .map((row) => `${row.entityType}:${row.status}:${row.lastErrorReason ?? ""}`),
      { timeout: 60_000 },
    )
    .toEqual([]);
}

test.beforeEach(startServer);
test.afterEach(stopServer);

test("owner records, edits and deletes a delivery, starting offline", async ({ page, context }) => {
  const run = Date.now();
  const name = `Buku${run}`;
  await login(page);
  await createProduct(context, name, -5);
  await page.goto("/app/pos");
  await page.getByLabel("Cari produk").fill(`alias${name}`);
  await expect(page.getByTestId("product-row-0")).toContainText(`Nama lain: alias${name}`);
  await page.goto("/app/barang-masuk");
  await page.waitForLoadState("networkidle");

  await stopServer();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Catat barang masuk" }).click();
  await page.getByLabel("Supplier", { exact: true }).fill(`Supplier ${run}`);
  await page.keyboard.press("Enter");
  await page.getByLabel("Nomor telepon").fill("0812");
  await page.keyboard.press("Enter");
  await expect(page.getByText(`Dipilih: Supplier ${run}, 0812`)).toBeVisible();

  await page.getByLabel("Tambah barang").fill(`alias${name}`);
  await expect(page.getByRole("option").first()).toContainText(name);
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Qty masuk")).toBeFocused();
  await page.keyboard.type("10");
  await page.keyboard.press("Enter");
  await page.keyboard.type("3000");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+A");
  await page.keyboard.type("6000");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Tambah barang")).toBeFocused();

  // A product that does not exist yet, registered without leaving the form.
  await page.keyboard.type(`Baru ${run}`);
  await page.getByRole("option", { name: /Daftarkan barang/ }).click();
  const productDialog = page.getByRole("dialog", { name: "Tambah Produk" });
  await expect(productDialog.getByLabel("Nama produk", { exact: true })).toHaveValue(`Baru ${run}`);
  await productDialog.getByLabel("Harga jual unit kecil").fill("2000");
  await productDialog.getByRole("button", { name: /^Simpan/ }).click();
  await expect(productDialog).toHaveCount(0);
  await page.getByLabel("Qty masuk").nth(1).fill("4");
  await page.screenshot({ path: "test-results/receipt-form.png", fullPage: true });
  await page.getByRole("button", { name: "Simpan Barang Masuk" }).click();

  const card = page.getByRole("listitem").filter({ hasText: `Supplier ${run}` }).first();
  await expect(card).toContainText("Belum lunas");
  await expect(card).toContainText(/Total Rp\s*30\.000 \(1 barang belum ada harga beli\)/);

  await startServer();
  await context.setOffline(false);
  await waitUntilSent(page);
  const find = async (text: string) => (await readProducts(context)).find((row) => row.nama_produk === text)!;
  expect(await find(name)).toMatchObject({ stok_saat_ini: 10, harga_jual: 6_000, harga_beli: 3_000 });
  expect(await find(`Baru ${run}`)).toMatchObject({ stok_saat_ini: 4 });

  await card.getByRole("button", { name: "Lunasi" }).click();
  await expect(card).toContainText("Lunas");
  await card.getByRole("button", { name: "Ubah" }).click();
  await page.getByLabel("Qty masuk").first().fill("12,5");
  await page.getByRole("button", { name: "Simpan Perubahan" }).click();
  await waitUntilSent(page);
  expect((await find(name)).stok_saat_ini).toBe(12.5);
  const saved = (await readReceipts(context)).find((row) => row.items.some((item) => item.id_produk === `p-${name}`))!;
  expect(saved.payment_status).toBe("PAID");
  await card.getByRole("button", { name: "Batalkan lunas" }).click();
  await expect(card).toContainText("Belum lunas");
  await card.getByRole("button", { name: "Detail" }).click();
  await page.screenshot({ path: "test-results/receipt-history.png", fullPage: true });

  // Sold in between: 12.5 - 2.5 = 10. Deleting takes back 12.5 + 5.
  const sold = await context.request.post(`${BASE}/api/sync/inventory-deltas`, {
    data: {
      events: [
        {
          id_queue: `sold-${run}`,
          id_transaksi: `sold-${run}`,
          id_produk: `p-${name}`,
          id_user: "test",
          jenis_mutasi: "SALES_OUT",
          unit_mutasi: "SMALL",
          delta_qty: -2.5,
          logical_clock: 1,
          received_seq: 1,
          client_timestamp: Date.now(),
        },
      ],
    },
  });
  expect((await sold.json()).results[0].status).toBe("acked");
  await card.getByRole("button", { name: "Hapus" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Hapus" }).click();
  await expect(card).toHaveCount(0);
  await waitUntilSent(page);
  expect((await find(name)).stok_saat_ini).toBe(-7.5);
  expect((await find(`Baru ${run}`)).stok_saat_ini).toBe(0);
});

test("cashier edits a delivery without seeing or losing its purchase price", async ({ page, context, browser }) => {
  const run = Date.now();
  const name = `Pena${run}`;
  await login(page);
  const product = await createProduct(context, name, 1);
  const supplier = { id: `s-${run}`, name: `Grosir ${run}`, updated_at: run };
  await context.request.post(`${BASE}/api/inventory/suppliers`, { data: { supplier } });
  const receipt = {
    id: `r-${run}`,
    supplier_id: supplier.id,
    supplier_name: supplier.name,
    received_date: new Date(run + 7 * 3_600_000).toISOString().slice(0, 10),
    is_deleted: false,
    created_by_user_id: "owner",
    created_by_username: "owner",
    created_at: run,
    updated_at: run,
    items: [
      { id: `i-${run}`, id_produk: product.id_produk, nama_produk: name, unit: "SMALL", unit_label: "pcs", qty: 5, correction: 0 },
    ],
  };
  // The same version arriving several times at once must move stock once.
  const url = `${BASE}/api/inventory/stock-receipts`;
  const sent = await Promise.all([1, 2, 3].map(() => context.request.post(url, { data: { receipt } })));
  expect(sent.some((response) => response.ok())).toBe(true);
  expect((await context.request.post(url, { data: { receipt } })).ok()).toBe(true);
  // An older version from another device is ignored.
  const outdated = { ...receipt, updated_at: run - 1, items: [{ ...receipt.items[0], qty: 99 }] };
  expect((await context.request.post(url, { data: { receipt: outdated } })).ok()).toBe(true);
  expect((await readProducts(context)).find((row) => row.nama_produk === name)!.stok_saat_ini).toBe(6);
  const finance = { id: receipt.id, payment_status: "PAID", updated_at: run, prices: [{ item_id: `i-${run}`, harga_beli: 1_234 }] };
  expect((await context.request.post(`${url}/finance`, { data: { finance } })).status()).toBe(200);

  const cashier = await browser.newContext({ baseURL: BASE });
  const till = await cashier.newPage();
  await login(till, "cashier");
  const seen = (await readReceipts(cashier)).find((row) => row.id === receipt.id)!;
  expect(seen.items[0]).not.toHaveProperty("harga_beli");
  expect((await readProducts(cashier)).every((row) => row.harga_beli === undefined)).toBe(true);
  expect((await cashier.request.post(`${url}/finance`, { data: { finance } })).status()).toBe(403);

  await till.goto("/app/barang-masuk");
  const list = till.getByRole("main").getByRole("listitem");
  const cards = list.filter({ hasText: supplier.name });
  await expect(cards).toHaveCount(1);
  const filter = till.getByLabel("Filter supplier");
  // Part of the name in another case is enough, and only this supplier is left.
  await filter.fill(`osir ${run}`);
  await expect(till.getByRole("option")).toHaveText([supplier.name]);
  await till.keyboard.press("Enter");
  await expect(filter).toHaveValue(supplier.name);
  await expect(list).toHaveCount(1);
  // Text that matches nothing is dropped again; clearing the box shows every supplier.
  await filter.fill("tidak ada");
  await expect(till.getByText("Supplier tidak ditemukan.")).toBeVisible();
  await filter.blur();
  await expect(filter).toHaveValue(supplier.name);
  await filter.fill("");
  await filter.blur();
  await expect(till.getByRole("button", { name: "Daftar supplier" })).toBeVisible();
  await expect(filter).toHaveValue("");
  await expect(cards).toHaveCount(1);
  await expect(till.getByRole("button", { name: /Lunasi|Batalkan lunas/ })).toHaveCount(0);
  await expect(cards).not.toContainText("Total");
  await cards.getByRole("button", { name: "Ubah" }).click();
  await expect(till.getByLabel("Qty masuk")).toHaveValue("5");
  await expect(till.getByLabel(/Harga/)).toHaveCount(0);
  await till.getByLabel("Qty masuk").fill("7");
  await till.getByRole("button", { name: "Simpan Perubahan" }).click();
  await waitUntilSent(till);

  // The owner logs in on the cashier's device and gets the prices the cashier never had.
  await till.getByRole("button", { name: "Keluar" }).click();
  await expect(till.getByLabel("Password")).toBeVisible();
  await login(till);
  await till.goto("/app/inventory");
  await expect
    .poll(async () => {
      const products = await readStore<Product>(till, "products");
      const receipts = await readStore<Receipt>(till, "stockReceipts");
      return [
        products.find((row) => row.nama_produk === name)?.harga_beli,
        receipts.find((row) => row.id === receipt.id)?.items[0].harga_beli,
      ];
    })
    .toEqual([777, 1_234]);
  await cashier.close();

  const after = (await readReceipts(context)).find((row) => row.id === receipt.id)!;
  expect(after).toMatchObject({ payment_status: "PAID", items: [{ qty: 7, harga_beli: 1_234 }] });
  expect((await readProducts(context)).find((row) => row.nama_produk === name)!.stok_saat_ini).toBe(8);
});

test("old sales leave the device but stay readable from the server", async ({ page, context }) => {
  const run = Date.now();
  await login(page);
  await page.waitForLoadState("networkidle");
  const sale = (id: string, time: number) => ({
    id_transaksi: id,
    short_id: id.toUpperCase(),
    kasir_user_id: "u",
    kasir_username: "kasir",
    payment_method: "cash",
    subtotal_amount: 1_000,
    item_discount: 0,
    order_discount: 0,
    total_amount: 1_000,
    counts_for_cash: true,
    is_deleted: false,
    client_timestamp: time,
    createdAt: time,
    lines: [{ id_produk: "x", nama_produk: "Barang Lama", unit_price: 1_000, qty: 1, unit_mutasi: "SMALL", unit_label: "pcs", line_discount: 0, line_total: 1_000 }],
  });
  const old = run - 2_000 * DAY_MS;
  const stored = sale(`lama-${run}`, old);
  const onlyHere = sale(`belum-${run}`, old + 1);
  const recent = sale(`baru-${run}`, run);
  const posted = await context.request.post(`${BASE}/api/sync/pos-transactions`, { data: { transactions: [stored, recent] } });
  expect(posted.ok()).toBe(true);

  // As on a device that kept everything: the sales are local and today's cleanup is due.
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("asiatek-pos-local-db");
        open.onsuccess = () => {
          const trx = open.result.transaction(["posTransactions", "appMeta"], "readwrite");
          rows.forEach((row) => trx.objectStore("posTransactions").put(row));
          trx.objectStore("appMeta").delete("local_history_last_purge");
          trx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          trx.onerror = () => reject(trx.error);
        };
      }),
    [stored, onlyHere, recent],
  );
  await page.reload();
  const localIds = async () =>
    (await readStore<Sale>(page, "posTransactions")).map((row) => row.id_transaksi).filter((id) => id.endsWith(String(run)));
  // The one the server does not have must never be removed.
  await expect.poll(async () => (await localIds()).sort()).toEqual([recent.id_transaksi, onlyHere.id_transaksi].sort());

  const date = new Date(old + 7 * 3_600_000).toISOString().slice(0, 10);
  await page.goto("/app/transaksi");
  await page.getByLabel("Tanggal mulai").fill(date);
  await page.getByLabel("Tanggal akhir").fill(date);
  await expect(page.getByText(stored.short_id, { exact: true })).toBeVisible();

  await stopServer();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Muat ulang transaksi" }).click();
  await expect(page.getByText(/hanya menyimpan transaksi 90 hari terakhir/)).toBeVisible();
});
