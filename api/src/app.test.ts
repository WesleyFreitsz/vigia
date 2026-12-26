import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { eq } from 'drizzle-orm';
import type { InjectOptions } from 'fastify';
import { type App, buildApp } from './app.js';
import type { Connection } from './db/database.js';
import { incidents, sites } from './db/schema.js';
import { ensureDemo } from './demo.js';
import { Live } from './live/live.js';
import { recordCheck } from './monitor/record.js';
import { memoryDatabase } from './testing/village.js';
import type { IncidentPage, VillageView } from './villages/village-view.js';

const PASSWORD = 'senha-de-teste-1';
let connection: Connection;
let app: App;
let owner: string;
let stranger: string;
let village: VillageView;
let siteId: string;

const call = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  { as, body, origin = 'http://localhost:4207' }: { as?: string; body?: object; origin?: string } = {},
) => {
  const options: InjectOptions = { method, url: `/api${path}`, headers: { origin } };
  if (body) options.payload = body;
  if (as) options.cookies = { sid: as };
  return app.inject(options);
};

const signUp = async (email: string) => {
  const response = await call('POST', '/users', { body: { email, password: PASSWORD } });
  assert.equal(response.statusCode, 201, response.body);
  return response.cookies[0]!.value;
};

const siteInput = (changes: object = {}) => ({
  name: 'Loja',
  url: 'https://loja.example/interno',
  intervalMinutes: 5,
  ...changes,
});

const fall = async (id: string, now: Date) => {
  const [site] = await connection.db
    .update(sites)
    .set({ status: 'suspect', failingSince: now, nextCheckAt: now })
    .where(eq(sites.id, id))
    .returning();
  await recordCheck(
    connection.db,
    site!,
    { cause: 'http', statusCode: 500, durationMs: 90, certExpiresAt: null },
    now,
  );
};

before(async () => {
  connection = await memoryDatabase();
  app = buildApp(connection.db, await Live.open(connection));
  await app.ready();
  owner = await signUp('dona@example.com');
  stranger = await signUp('outra@example.com');
  const [first] = (await call('GET', '/villages', { as: owner })).json<{ id: string }[]>();
  const created = await call('POST', `/villages/${first!.id}/sites`, { as: owner, body: siteInput() });
  assert.equal(created.statusCode, 201, created.body);
  siteId = created.json<{ id: string }>().id;
  await fall(siteId, new Date());
  village = (await call('GET', `/villages/${first!.id}`, { as: owner })).json<VillageView>();
});
after(async () => {
  await app.close();
  await connection.close();
});

test('a dona vê o site cadastrado e a queda', () => {
  assert.partialDeepStrictEqual(village.sites[0], {
    status: 'down',
    cause: 'http',
    url: 'https://loja.example/interno',
    intervalSeconds: 300,
  });
  assert.equal(village.incidents.length, 1);
});

test('toda rota com dono recusa quem não entrou e quem é de outra conta', async () => {
  const incidentId = village.incidents[0]!.id;
  const webhook = { url: 'https://avisos.example/' };
  const routes: [Parameters<typeof call>[0], string, object?][] = [
    ['GET', `/villages/${village.id}`],
    ['GET', `/villages/${village.id}/events`],
    ['PATCH', `/villages/${village.id}`, { name: 'Tomada' }],
    ['PUT', `/villages/${village.id}/webhook`, webhook],
    ['DELETE', `/villages/${village.id}/webhook`],
    ['POST', `/villages/${village.id}/sites`, siteInput()],
    ['PUT', `/sites/${siteId}`, siteInput()],
    ['GET', `/sites/${siteId}/tide?range=24h`],
    ['GET', `/incidents/${incidentId}`],
    ['DELETE', `/sites/${siteId}`],
    ['DELETE', `/villages/${village.id}`],
  ];
  for (const [method, path, body] of routes) {
    assert.equal((await call(method, path, { body })).statusCode, 401, `${method} ${path}`);
    assert.equal((await call(method, path, { as: stranger, body })).statusCode, 404, `${method} ${path}`);
  }
  assert.equal((await call('GET', `/villages/${village.id}`, { as: owner })).statusCode, 200);
});

test('recusa endereço interno no site e no webhook', async () => {
  for (const url of ['http://127.0.0.1/', 'http://169.254.169.254/', 'http://[::1]/', 'file:///etc/passwd']) {
    const site = await call('POST', `/villages/${village.id}/sites`, { as: owner, body: siteInput({ url }) });
    const webhook = await call('PUT', `/villages/${village.id}/webhook`, { as: owner, body: { url } });
    assert.deepEqual([site.statusCode, webhook.statusCode], [400, 400], url);
  }
});

test('página pública só existe depois de publicada e não mostra endereço nem webhook', async () => {
  const path = `/public/${village.slug}`;
  assert.equal((await call('GET', path)).statusCode, 404);
  await call('PUT', `/villages/${village.id}/webhook`, {
    as: owner,
    body: { url: 'https://avisos.example/' },
  });
  await call('PATCH', `/villages/${village.id}`, { as: owner, body: { published: true } });

  const page = await call('GET', path);
  assert.equal(page.statusCode, 200);
  assert.equal(page.json<VillageView>().sites[0]?.days.length, 90);
  const incident = await call('GET', `${path}/incidents/${village.incidents[0]!.id}`);
  assert.equal(incident.json<IncidentPage>().entries.length, 2);
  for (const { body } of [page, incident]) assert.doesNotMatch(body, /loja\.example|avisos\.example/);

  const other = await ensureDemo(connection.db, new Date()).then(() => call('GET', '/public/demo'));
  const foreign = other.json<VillageView>().incidents[0]!.id;
  assert.equal((await call('GET', `${path}/incidents/${foreign}`)).statusCode, 404);
});

test('trocar o endereço encerra o incidente e recomeça a vigia', async () => {
  const { id } = (
    await call('POST', `/villages/${village.id}/sites`, { as: owner, body: siteInput() })
  ).json<{ id: string }>();
  await fall(id, new Date());
  const body = siteInput({ url: 'https://nova.example/' });
  assert.equal((await call('PUT', `/sites/${id}`, { as: owner, body })).statusCode, 204);
  const [site] = await connection.db.select().from(sites).where(eq(sites.id, id));
  const [incident] = await connection.db.select().from(incidents).where(eq(incidents.siteId, id));
  assert.equal(site?.status, 'new');
  assert.ok(incident?.endedAt);
});

test('cada vila para em 12 casas', async () => {
  const add = () => call('POST', `/villages/${village.id}/sites`, { as: owner, body: siteInput() });
  const statuses = (await Promise.all(Array.from({ length: 12 }, add))).map(({ statusCode }) => statusCode);
  assert.equal(statuses.filter((status) => status === 201).length, 10);
  assert.equal(statuses.filter((status) => status === 409).length, 2);
});

test('avisa a consulta na hora pelo fluxo de eventos', async () => {
  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  const abort = new AbortController();
  const stream = await fetch(`${address}/api/villages/${village.id}/events`, {
    headers: { cookie: `sid=${owner}` },
    signal: abort.signal,
  });
  const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader();
  await reader.read();
  const [site] = await connection.db.select().from(sites).where(eq(sites.id, siteId));
  const recovered = { cause: null, statusCode: 200, durationMs: 90, certExpiresAt: null };
  await recordCheck(connection.db, site!, recovered, new Date());
  const { value } = await reader.read();
  assert.partialDeepStrictEqual(JSON.parse(value!.replace('data: ', '')), {
    incident: true,
    site: { id: siteId, status: 'up', lastDurationMs: 90 },
  });
  assert.doesNotMatch(value!, /loja\.example/);
  abort.abort();
});

test('recusa escrita vinda de outra origem', async () => {
  const response = await call('DELETE', `/villages/${village.id}`, {
    as: owner,
    origin: 'https://golpe.example',
  });
  assert.equal(response.statusCode, 403);
});

test('trava a conta depois de 5 senhas erradas', async () => {
  const attempt = (password: string) =>
    call('POST', '/session', { body: { email: 'dona@example.com', password } });
  for (let count = 0; count < 5; count++) assert.equal((await attempt('errada')).statusCode, 401);
  assert.equal((await attempt(PASSWORD)).statusCode, 429);
});
