"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/user-input";

type User = { id: string; username: string; role: "OWNER" | "CASHIER"; isActive: boolean };

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      headers: { "content-type": "application/json" },
      ...init,
    });
  } catch {
    throw new Error("Server tidak terjangkau. Kelola pengguna butuh internet.");
  }
  const body = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw new Error(body.message ?? "Permintaan gagal. Coba lagi.");
  return body;
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Permintaan gagal. Coba lagi.";
}

export function UsersScreen() {
  const [users, setUsers] = useState<User[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [newPassword, setNewPassword] = useState("");

  const load = useCallback(
    () =>
      request<{ users: User[] }>("/api/users").then(
        (body) => {
          setUsers(body.users);
          setError(null);
        },
        (err) => setError(messageOf(err)),
      ),
    [],
  );

  useEffect(() => {
    load();
  }, [load]);

  async function run(action: () => Promise<unknown>, success: string) {
    setSaving(true);
    try {
      await action();
      toast.success(success);
      await load();
      return true;
    } catch (err) {
      toast.error(messageOf(err));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    const done = await run(
      () => request("/api/users", { method: "POST", body: JSON.stringify({ username, password }) }),
      `Akun ${username} dibuat.`,
    );
    if (done) {
      setUsername("");
      setPassword("");
    }
  }

  async function handleReset(event: FormEvent) {
    event.preventDefault();
    if (!resetTarget) return;
    const done = await run(
      () =>
        request(`/api/users/${resetTarget.id}`, {
          method: "PATCH",
          body: JSON.stringify({ password: newPassword }),
        }),
      `Password ${resetTarget.username} diganti.`,
    );
    if (done) {
      setResetTarget(null);
      setNewPassword("");
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-semibold">Tambah kasir</h2>
        <form className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={handleCreate}>
          <label className="space-y-1 text-sm">
            <span>Username</span>
            <Input
              autoComplete="off"
              onChange={(event) => setUsername(event.target.value)}
              required
              value={username}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span>Password (minimal {MIN_PASSWORD_LENGTH} karakter)</span>
            <Input
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>
          <Button disabled={saving} type="submit">
            Tambah
          </Button>
        </form>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-semibold">Daftar pengguna</h2>
        {error ? (
          <p className="mt-3 text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {!users && !error ? <p className="mt-3 text-sm text-muted-foreground">Memuat pengguna...</p> : null}
        <ul className="divide-y divide-border">
          {users?.map((user) => (
            <li className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm" key={user.id}>
              <div className="flex items-center gap-2">
                <p className="font-medium">{user.username}</p>
                <Badge variant="outline">{user.role === "OWNER" ? "Owner" : "Kasir"}</Badge>
                {user.isActive ? null : <Badge variant="destructive">Nonaktif</Badge>}
              </div>
              {user.role === "CASHIER" ? (
                <div className="flex gap-2">
                  <Button
                    aria-label={`Ganti password ${user.username}`}
                    disabled={saving}
                    onClick={() => {
                      setNewPassword("");
                      setResetTarget(user);
                    }}
                    size="sm"
                    variant="outline"
                  >
                    Ganti password
                  </Button>
                  <Button
                    aria-label={`${user.isActive ? "Nonaktifkan" : "Aktifkan"} ${user.username}`}
                    disabled={saving}
                    onClick={() =>
                      run(
                        () =>
                          request(`/api/users/${user.id}`, {
                            method: "PATCH",
                            body: JSON.stringify({ isActive: !user.isActive }),
                          }),
                        `${user.username} ${user.isActive ? "dinonaktifkan" : "diaktifkan"}.`,
                      )
                    }
                    size="sm"
                    variant="outline"
                  >
                    {user.isActive ? "Nonaktifkan" : "Aktifkan"}
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <Dialog onOpenChange={(open) => !open && setResetTarget(null)} open={Boolean(resetTarget)}>
        <DialogContent showCloseButton={false}>
          <form className="grid gap-4" onSubmit={handleReset}>
            <DialogHeader>
              <DialogTitle>Ganti password {resetTarget?.username}</DialogTitle>
              <DialogDescription>
                Kasir harus login ulang dengan password baru saat perangkatnya online.
              </DialogDescription>
            </DialogHeader>
            <label className="space-y-1 text-sm">
              <span>Password baru</span>
              <Input
                autoComplete="new-password"
                autoFocus
                minLength={MIN_PASSWORD_LENGTH}
                onChange={(event) => setNewPassword(event.target.value)}
                required
                type="password"
                value={newPassword}
              />
            </label>
            <DialogFooter>
              <Button onClick={() => setResetTarget(null)} type="button" variant="outline">
                Batal
              </Button>
              <Button disabled={saving} type="submit">
                Simpan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
