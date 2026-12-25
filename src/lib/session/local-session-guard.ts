export type ServerSessionUser = {
  userId: string;
  username: string;
  role: "OWNER" | "CASHIER";
  passwordVersion: number;
};

export type LocalSessionAction = "keep" | "restore" | "relogin";

// Device-side check for /app pages.
// - A local session exists: keep the user where they are, even when offline.
// - No local session but the server confirms a valid login: rebuild the local
//   session from it, so the user does not have to log in again.
// - No local session and no server confirmation (offline or expired): send the
//   user to /login. Offline, the login page verifies against the device cache.
export function decideLocalSessionAction(input: {
  hasLocalSession: boolean;
  serverUser: ServerSessionUser | null;
}): LocalSessionAction {
  if (input.hasLocalSession) {
    return "keep";
  }
  if (input.serverUser) {
    return "restore";
  }
  return "relogin";
}
