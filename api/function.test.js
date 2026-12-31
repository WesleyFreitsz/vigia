import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import pg from 'pg';

const ORIGIN = 'https://vigia-farol.vercel.app';
const database = new pg.Client({ connectionString: process.env.DATABASE_URL });
const servers = [];

const call = (instance, path, method = 'GET', origin = ORIGIN) =>
  fetch(`http://localhost:${servers[instance].address().port}/api${path}`, { method, headers: { origin } });

before(async () => {
  await database.connect();
  for (const instance of [0, 1]) {
    const { default: handler } = await import(`./index.js?${instance}`);
    servers.push(createServer(handler).listen(0));
    await once(servers[instance], 'listening');
  }
});
after(async () => {
  for (const server of servers) server.close();
  await database.end();
});

test('duas instâncias batendo juntas não repetem consulta e enxergam a mesma vila', async () => {
  const { rows } = await database.query('update sites set next_check_at = now() returning now() as since');
  const beats = await Promise.all(Array.from({ length: 8 }, (_, index) => call(index % 2, '/beat', 'POST')));
  assert.ok(beats.every(({ status }) => status === 204));

  const { rows: visits } = await database.query(
    'select count(*)::int as total from checks where checked_at >= $1 group by site_id',
    [rows[0].since],
  );
  assert.deepEqual(
    visits,
    rows.map(() => ({ total: 1 })),
  );
  const [first, second] = await Promise.all(
    [0, 1].map(async (instance) => (await call(instance, '/public/demo')).json()),
  );
  assert.deepEqual(
    first.sites.map(({ status, lastCheckedAt }) => [status, lastCheckedAt]),
    second.sites.map(({ status, lastCheckedAt }) => [status, lastCheckedAt]),
  );
  assert.ok(first.sites.every(({ status }) => status !== 'new'));
});

test('sem processo vivo, o fluxo de eventos avisa que não existe', async () => {
  assert.equal((await call(0, '/public/demo/events')).status, 204);
});

test('a batida só aceita a origem do site', async () => {
  assert.equal((await call(0, '/beat', 'POST', 'https://golpe.example')).status, 403);
});
