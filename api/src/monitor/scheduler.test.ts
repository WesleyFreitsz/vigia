import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { asc, eq } from 'drizzle-orm';
import type { Connection } from '../db/database.js';
import { checks, incidentEntries, incidents, type Site, sites } from '../db/schema.js';
import { memoryDatabase, seedSite, seedVillage } from '../testing/village.js';
import type { ProbeResult } from './probe.js';
import { recordCheck } from './record.js';
import { type Check, claimSites, Scheduler } from './scheduler.js';

const START = new Date('2026-12-01T12:00:00Z');
const at = (seconds: number) => new Date(START.getTime() + seconds * 1000);
const up: ProbeResult = { cause: null, statusCode: 200, durationMs: 120, certExpiresAt: null };
const failure: ProbeResult = { cause: 'http', statusCode: 503, durationMs: 80, certExpiresAt: null };

let connection: Connection;
let villageId: string;

before(async () => {
  connection = await memoryDatabase();
  ({ id: villageId } = await seedVillage(connection));
});
after(() => connection.close());
beforeEach(() => connection.db.delete(sites));

const plant = (changes: Partial<Site> = {}) =>
  seedSite(connection, villageId, { nextCheckAt: START, createdAt: START, ...changes });

const reload = async ({ id }: Site) => (await connection.db.select().from(sites).where(eq(sites.id, id)))[0]!;

async function runThrough(check: Check, untilSeconds: number): Promise<void> {
  const scheduler = new Scheduler(connection.db, check);
  for (let second = 0; second <= untilSeconds; second++) {
    await scheduler.tick(at(second));
    await scheduler.settle();
  }
}

test('duas falhas seguidas abrem um incidente que começa na primeira', async () => {
  const site = await plant();
  await runThrough(async (_site, now) => (now < at(60) ? up : failure), 75);

  assert.equal((await reload(site)).status, 'down');
  const [incident] = await connection.db.select().from(incidents);
  assert.deepEqual([incident?.startedAt, incident?.endedAt, incident?.cause], [at(60), null, 'http']);
  const entries = await connection.db.select().from(incidentEntries).orderBy(asc(incidentEntries.at));
  assert.deepEqual(
    entries.map(({ at, kind }) => [at, kind]),
    [
      [at(60), 'failed'],
      [at(70), 'confirmed'],
    ],
  );
});

test('uma falha sozinha não é queda', async () => {
  const site = await plant();
  await runThrough(async (_site, now) => (now.getTime() === at(60).getTime() ? failure : up), 120);
  assert.equal((await reload(site)).status, 'up');
  assert.equal((await connection.db.select().from(incidents)).length, 0);
});

test('um acerto encerra o incidente', async () => {
  await plant();
  await runThrough(async (_site, now) => (now < at(30) ? failure : up), 90);
  const [incident] = await connection.db.select().from(incidents);
  assert.deepEqual([incident?.startedAt, incident?.endedAt], [START, at(70)]);
});

test('dois processos não consultam o mesmo site duas vezes', async () => {
  await Promise.all(Array.from({ length: 6 }, (_, plot) => plant({ plot })));
  const visited: string[] = [];
  const check: Check = async ({ id }) => {
    visited.push(id);
    return up;
  };
  const processes = [new Scheduler(connection.db, check), new Scheduler(connection.db, check)];
  await Promise.all(processes.map((scheduler) => scheduler.tick(START)));
  await Promise.all(processes.map((scheduler) => scheduler.settle()));
  assert.equal(visited.length, 6);
  assert.equal(new Set(visited).size, 6);
});

test('depois de horas parado, faz uma consulta só e segue do agora', async () => {
  const site = await plant();
  const scheduler = new Scheduler(connection.db, async () => up);
  await scheduler.tick(at(5 * 3600));
  await scheduler.settle();
  await scheduler.tick(at(5 * 3600 + 1));
  await scheduler.settle();
  assert.equal((await connection.db.select().from(checks)).length, 1);
  assert.deepEqual((await reload(site)).nextCheckAt, at(5 * 3600 + 60));
});

test('consulta abandonada por um processo que caiu volta para a fila', async () => {
  await plant();
  assert.equal((await claimSites(connection.db, START, 10)).length, 1);
  assert.equal((await claimSites(connection.db, at(20), 10)).length, 0);
  assert.equal((await claimSites(connection.db, at(31), 10)).length, 1);
});

test('resultado atrasado não sobrescreve quem pegou a vez depois', async () => {
  const site = await plant();
  const [late] = await claimSites(connection.db, START, 10);
  const [current] = await claimSites(connection.db, at(31), 10);
  assert.equal(await recordCheck(connection.db, current!, up, at(31)), true);
  assert.equal(await recordCheck(connection.db, late!, failure, at(32)), false);
  assert.equal((await reload(site)).status, 'up');
});

test('encerrar espera a consulta em andamento e guarda o resultado', async () => {
  const site = await plant({ nextCheckAt: new Date(0) });
  const asked = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<ProbeResult>();
  const scheduler = new Scheduler(connection.db, () => {
    asked.resolve();
    return answer.promise;
  });
  scheduler.start();
  await asked.promise;
  const stopping = scheduler.stop();
  answer.resolve(up);
  await stopping;
  assert.equal((await reload(site)).status, 'up');
});
