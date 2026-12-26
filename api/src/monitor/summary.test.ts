import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { asc } from 'drizzle-orm';
import type { Connection } from '../db/database.js';
import { checkHours, checks } from '../db/schema.js';
import { memoryDatabase, seedSite, seedVillage } from '../testing/village.js';
import { summarize } from './summary.js';

let connection: Connection;
let siteId: string;

before(async () => {
  connection = await memoryDatabase();
  const village = await seedVillage(connection);
  ({ id: siteId } = await seedSite(connection, village.id));
});
after(() => connection.close());

const addCheck = (time: string, durationMs: number, ok = true) =>
  connection.db.insert(checks).values({ siteId, checkedAt: new Date(time), ok, durationMs });

test('resume as horas fechadas e apaga o bruto depois de 7 dias sem perder o resumo', async () => {
  await addCheck('2026-12-01T10:05:00Z', 100);
  await addCheck('2026-12-01T10:06:00Z', 300);
  await addCheck('2026-12-01T10:07:00Z', 9000, false);
  await addCheck('2026-12-01T11:10:00Z', 50);

  await summarize(connection.db, new Date('2026-12-01T11:30:00Z'));
  await addCheck('2026-12-01T10:59:59Z', 200);
  await summarize(connection.db, new Date('2026-12-01T11:40:00Z'));
  await summarize(connection.db, new Date('2026-12-08T10:30:00Z'));
  await summarize(connection.db, new Date('2026-12-08T11:30:00Z'));

  const hours = await connection.db.select().from(checkHours).orderBy(asc(checkHours.hour));
  assert.deepEqual(
    hours.map(({ hour, total, failed, averageMs }) => [hour.toISOString(), total, failed, averageMs]),
    [
      ['2026-12-01T10:00:00.000Z', 4, 1, 200],
      ['2026-12-01T11:00:00.000Z', 1, 0, 50],
    ],
  );
  const raw = await connection.db.select().from(checks);
  assert.deepEqual(
    raw.map(({ checkedAt }) => checkedAt.toISOString()),
    ['2026-12-01T11:10:00.000Z'],
  );
});
