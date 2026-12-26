import assert from 'node:assert/strict';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { isPublicAddress } from '../network/addresses.js';
import type { Network } from '../network/guarded-request.js';
import { causeOf, probe } from './probe.js';

const routes: Record<string, RequestListener> = {
  '/ok': (_request, response) => response.end('loja aberta'),
  '/quebrada': (_request, response) => response.writeHead(503).end(),
  '/lenta': () => undefined,
  '/enorme': (_request, response) => {
    response.on('error', () => undefined);
    const pour = () => {
      while (!response.destroyed && response.write('x'.repeat(64 * 1024)));
      if (!response.destroyed) response.once('drain', pour);
    };
    pour();
  },
  '/volta': (_request, response) => response.writeHead(302, { location: '/ok' }).end(),
  '/sem-fim': (_request, response) => response.writeHead(302, { location: '/sem-fim' }).end(),
  '/para-ip-interno': (_request, response) =>
    response.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' }).end(),
  '/para-nome-interno': (_request, response) =>
    response.writeHead(307, { location: 'http://intranet.test/' }).end(),
  '/para-arquivo': (_request, response) => response.writeHead(302, { location: 'file:///etc/passwd' }).end(),
};

const names: Record<string, string[]> = {
  'loja.test': ['127.0.0.1'],
  'intranet.test': ['192.168.0.10'],
  'misturado.test': ['127.0.0.1', '10.0.0.5'],
};

const resolved: string[] = [];
const network: Network = {
  isPublic: (address) => address === '127.0.0.1' || isPublicAddress(address),
  resolve: async (hostname) => {
    resolved.push(hostname);
    const addresses = names[hostname];
    if (!addresses) throw Object.assign(new Error(hostname), { code: 'ENOTFOUND' });
    return addresses;
  },
};

let server: Server;
let port: number;

const visit = (path: string, expectedText: string | null = null, host = 'loja.test', deadlineMs = 5000) =>
  probe({ url: `http://${host}:${port}${path}`, expectedText }, network, deadlineMs);

before(async () => {
  server = createServer((request, response) => routes[request.url ?? '']!(request, response));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  ({ port } = server.address() as AddressInfo);
});

after(() => {
  server.closeAllConnections();
  server.close();
});

test('site que responde está no ar, inclusive depois de redirecionar', async () => {
  assert.partialDeepStrictEqual(await visit('/ok'), { cause: null, statusCode: 200 });
  assert.partialDeepStrictEqual(await visit('/volta'), { cause: null, statusCode: 200 });
});

test('dá nome à causa da falha', async () => {
  assert.partialDeepStrictEqual(await visit('/quebrada'), { cause: 'http', statusCode: 503 });
  assert.partialDeepStrictEqual(await visit('/sem-fim'), { cause: 'http', statusCode: 302 });
  assert.equal((await visit('/ok', null, 'nao-existe.test')).cause, 'dns');
  assert.equal((await visit('/lenta', null, 'loja.test', 150)).cause, 'timeout');
  assert.equal(
    (await probe({ url: 'http://loja.test:1/', expectedText: null }, network)).cause,
    'connection',
  );
  assert.equal(causeOf({ code: 'CERT_HAS_EXPIRED' }), 'tls');
  assert.equal(causeOf({ code: 'ERR_TLS_CERT_ALTNAME_INVALID' }), 'tls');
});

test('procura o texto esperado sem ler resposta sem fim', async () => {
  assert.equal((await visit('/ok', 'aberta')).cause, null);
  assert.equal((await visit('/ok', 'fechada')).cause, 'text');
  assert.equal((await visit('/enorme', 'fechada')).cause, 'text');
});

test('recusa nome que resolve para dentro da rede, mesmo com um endereço público junto', async () => {
  assert.equal((await visit('/ok', null, 'intranet.test')).cause, 'blocked');
  assert.equal((await visit('/ok', null, 'misturado.test')).cause, 'blocked');
});

test('confere cada redirecionamento de novo', async () => {
  assert.equal((await visit('/para-ip-interno')).cause, 'blocked');
  assert.equal((await visit('/para-nome-interno')).cause, 'blocked');
  assert.equal((await visit('/para-arquivo')).cause, 'blocked');
});

test('conecta no endereço conferido, sem perguntar ao DNS de novo', async () => {
  resolved.length = 0;
  await visit('/ok');
  assert.deepEqual(resolved, ['loja.test']);
});

test('não devolve o corpo da resposta', async () => {
  assert.deepEqual(Object.keys(await visit('/ok', 'aberta')).sort(), [
    'cause',
    'certExpiresAt',
    'durationMs',
    'statusCode',
  ]);
});
