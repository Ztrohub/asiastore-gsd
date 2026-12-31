import type { CashSession } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { CashSessionRecord } from "@/lib/offline/db";

const LIST_LIMIT = 100;
const MAX_INT32 = 2_147_483_647;
const MAX_NOTE_LENGTH = 1_000;

function isAmount(value: unknown) {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_INT32;
}

function isTime(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value < 8.64e15;
}

function isText(value: unknown) {
  return typeof value === "string" && value.length > 0 && value.length <= 200;
}

export function isValidCashSession(value: unknown): value is CashSessionRecord {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  if (![row.id, row.opened_by_user_id, row.opened_by_username].every(isText)) return false;
  if (!isTime(row.opened_at) || !isAmount(row.opening_cash)) return false;
  if (row.note !== undefined && (typeof row.note !== "string" || row.note.length > MAX_NOTE_LENGTH)) {
    return false;
  }
  if (row.closed_at === undefined) return true;
  return (
    isTime(row.closed_at) &&
    (row.closed_at as number) >= (row.opened_at as number) &&
    [row.closed_by_user_id, row.closed_by_username].every(isText) &&
    isAmount(row.counted_cash) &&
    isAmount(row.expected_cash)
  );
}

function toRecord(row: CashSession): CashSessionRecord {
  return {
    id: row.id,
    opened_at: row.opened_at.getTime(),
    opened_by_user_id: row.opened_by_user_id,
    opened_by_username: row.opened_by_username,
    opening_cash: row.opening_cash,
    closed_at: row.closed_at?.getTime(),
    closed_by_user_id: row.closed_by_user_id ?? undefined,
    closed_by_username: row.closed_by_username ?? undefined,
    counted_cash: row.counted_cash ?? undefined,
    expected_cash: row.expected_cash ?? undefined,
    note: row.note ?? undefined,
  };
}

export async function listCashSessions() {
  const rows = await prisma.cashSession.findMany({
    orderBy: { opened_at: "desc" },
    take: LIST_LIMIT,
  });
  return rows.map(toRecord);
}

export async function saveCashSession(input: CashSessionRecord) {
  const closing = {
    closed_at: input.closed_at ? new Date(input.closed_at) : null,
    closed_by_user_id: input.closed_by_user_id ?? null,
    closed_by_username: input.closed_by_username ?? null,
    counted_cash: input.counted_cash ?? null,
    expected_cash: input.expected_cash ?? null,
    note: input.note ?? null,
  };

  await prisma.$transaction(async (trx) => {
    await trx.cashSession.createMany({
      data: [
        {
          id: input.id,
          opened_at: new Date(input.opened_at),
          opened_by_user_id: input.opened_by_user_id,
          opened_by_username: input.opened_by_username,
          opening_cash: input.opening_cash,
          ...closing,
        },
      ],
      skipDuplicates: true,
    });
    if (!input.closed_at) return;

    const updated = await trx.cashSession.updateMany({
      where: { id: input.id, closed_at: null },
      data: closing,
    });
    if (updated.count > 0) return;

    // Two devices closed the same session while offline. The first one stands; the
    // second count is written in the note so it is not lost.
    const current = await trx.cashSession.findUniqueOrThrow({ where: { id: input.id } });
    if (current.closed_at?.getTime() === input.closed_at) return;
    const extra = `Ditutup juga oleh ${input.closed_by_username}: Rp${input.counted_cash!.toLocaleString("id-ID")}${input.note ? ` (${input.note})` : ""}.`;
    if (current.note?.includes(extra)) return;
    await trx.cashSession.update({
      where: { id: input.id },
      data: { note: [current.note, extra].filter(Boolean).join(" ") },
    });
  });
}
