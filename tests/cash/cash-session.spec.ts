import { describe, expect, it } from "vitest";
import { summarizeCash } from "@/features/cash/lib/cash-session";
import { isValidCashSession } from "@/lib/db/cash-sessions";

describe("cash session", () => {
  it("counts cash and transfer separately and skips deleted or outside sales", () => {
    const row = { is_deleted: false, counts_for_cash: true, total_amount: 10_000, client_timestamp: 50 };
    expect(
      summarizeCash(
        [
          row,
          { ...row, counts_for_cash: false, total_amount: 7_000 },
          { ...row, is_deleted: true },
          { ...row, client_timestamp: 5 },
          { ...row, client_timestamp: 200 },
        ],
        10,
        100,
      ),
    ).toEqual({ cashTotal: 10_000, cashCount: 1, transferTotal: 7_000, transferCount: 1 });
  });

  it("requires the closing details once a session is closed", () => {
    const open = {
      id: "c-1",
      opened_at: 1_000,
      opened_by_user_id: "u",
      opened_by_username: "kasir",
      opening_cash: 0,
    };
    expect(isValidCashSession(open)).toBe(true);
    expect(isValidCashSession({ ...open, closed_at: 2_000 })).toBe(false);
    expect(
      isValidCashSession({
        ...open,
        closed_at: 2_000,
        closed_by_user_id: "u",
        closed_by_username: "kasir",
        counted_cash: 5_000,
        expected_cash: 5_000,
      }),
    ).toBe(true);
  });
});
