import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { BASE, login, readStore, startServer, stopServer } from "./helpers";

type Stock = { id_produk: string; stok_saat_ini: number; stok_unit_besar_saat_ini: number };

test.beforeEach(startServer);
test.afterEach(stopServer);

// 1 dus is 15 pcs. Half a pcs has its own price.
async function setup(page: Page, context: BrowserContext, dus: number, pcs: number) {
  const run = Date.now();
  const id = `p-dus-${run}`;
  const name = `Dusan${run}`;
  await login(page);
  const created = await context.request.post(`${BASE}/api/inventory/products`, {
    data: {
      products: [
        {
          id_produk: id,
          nama_produk: name,
          harga_jual: 1_000,
          harga_jual_unit_besar: 14_000,
          stok_saat_ini: pcs,
          stok_unit_besar_saat_ini: dus,
          special_prices: [{ unit_mutasi: "SMALL", qty_tenths: 5, harga: 700 }],
          unit_small_name: "pcs",
          unit_large_name: "dus",
          unit_large_to_small: 15,
          allow_sell_in_small: true,
          allow_sell_in_large: true,
          is_active: true,
          updatedAt: run,
        },
      ],
    },
  });
  expect(created.status(), await created.text()).toBe(200);

  const pick = (rows: Stock[]) => {
    const row = rows.find((item) => item.id_produk === id);
    return row && { dus: row.stok_unit_besar_saat_ini, pcs: row.stok_saat_ini };
  };
  const local = async () => pick(await readStore<Stock>(page, "products"));
  const server = async () => {
    const response = await context.request.get(`${BASE}/api/inventory/products`);
    return pick(((await response.json()) as { products: Stock[] }).products);
  };
  const waitUntilSent = () =>
    expect
      .poll(
        async () =>
          (await readStore<{ status: string }>(page, "syncQueue")).filter((row) => row.status !== "acked").length,
        { timeout: 60_000 },
      )
      .toBe(0);

  await page.goto("/app/pos");
  await expect.poll(local).toEqual({ dus, pcs });
  return { name, local, server, waitUntilSent };
}

async function addToCart(page: Page, name: string, qty: string, unit: "pcs" | "dus" = "pcs") {
  await page.getByLabel("Cari produk").fill(name);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Qty Item" });
  await expect(dialog).toContainText(name);
  if (unit === "dus") await page.keyboard.press("ArrowRight");
  await page.keyboard.type(qty);
  await expect(dialog.getByTestId("qty-stock-warning")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
}

async function payCash(page: Page) {
  await page.keyboard.press("F8");
  await expect(page.getByRole("dialog", { name: "Pembayaran Tunai" })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Lewati" }).click();
}

test("decimal, special-price and dus sales change stock only at checkout", async ({ page, context }) => {
  const { name, local, server, waitUntilSent } = await setup(page, context, 5, 1);
  type Sale = { total_amount: number; client_timestamp: number; lines: Array<{ qty: number; unit_mutasi: string; line_total: number }> };
  const lastSale = async () =>
    (await readStore<Sale>(page, "posTransactions")).sort((a, b) => b.client_timestamp - a.client_timestamp)[0];

  // 1.5 pcs: 1 x 1.000 + the special price for 0.5. Needs a dus: 1 + 15 - 1.5.
  await addToCart(page, name, "1,5");
  await addToCart(page, name, "2", "dus");
  await page.keyboard.press("F8");
  await expect(page.getByRole("dialog", { name: "Pembayaran Tunai" })).toBeVisible();
  expect(await local()).toEqual({ dus: 5, pcs: 1 });
  await page.keyboard.press("Escape");
  await payCash(page);
  await expect.poll(local).toEqual({ dus: 2, pcs: 14.5 });
  const mixed = await lastSale();
  expect(mixed.total_amount).toBe(1_700 + 28_000);
  expect(mixed.lines.map((line) => [line.qty, line.unit_mutasi, line.line_total])).toEqual([
    [1.5, "SMALL", 1_700],
    [2, "LARGE", 28_000],
  ]);
  await waitUntilSent();
  expect(await server()).toEqual({ dus: 2, pcs: 14.5 });

  // Only the special qty.
  await addToCart(page, name, "0.5");
  await payCash(page);
  await expect.poll(local).toEqual({ dus: 2, pcs: 14 });
  expect((await lastSale()).total_amount).toBe(700);

  // A decimal without a special price of its own: 0.5 special + 0.3 x 1.000.
  await addToCart(page, name, "0,8");
  await payCash(page);
  await expect.poll(local).toEqual({ dus: 2, pcs: 13.2 });
  expect((await lastSale()).total_amount).toBe(1_000);

  await waitUntilSent();
  expect(await server()).toEqual({ dus: 2, pcs: 13.2 });
  await page.reload();
  await expect.poll(local).toEqual({ dus: 2, pcs: 13.2 });
});

test("a sale in pcs opens a dus, offline and on the server", async ({ page, context }) => {
  const { name, local, server, waitUntilSent } = await setup(page, context, 3, 1);
  await page.goto("/app/transaksi");
  await page.waitForLoadState("networkidle");
  await page.goto("/app/pos");
  await page.waitForLoadState("networkidle");

  await stopServer();
  await context.setOffline(true);
  await addToCart(page, name, "2");
  await payCash(page);
  await expect.poll(local).toEqual({ dus: 2, pcs: 14 });

  await startServer();
  await context.setOffline(false);
  await waitUntilSent();
  expect(await server()).toEqual({ dus: 2, pcs: 14 });
  await page.reload();
  await expect.poll(local).toEqual({ dus: 2, pcs: 14 });

  // Selling 16 more by editing the sale: 14 is not enough, so another dus is opened.
  await page.goto("/app/transaksi");
  await page.getByRole("button", { name: /^Edit transaksi / }).first().click();
  const dialog = page.getByRole("dialog", { name: /^Edit transaksi/ });
  await expect(dialog).toContainText(name);
  await dialog.getByRole("button", { name: "Edit item" }).click();
  await page.getByLabel("Qty Item Keranjang").fill("18");
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Simpan perubahan" }).click();
  await page
    .getByRole("dialog", { name: "Simpan perubahan transaksi?" })
    .getByRole("button", { name: "Simpan" })
    .click();
  await expect.poll(local).toEqual({ dus: 1, pcs: 13 });
  await waitUntilSent();
  expect(await server()).toEqual({ dus: 1, pcs: 13 });

  // Deleting the sale returns all 18 pcs. The opened dus stay open; the total is 46 pcs again.
  await dialog.getByRole("button", { name: "Hapus transaksi" }).click();
  await page
    .getByRole("dialog", { name: "Hapus transaksi?" })
    .getByRole("button", { name: "Hapus transaksi" })
    .click();
  await expect.poll(local).toEqual({ dus: 1, pcs: 31 });
  await waitUntilSent();
  expect(await server()).toEqual({ dus: 1, pcs: 31 });
});
