import { spawn, type ChildProcess } from "node:child_process";
import { expect, type Page } from "@playwright/test";

export const BASE = "http://localhost:4174";
let server: ChildProcess | null = null;

export async function startServer() {
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "4174"], {
    stdio: "ignore",
  });
  await expect
    .poll(() => fetch(`${BASE}/login`).then((response) => response.status, () => 0), { timeout: 30_000 })
    .toBe(200);
}

export async function stopServer() {
  if (!server) return;
  const stopped = new Promise((resolve) => server!.once("exit", resolve));
  server.kill();
  await stopped;
  server = null;
}

export async function login(page: Page, username = "owner") {
  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(`${username}12345`);
  await page.getByRole("button", { name: "Masuk" }).click();
  await page.waitForURL("**/app");
}

export function readStore<T>(page: Page, store: string) {
  return page.evaluate(
    (name) =>
      new Promise<T[]>((resolve, reject) => {
        const open = indexedDB.open("asiatek-pos-local-db");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction(name).objectStore(name).getAll();
          all.onsuccess = () => {
            open.result.close();
            resolve(all.result as T[]);
          };
        };
      }),
    store,
  );
}
