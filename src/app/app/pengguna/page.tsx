import { redirect } from "next/navigation";
import { UsersScreen } from "@/features/users/components/users-screen";
import { authorizeSession } from "@/lib/auth/authorize";

export default async function UsersPage() {
  const session = await authorizeSession();
  if (!session) redirect("/login");
  if (session.role !== "OWNER") redirect("/app");

  return (
    <main className="space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Pengguna</h1>
        <p className="text-sm text-muted-foreground">
          Tambah kasir, ganti password, atau nonaktifkan akun. Halaman ini butuh internet.
        </p>
      </header>
      <UsersScreen />
    </main>
  );
}
