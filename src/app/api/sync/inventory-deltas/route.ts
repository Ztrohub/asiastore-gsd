import { NextRequest, NextResponse } from "next/server";
import { authorizeSession } from "@/lib/auth/authorize";
import { prisma } from "@/lib/db/prisma";
import { applyInventoryDeltaBatch, type InventoryDeltaEvent } from "@/lib/db/inventory-replay";
import { isValidInventoryDeltaEvent } from "@/lib/sync/inventory-delta-validation";

type SyncDeltaBody = {
  events?: InventoryDeltaEvent[];
};
const MAX_SYNC_EVENTS_PER_BATCH = 200;

export async function POST(request: NextRequest) {
  const session = await authorizeSession();
  if (!session) {
    return NextResponse.json({ ok: false, results: [] }, { status: 401 });
  }

  let body: SyncDeltaBody;
  try {
    body = (await request.json()) as SyncDeltaBody;
  } catch {
    return NextResponse.json(
      { ok: false, results: [], message: "JSON tidak valid." },
      { status: 400 },
    );
  }
  if (!body.events || !Array.isArray(body.events) || body.events.length === 0) {
    return NextResponse.json({ ok: false, results: [], message: "Event wajib diisi." }, { status: 400 });
  }
  if (body.events.length > MAX_SYNC_EVENTS_PER_BATCH) {
    return NextResponse.json(
      { ok: false, results: [], message: "Jumlah event melebihi batas batch." },
      { status: 413 },
    );
  }

  const invalid = body.events.find((event) => !isValidInventoryDeltaEvent(event));

  if (invalid) {
    return NextResponse.json({ ok: false, results: [], message: "Payload event tidak valid." }, { status: 400 });
  }

  // Cashiers share devices, so a device can still hold stock changes made by the previous
  // user. Keep their name on the event; an unknown user falls back to the current one.
  const userIds = [...new Set(body.events.flatMap((event) => (event.id_user ? [event.id_user] : [])))];
  const knownUsers = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true },
  });
  const knownIds = new Set(knownUsers.map((user) => user.id));
  const sanitizedEvents = body.events.map((event) => ({
    ...event,
    id_user: event.id_user && knownIds.has(event.id_user) ? event.id_user : session.userId,
  }));

  const replay = await applyInventoryDeltaBatch(sanitizedEvents);
  return NextResponse.json({
    ok: true,
    results: replay.acks,
    ordering: replay.appliedOrder,
  });
}
