import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LogoutIntentFlusher } from "@/components/auth/logout-intent-flusher";
import { LogoutButton } from "@/components/auth/logout-button";
import { DashboardOverview } from "@/features/dashboard/components/dashboard-overview";
import { formatJakartaDateTime } from "@/features/format/datetime";
import { decodeSession, SESSION_COOKIE_NAME } from "@/lib/auth/server-session";
import { prisma } from "@/lib/db/prisma";

export default async function AppShellPage() {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const session = token ? decodeSession(token) : null;

  if (!session) {
    redirect("/");
  }

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      username: true,
      role: true,
      isActive: true,
      passwordVersion: true,
    },
  });

  if (
    !user ||
    !user.isActive ||
    user.passwordVersion !== session.passwordVersion ||
    user.role !== session.role ||
    user.username !== session.username
  ) {
    redirect("/");
  }

  return (
    <main className="flex w-full flex-1 flex-col gap-6 py-2 xl:gap-8" data-testid="app-main-content">
      <LogoutIntentFlusher />
      <section className="grid gap-4 rounded-xl border border-border bg-card p-6 shadow-sm md:grid-cols-[1fr_auto] md:items-center">
        <div>
          <p className="text-sm text-muted-foreground">Status sesi</p>
          <h1 className="mt-1 text-2xl font-semibold">Selamat datang, {user.username}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Role: <span className="font-medium">{user.role}</span> | Login terakhir:{" "}
            {formatJakartaDateTime(new Date(session.issuedAt))}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <LogoutButton />
        </div>
      </section>

      <DashboardOverview showSalesSummary={user.role === "OWNER"} />
    </main>
  );
}
