const WINDOW_MS = 10 * 60 * 1_000;
const MAX_FAILURES_PER_DEVICE = 8;
// Covers an attacker who keeps changing address. High enough that a cashier who
// forgets the password never reaches it.
const MAX_FAILURES_PER_ACCOUNT = 60;

type Entry = { count: number; resetAt: number };

// Kept in memory: the app runs as one container. A restart only clears the counters.
const failures = new Map<string, Entry>();

function keysFor(username: string, address: string) {
  const name = username.toLowerCase();
  return [
    { key: `device:${name}|${address}`, max: MAX_FAILURES_PER_DEVICE },
    { key: `account:${name}`, max: MAX_FAILURES_PER_ACCOUNT },
  ];
}

export function getLoginBlockSeconds(username: string, address: string, now = Date.now()) {
  let blockedUntil = 0;
  for (const { key, max } of keysFor(username, address)) {
    const entry = failures.get(key);
    if (entry && entry.resetAt > now && entry.count >= max) {
      blockedUntil = Math.max(blockedUntil, entry.resetAt);
    }
  }
  return blockedUntil > now ? Math.ceil((blockedUntil - now) / 1_000) : 0;
}

export function recordLoginFailure(username: string, address: string, now = Date.now()) {
  for (const [key, entry] of failures) {
    if (entry.resetAt <= now) failures.delete(key);
  }
  for (const { key } of keysFor(username, address)) {
    const entry = failures.get(key);
    if (entry) entry.count += 1;
    else failures.set(key, { count: 1, resetAt: now + WINDOW_MS });
  }
}

export function clearLoginFailures(username: string, address: string) {
  for (const { key } of keysFor(username, address)) failures.delete(key);
}
