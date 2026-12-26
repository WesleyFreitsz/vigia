import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import { eq } from 'drizzle-orm';
import type { Connection } from '../db/database.js';
import { deliveries, incidentEntries, incidents, sites, villages } from '../db/schema.js';
import { isPublicAddress } from '../network/addresses.js';
import type { Network } from '../network/guarded-request.js';
import { memoryDatabase, seedSite, seedVillage } from '../testing/village.js';
import type { ProbeResult } from './probe.js';
import { recordCheck } from './record.js';
import { claimDeliveries, deliver, MAX_ATTEMPTS } from './webhooks.js';

const START = new Date('2026-12-01T12:00:00Z');
const at = (seconds: number) => new Date(START.getTime() + seconds * 1000);
const SECRET = 'segredo-de-teste';
const failure: ProbeResult = { cause: 'timeout', statusCode: null, durationMs: 10_000, certExpiresAt: null };

const received: { headers: IncomingHttpHeaders; body: string }[] = [];
let answer = 200;
let server: Server;
let connection: Connection;
let villageId: string;

const network: Network = {
  isPublic: (address) => address === '127.0.0.1' || isPublicAddress(address),
  resolve: async (hostname) => (hostname === 'avisos.test' ? ['127.0.0.1'] : ['10.0.0.7']),
};

before(async () => {
  server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString()));
    request.on('end', () => {
      received.push({ headers: request.headers, body });
      response.writeHead(answer).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  connection = await memoryDatabase();
  ({ id: villageId } = await seedVillage(connection));
});
after(async () => {
  server.close();
  await connection.close();
});

beforeEach(async () => {
  received.length = 0;
  answer = 200;
  await connection.db.delete(deliveries);
  await connection.db.delete(sites);
  await pointWebhookTo('avisos.test');
});

const pointWebhookTo = (host: string) =>
  connection.db
    .update(villages)
    .set({
      webhookUrl: `http://${host}:${(server.address() as AddressInfo).port}/`,
      webhookSecret: SECRET,
    })
    .where(eq(villages.id, villageId));

async function bringDown(): Promise<void> {
  const site = await seedSite(connection, villageId, { status: 'suspect', nextCheckAt: START });
  await recordCheck(connection.db, site, failure, START);
}

test('avisa a queda com assinatura que o outro lado consegue conferir', async () => {
  await bringDown();
  const [delivery] = await claimDeliveries(connection.db, START, 10);
  await deliver(connection.db, delivery!, START, network);

  const [{ headers, body } = assert.fail('nada chegou')] = received;
  const [, timestamp, digest] =
    /^t=(\d+),v1=([0-9a-f]{64})$/.exec(String(headers['x-vigia-signature'])) ?? [];
  assert.equal(digest, createHmac('sha256', SECRET).update(`${timestamp}.${body}`).digest('hex'));
  assert.partialDeepStrictEqual(JSON.parse(body), {
    event: 'site.down',
    site: { name: 'Loja' },
    incident: { cause: 'timeout', endedAt: null },
  });
  assert.equal((await connection.db.select().from(deliveries)).length, 0);
});

test('tenta de novo com espera crescente e desiste no fim', async () => {
  await bringDown();
  answer = 500;
  const waits: number[] = [];
  let now = START;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const [delivery] = await claimDeliveries(connection.db, now, 10);
    assert.equal(delivery?.attempts, attempt);
    assert.equal((await claimDeliveries(connection.db, now, 10)).length, 0);
    await deliver(connection.db, delivery, now, network);
    if (attempt === MAX_ATTEMPTS) break;
    waits.push((delivery.nextAttemptAt.getTime() - now.getTime()) / 1000);
    now = delivery.nextAttemptAt;
  }
  assert.equal(received.length, MAX_ATTEMPTS);
  assert.deepEqual(
    waits,
    waits.toSorted((a, b) => a - b),
  );
  assert.equal(new Set(waits).size, waits.length);
  assert.equal((await connection.db.select().from(deliveries)).length, 0);
  const entries = await connection.db.select().from(incidentEntries);
  assert.equal(entries.at(-1)?.kind, 'gave_up');
});

test('não entrega em endereço interno', async () => {
  await pointWebhookTo('intranet.test');
  await bringDown();
  const [delivery] = await claimDeliveries(connection.db, START, 10);
  await deliver(connection.db, delivery!, START, network);
  assert.equal(received.length, 0);
  assert.equal((await connection.db.select().from(deliveries)).length, 1);
});

test('avisa uma vez só que o certificado está perto de vencer', async () => {
  const soon = { ...failure, cause: null, statusCode: 200, certExpiresAt: at(5 * 86_400) };
  const site = await seedSite(connection, villageId, { nextCheckAt: START });
  await recordCheck(connection.db, site, soon, START);
  await recordCheck(connection.db, { id: site.id, nextCheckAt: at(60) }, soon, at(60));
  const queued = await connection.db.select().from(deliveries);
  assert.deepEqual(
    queued.map(({ payload }) => payload.event),
    ['certificate.expiring'],
  );
  assert.equal((await connection.db.select().from(incidents)).length, 0);
});
