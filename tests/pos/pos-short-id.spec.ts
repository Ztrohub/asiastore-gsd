import { describe, expect, it } from "vitest";
import { createPosShortId } from "@/lib/transactions/pos-transaction-id";

describe("createPosShortId", () => {
  it("uses the TRX-YYYYMMDD-XXXXXX format with no confusing characters", () => {
    const id = createPosShortId(new Date(2026, 11, 25, 10, 30));
    expect(id).toMatch(/^TRX-20261225-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  });

  it("gives different numbers for sales made at the same moment", () => {
    const now = new Date(2026, 11, 25, 10, 30);
    const ids = new Set(Array.from({ length: 2000 }, () => createPosShortId(now)));
    expect(ids.size).toBe(2000);
  });
});
