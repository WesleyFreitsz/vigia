import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { eq } from 'drizzle-orm';
import type { Connection } from '../db/database.js';
import { checks, incidents, type Site, sites } from '../db/schema.js';
import { wakeDemo } from '../demo.js';
import { memoryDatabase, seedSite, seedVillage } from '../testing/village.js';
import { Beat } from './beat.js';

let connection: Connection;
let villageId: string;

before(async () => {
  connection = await memoryDatabase();
  ({ id: villageId } = await seedVillage(connection));
});
after(() => connection.close());
beforeEach(() => connection.db.delete(sites));

const plant = (plot: number, changes: Partial<Site> = {}) =>
  seedSite(connection, villageId, { plot, simulation: 'padaria', nextCheckAt: new Date(0), ...changes });

test('várias chamadas em duas instâncias consultam cada site uma vez só', async () => {
  await Promise.all([0, 1, 2, 3].map((plot) => plant(plot)));
  const instances = [new Beat(connection.db), new Beat(connection.db)];
  await Promise.all(Array.from({ length: 10 }, (_, call) => instances[call % 2]!.run()));
  const visited = (await connection.db.select().from(checks)).map(({ siteId }) => siteId);
  assert.equal(visited.length, 4);
  assert.equal(new Set(visited).size, 4);
});

test('a demonstração que ficou parada acorda sem a queda antiga, e site de verdade não muda', async () => {
  const longAgo = new Date(Date.now() - 60 * 60_000);
  const down = { status: 'down' as const, cause: 'http' as const, statusCode: 503, lastCheckedAt: longAgo };
  const simulated = await plant(3, down);
  const real = await plant(4, { ...down, simulation: null });
  for (const { id } of [simulated, real]) {
    await connection.db.insert(incidents).values({ siteId: id, startedAt: longAgo, cause: 'http' });
  }

  const now = new Date();
  await wakeDemo(connection.db, now);
  await wakeDemo(connection.db, new Date(now.getTime() + 4000));
  const [woken] = await connection.db.select().from(sites).where(eq(sites.id, simulated.id));
  assert.equal(woken?.status, 'new');
  assert.deepEqual(woken.nextCheckAt, new Date(now.getTime() + 6000));
  const open = await connection.db.select({ siteId: incidents.siteId }).from(incidents);
  assert.deepEqual(open, [{ siteId: real.id }]);
});
