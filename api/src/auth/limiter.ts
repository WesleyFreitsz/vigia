import { createHash } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { HttpError } from '../common/http-error.js';
import type { Database } from '../db/database.js';
import { attempts } from '../db/schema.js';

const WINDOW_MS = 15 * 60 * 1000;

const hash = (key: string) => createHash('sha256').update(key).digest('hex');

export async function consumeAttempt(db: Database, key: string, limit: number): Promise<void> {
  const now = new Date();
  const expired = sql`${attempts.resetAt} <= ${now.toISOString()}::timestamptz`;
  const [attempt] = await db
    .insert(attempts)
    .values({ key: hash(key), count: 1, resetAt: new Date(now.getTime() + WINDOW_MS) })
    .onConflictDoUpdate({
      target: attempts.key,
      set: {
        count: sql`case when ${expired} then 1 else ${attempts.count} + 1 end`,
        resetAt: sql`case when ${expired} then excluded.reset_at else ${attempts.resetAt} end`,
      },
    })
    .returning({ count: attempts.count });
  if (attempt && attempt.count > limit) {
    throw new HttpError(429, 'Muitas tentativas. Espere 15 minutos e tente de novo.');
  }
}

export async function releaseAttempts(db: Database, key: string): Promise<void> {
  await db.delete(attempts).where(eq(attempts.key, hash(key)));
}
