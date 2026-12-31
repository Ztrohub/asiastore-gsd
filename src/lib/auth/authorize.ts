import { cookies } from "next/headers";
import { decodeSession, SESSION_COOKIE_NAME, type SessionPayload } from "@/lib/auth/server-session";
import { prisma } from "@/lib/db/prisma";

// Returns the session only while the account behind it is still active and unchanged.
export async function authorizeSession(): Promise<SessionPayload | null> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const session = token ? decodeSession(token) : null;
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, isActive: true, role: true, passwordVersion: true },
  });
  if (!user || !user.isActive) return null;
  if (user.passwordVersion !== session.passwordVersion || user.role !== session.role) return null;
  return session;
}
