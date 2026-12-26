import { createHmac, randomBytes } from 'node:crypto';
import { eq, lte } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { deliveries, type Delivery, incidentEntries, villages } from '../db/schema.js';
import { guardedRequest, internet, type Network } from '../network/guarded-request.js';

const WAITS_SECONDS = [30, 120, 600, 3600, 6 * 3600];
export const MAX_ATTEMPTS = WAITS_SECONDS.length + 1;
const DEADLINE_MS = 10_000;

export const createSecret = () => `vigia_${randomBytes(24).toString('base64url')}`;

export function sign(secret: string, timestamp: number, body: string): string {
  const digest = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return `t=${timestamp},v1=${digest}`;
}

export async function claimDeliveries(db: Database, now: Date, limit: number): Promise<Delivery[]> {
  if (limit <= 0) return [];
  return db.transaction(async (tx) => {
    const due = await tx
      .select()
      .from(deliveries)
      .where(lte(deliveries.nextAttemptAt, now))
      .orderBy(deliveries.nextAttemptAt)
      .limit(limit)
      .for('update', { skipLocked: true });
    const claimed: Delivery[] = [];
    for (const { id, attempts } of due) {
      const wait = WAITS_SECONDS[Math.min(attempts, WAITS_SECONDS.length - 1)]!;
      const [delivery] = await tx
        .update(deliveries)
        .set({ attempts: attempts + 1, nextAttemptAt: new Date(now.getTime() + wait * 1000) })
        .where(eq(deliveries.id, id))
        .returning();
      if (delivery) claimed.push(delivery);
    }
    return claimed;
  });
}

export async function deliver(
  db: Database,
  delivery: Delivery,
  now: Date,
  network: Network = internet,
): Promise<void> {
  const [village] = await db.select().from(villages).where(eq(villages.id, delivery.villageId));
  if (!village?.webhookUrl || !village.webhookSecret) {
    await db.delete(deliveries).where(eq(deliveries.id, delivery.id));
    return;
  }

  const body = JSON.stringify({ id: delivery.id, ...delivery.payload });
  const headers = {
    'content-type': 'application/json',
    'content-length': String(Buffer.byteLength(body)),
    'x-vigia-signature': sign(village.webhookSecret, Math.floor(now.getTime() / 1000), body),
  };
  const accepted = await guardedRequest(
    new URL(village.webhookUrl),
    { method: 'POST', headers, body, signal: AbortSignal.timeout(DEADLINE_MS) },
    network,
  ).then(
    ({ statusCode }) => statusCode >= 200 && statusCode < 300,
    () => false,
  );
  if (!accepted && delivery.attempts < MAX_ATTEMPTS) return;

  await db.transaction(async (tx) => {
    await tx.delete(deliveries).where(eq(deliveries.id, delivery.id));
    if (delivery.incidentId) {
      await tx.insert(incidentEntries).values({
        incidentId: delivery.incidentId,
        at: now,
        kind: accepted ? 'notified' : 'gave_up',
      });
    }
  });
}
