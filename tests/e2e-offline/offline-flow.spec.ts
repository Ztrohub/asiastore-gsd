import { expect, test, type BrowserContext } from "@playwright/test";
import { BASE, login, readStore, startServer, stopServer } from "./helpers";

const PRODUCT = "Produk Contoh";

type ServerProduct = Record<string, unknown> & { stok_saat_ini: number; harga_jual: number };

async function readServerProduct(context: BrowserContext) {
  const response = await context.request.get(`${BASE}/api/inventory/products`);
  const body = (await response.json()) as { products: ServerProduct[] };
  return body.products.find((product) => product.nama_produk === PRODUCT)!;
}

test.beforeEach(startServer);
test.afterEach(stopServer);

// The service worker is installed while logged out, so the /app pages are filled in later.
test("sells and edits a product without a server, then syncs once", async ({ page, context }) => {
  await login(page);
  await page.goto("/app/pos");
  await expect(page.getByTestId("product-row-0")).toBeVisible();
  // Pages that are never opened online in this test must still work offline.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const wanted = ["/app/inventory", "/app/transaksi", "/app/kas"];
        const found = await Promise.all(wanted.map((url) => caches.match(url)));
        return found.every(Boolean) && navigator.serviceWorker.controller !== null;
      }),
    )
    .toBe(true);
  const before = await readServerProduct(context);

  await stopServer();
  await context.setOffline(true);

  await page.reload();
  await expect(page.getByTestId("product-row-0")).toBeVisible();
  await page.keyboard.type("contoh");
  await page.keyboard.press("Enter");
  // Enter comes right after typing: it must open what was typed, not the first of the old list.
  await expect(page.getByRole("dialog", { name: "Qty Item" })).toContainText(PRODUCT);
  await page.keyboard.type("2");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("cart-row-0")).toBeVisible();
  await page.keyboard.press("F8");
  await expect(page.getByLabel("Uang diterima")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Cetak struk?")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  // Letters typed right after the prompt closes must all arrive.
  await page.keyboard.type("contoh");
  await expect(page.getByLabel("Cari produk")).toHaveValue("contoh");

  const sales = await readStore<{ client_timestamp: number; lines: { qty: number }[] }>(page, "posTransactions");
  const { qty } = sales.sort((a, b) => b.client_timestamp - a.client_timestamp)[0].lines[0];
  expect(qty).toBe(2);
  const newPrice = before.harga_jual + 500;

  await page.goto("/app/inventory");
  await page.getByRole("row").filter({ hasText: PRODUCT }).getByRole("button", { name: "Edit" }).click();
  await page.locator("#harga-produk").fill(String(newPrice));
  await page.getByRole("dialog").getByRole("button", { name: /^Simpan/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto("/app/kas");
  await expect(page.getByRole("heading", { name: "Kas", exact: true })).toBeVisible();
  // Left open by an earlier run that stopped halfway.
  while ((await page.getByText("Kas sedang terbuka").count()) > 0) {
    await page.getByLabel("Uang di laci sekarang").first().fill("0");
    await page.getByRole("button", { name: "Tutup kas" }).first().click();
    await page.waitForTimeout(500);
  }
  await page.getByLabel("Modal awal di laci").fill("100000");
  await page.getByRole("button", { name: "Buka kas" }).click();
  await expect(page.getByText("Kas sedang terbuka")).toBeVisible();
  await page.getByLabel("Uang di laci sekarang").fill("90000");
  await expect(page.getByText(/^Selisih: -Rp\s*10\.000$/)).toBeVisible();
  await page.getByRole("button", { name: "Tutup kas" }).click();
  await expect(page.getByLabel("Modal awal di laci")).toBeVisible();

  await page.goto("/app/transaksi");
  await expect(page.getByRole("button", { name: /^Edit transaksi/ }).first()).toBeVisible();

  await startServer();
  await context.setOffline(false);
  await expect
    .poll(
      async () =>
        (await readStore<{ status: string; entityType: string; lastError?: string }>(page, "syncQueue"))
          .filter((row) => row.status !== "acked")
          .map((row) => `${row.entityType}:${row.status}:${row.lastError ?? ""}`),
      { timeout: 45_000 },
    )
    .toEqual([]);

  const after = await readServerProduct(context);
  expect(after.harga_jual).toBe(newPrice);
  expect(after.stok_saat_ini).toBe(before.stok_saat_ini - qty);

  const cash = await context.request.get(`${BASE}/api/sync/cash-sessions`);
  expect((await cash.json()).sessions[0]).toMatchObject({
    opening_cash: 100_000,
    expected_cash: 100_000,
    counted_cash: 90_000,
  });
});

test("keeps data and unsent sales from the previous app version", async ({ page, context }) => {
  await login(page);
  const product = await readServerProduct(context);
  const saleId = `old-${Date.now()}`;
  const eventId = `${saleId}-event`;

  // Rebuild the local database as version 8 left it, with work that was not sent yet.
  await page.route("**/blank", (route) => route.fulfill({ contentType: "text/html", body: "<p>blank</p>" }));
  await page.goto("/blank");
  await page.evaluate(
    async ({ product, saleId, eventId }) => {
      await new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase("asiatek-pos-local-db");
        request.onsuccess = resolve;
        request.onerror = reject;
      });
      const now = Date.now();
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("asiatek-pos-local-db", 80);
        request.onerror = () => reject(request.error);
        request.onupgradeneeded = () => {
          const schema: Record<string, [string, string[]]> = {
            credentialCache: ["username", ["userId", "updatedAt", "passwordVersion", "role"]],
            localSessions: ["key", ["username", "lastActivityAt", "mustReloginAt"]],
            syncQueue: ["++id", ["status", "attemptCount", "nextRetryAt", "entityType", "entityId", "createdAt"]],
            appMeta: ["key", []],
            inventoryMutationEvents: [
              "id_queue",
              ["id_transaksi", "id_produk", "id_user", "jenis_mutasi", "unit_mutasi", "client_timestamp", "logical_clock"],
            ],
            products: [
              "id_produk",
              ["nama_produk", "sku", "product_kind", "harga_jual", "harga_jual_unit_besar", "stok_saat_ini", "stok_unit_besar_saat_ini", "is_active", "updatedAt"],
            ],
            posTransactions: [
              "id_transaksi",
              ["short_id", "payment_method", "counts_for_cash", "is_deleted", "client_timestamp", "createdAt"],
            ],
          };
          for (const [name, [key, indexes]] of Object.entries(schema)) {
            const store = request.result.createObjectStore(
              name,
              key === "++id" ? { keyPath: "id", autoIncrement: true } : { keyPath: key },
            );
            for (const index of indexes) store.createIndex(index, index);
          }
        };
        request.onsuccess = () => {
          const db = request.result;
          const names = ["syncQueue", "posTransactions", "inventoryMutationEvents"];
          const trx = db.transaction(names, "readwrite");
          const sale = {
            id_transaksi: saleId,
            short_id: saleId.toUpperCase(),
            kasir_user_id: "previous-user",
            kasir_username: "kasir-lama",
            payment_method: "cash",
            subtotal_amount: 45_000,
            item_discount: 0,
            order_discount: 0,
            total_amount: 45_000,
            amount_received: 50_000,
            change_amount: 5_000,
            counts_for_cash: true,
            is_deleted: false,
            client_timestamp: now,
            createdAt: now,
            lines: [
              {
                id_produk: product.id_produk,
                nama_produk: product.nama_produk,
                unit_price: 15_000,
                qty: 3,
                unit_mutasi: "SMALL",
                unit_label: "pcs",
                line_discount: 0,
                line_total: 45_000,
              },
            ],
          };
          const event = {
            id_queue: eventId,
            id_transaksi: saleId,
            id_produk: product.id_produk,
            delta_qty: -3,
            jenis_mutasi: "SALES_OUT",
            unit_mutasi: "SMALL",
            client_timestamp: now,
            logical_clock: 1,
            id_user: "previous-user",
          };
          trx.objectStore("posTransactions").put(sale);
          trx.objectStore("inventoryMutationEvents").put(event);
          for (const [entityType, entityId, payload] of [
            ["inventory_mutation", eventId, event],
            ["pos_transaction", saleId, sale],
          ] as const) {
            trx.objectStore("syncQueue").add({
              status: "pending",
              attemptCount: 0,
              nextRetryAt: 0,
              entityType,
              entityId,
              deltaPayload: JSON.stringify(payload),
              allowNegativeStock: true,
              createdAt: now,
            });
          }
          trx.oncomplete = () => {
            db.close();
            resolve();
          };
          trx.onerror = () => reject(trx.error);
        };
      });
    },
    { product: { id_produk: product.id_produk, nama_produk: product.nama_produk }, saleId, eventId },
  );

  await page.goto("/app/transaksi");
  await expect(page.getByText(saleId.toUpperCase(), { exact: true })).toBeVisible();
  await expect
    .poll(
      async () =>
        (await readStore<{ status: string; lastError?: string }>(page, "syncQueue")).map(
          (row) => `${row.status}:${row.lastError ?? ""}`,
        ),
      { timeout: 45_000 },
    )
    .toEqual(["acked:", "acked:"]);
  expect((await readServerProduct(context)).stok_saat_ini).toBe(product.stok_saat_ini - 3);

  // A product edit queued by the previous version has no stock_mode and sends the stock itself.
  // Like that version, start from the local record and leave package_items out.
  await page.goto("/app/pos");
  await expect(page.getByTestId("product-row-0")).toBeVisible();
  const readLocal = async () =>
    (await readStore<Record<string, unknown>>(page, "products")).find((row) => row.id_produk === product.id_produk);
  // Other products may show first: this one is downloaded after its queued sale is sent.
  await expect.poll(readLocal).toBeDefined();
  const local = await readLocal();
  const legacy = { ...local, package_items: undefined, stok_saat_ini: 40, updatedAt: Date.now() + 1_000 };
  const response = await context.request.post(`${BASE}/api/inventory/products`, { data: { products: [legacy] } });
  expect(response.status(), await response.text()).toBe(200);
  expect((await readServerProduct(context)).stok_saat_ini).toBe(40);
});

test("cashiers cannot change products or accounts, and failed logins are limited", async ({ page, context }) => {
  await login(page, "cashier");
  const product = await readServerProduct(context);
  const edit = await context.request.post(`${BASE}/api/inventory/products`, { data: { products: [product] } });
  expect(edit.status()).toBe(403);
  expect((await context.request.get(`${BASE}/api/users`)).status()).toBe(403);

  await page.goto("/app/inventory");
  await expect(page.getByText(PRODUCT).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Tambah Produk" })).toHaveCount(0);
  await page.goto("/app/pengguna");
  await page.waitForURL("**/app");

  const statuses: number[] = [];
  for (let attempt = 0; attempt < 9; attempt += 1) {
    const response = await context.request.post(`${BASE}/api/auth/login`, {
      data: { username: "nobody", password: "wrong-password" },
    });
    statuses.push(response.status());
  }
  expect(statuses).toEqual([...Array(8).fill(401), 429]);
});

test("logs out from the sidebar on any page, also without a server", async ({ page, context }) => {
  await login(page, "cashier");
  await page.goto("/app/pos");
  await expect(page.getByTestId("product-row-0")).toBeVisible();
  const footer = page.getByTestId("app-shell-sidebar").locator("[data-slot='sidebar-footer']");
  await expect(footer.getByText("cashier")).toBeVisible();
  await footer.getByRole("button", { name: "Keluar" }).click();
  await expect(page.getByLabel("Password")).toBeVisible();
  expect((await context.request.get(`${BASE}/api/sync/cash-sessions`)).status()).toBe(401);

  await login(page, "cashier");
  await page.goto("/app/pos");
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        return registration?.active?.state === "activated" && Boolean(await caches.match("/login"));
      }),
    )
    .toBe(true);
  await stopServer();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(page.getByLabel("Password")).toBeVisible();
  expect(await readStore(page, "localSessions")).toEqual([]);
});

test("owner manages cashier accounts", async ({ page, context, browser }) => {
  await login(page);
  const username = `kasir${Date.now()}`;
  await page.goto("/app/pengguna");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel(/^Password/).fill("password-awal");
  await page.getByRole("button", { name: "Tambah" }).click();
  await expect(page.getByRole("button", { name: `Ganti password ${username}` })).toBeVisible();

  const cashier = await browser.newContext({ baseURL: BASE });
  const signIn = (password: string) =>
    cashier.request.post("/api/auth/login", { data: { username, password } }).then((response) => response.status());
  expect(await signIn("password-awal")).toBe(200);

  await page.getByRole("button", { name: `Ganti password ${username}` }).click();
  await page.getByLabel("Password baru").fill("password-baru");
  await page.getByRole("button", { name: "Simpan" }).click();
  await expect(page.getByText(`Password ${username} diganti.`)).toBeVisible();
  // The old session ends and only the new password works.
  expect((await cashier.request.get("/api/sync/cash-sessions")).status()).toBe(401);
  expect(await signIn("password-awal")).toBe(401);
  expect(await signIn("password-baru")).toBe(200);

  await page.getByRole("button", { name: `Nonaktifkan ${username}` }).click();
  await expect(page.getByRole("button", { name: `Aktifkan ${username}` })).toBeVisible();
  expect(await signIn("password-baru")).toBe(401);
  await cashier.close();

  const users = (await (await context.request.get(`${BASE}/api/users`)).json()).users;
  const owner = users.find((user: { role: string }) => user.role === "OWNER");
  const change = await context.request.patch(`${BASE}/api/users/${owner.id}`, { data: { isActive: false } });
  expect(change.status()).toBe(403);
});
