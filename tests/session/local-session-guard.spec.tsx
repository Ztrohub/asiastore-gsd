import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { decideLocalSessionAction } from "@/lib/session/local-session-guard";

const localSessionsGet = vi.fn();
const localSessionsPut = vi.fn();

vi.mock("@/lib/offline/db", () => ({
  offlineDb: {
    localSessions: { get: localSessionsGet, put: localSessionsPut, delete: vi.fn() },
  },
}));

const serverUser = {
  userId: "u1",
  username: "kasir1",
  role: "CASHIER" as const,
  passwordVersion: 2,
};

describe("decideLocalSessionAction", () => {
  it("keeps the user when a local session exists, even with no server answer", () => {
    expect(decideLocalSessionAction({ hasLocalSession: true, serverUser: null })).toBe("keep");
  });

  it("restores the local session when the server confirms the login", () => {
    expect(decideLocalSessionAction({ hasLocalSession: false, serverUser })).toBe("restore");
  });

  it("sends to login when there is no local session and no server confirmation", () => {
    expect(decideLocalSessionAction({ hasLocalSession: false, serverUser: null })).toBe("relogin");
  });
});

describe("LocalSessionGuard", () => {
  const assign = vi.fn();
  const originalLocation = window.location;

  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, assign },
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
    vi.unstubAllGlobals();
  });

  async function mountGuard() {
    const { LocalSessionGuard } = await import("@/features/pwa/local-session-guard");
    return render(<LocalSessionGuard />);
  }

  it("does nothing offline when a local session exists", async () => {
    localSessionsGet.mockResolvedValue({ key: "active", userId: "u1" });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });

    await mountGuard();
    await waitFor(() => expect(localSessionsGet).toHaveBeenCalled());

    expect(fetchMock).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it("sends to login when offline and the device has no session", async () => {
    localSessionsGet.mockResolvedValue(undefined);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });

    await mountGuard();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/login"));
  });

  it("rebuilds the local session when online and the server confirms the login", async () => {
    localSessionsGet.mockResolvedValue(undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          user: { id: "u1", username: "kasir1", role: "CASHIER", passwordVersion: 2 },
        }),
      }),
    );
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });

    await mountGuard();
    await waitFor(() => expect(localSessionsPut).toHaveBeenCalled());

    expect(localSessionsPut).toHaveBeenCalledWith(
      expect.objectContaining({ key: "active", userId: "u1", username: "kasir1", role: "CASHIER" }),
    );
    expect(assign).not.toHaveBeenCalled();
  });

  it("sends to login when online but the server rejects the session", async () => {
    localSessionsGet.mockResolvedValue(undefined);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 401 }));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });

    await mountGuard();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/login"));
    expect(localSessionsPut).not.toHaveBeenCalled();
  });
});
