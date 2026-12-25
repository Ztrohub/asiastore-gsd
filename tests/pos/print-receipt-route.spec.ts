import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const cookieGet = vi.fn();
const userFindUnique = vi.fn();

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: cookieGet }),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: { user: { findUnique: userFindUnique } },
}));

function makeRequest(body: unknown) {
  return new NextRequest("http://localhost/api/print/receipt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/print/receipt", () => {
  const fetchMock = vi.fn();

  beforeEach(async () => {
    vi.clearAllMocks();
    process.env.SESSION_SECRET = "test-secret";
    process.env.PRINT_BRIDGE_URL = "http://bridge.local:9100/print";
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValue({ ok: true });
  });

  it("rejects requests without a login session", async () => {
    cookieGet.mockReturnValue(undefined);
    const { POST } = await import("@/app/api/print/receipt/route");

    const response = await POST(makeRequest({ receiptText: "struk" }));

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ignores a bridgeUrl sent by the client and uses the server setting", async () => {
    const { encodeSession } = await import("@/lib/auth/server-session");
    const token = encodeSession({
      userId: "u1",
      username: "kasir1",
      role: "CASHIER",
      passwordVersion: 1,
      issuedAt: Date.now(),
    });
    cookieGet.mockReturnValue({ value: token });
    userFindUnique.mockResolvedValue({ id: "u1", isActive: true, role: "CASHIER", passwordVersion: 1 });
    const { POST } = await import("@/app/api/print/receipt/route");

    const response = await POST(
      makeRequest({ receiptText: "struk", bridgeUrl: "http://169.254.169.254/latest/meta-data" }),
    );

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("http://bridge.local:9100/print");
  });
});
