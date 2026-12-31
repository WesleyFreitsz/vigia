import cookie from '@fastify/cookie';
import Fastify, {
  type FastifyBaseLogger,
  type FastifyInstance,
  type FastifyRequest,
  type RawServerDefault,
} from 'fastify';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ZodError } from 'zod';
import { findUserByToken, type User } from './auth/accounts.js';
import { authRoutes } from './auth/auth.routes.js';
import { HttpError } from './common/http-error.js';
import { validateWithZod, type ZodProvider } from './common/zod-provider.js';
import { config } from './config.js';
import type { Database } from './db/database.js';
import type { Live } from './live/live.js';
import { Streams } from './live/streams.js';
import { Beat } from './monitor/beat.js';
import { publicRoutes } from './public/public.routes.js';
import { siteRoutes } from './villages/sites.routes.js';
import { villageRoutes } from './villages/villages.routes.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: User | null;
    userId: string;
  }
}

export type App = FastifyInstance<
  RawServerDefault,
  IncomingMessage,
  ServerResponse,
  FastifyBaseLogger,
  ZodProvider
>;

export interface Services {
  db: Database;
  streams: Streams;
}

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function buildApp(db: Database, live: Live | null): App {
  const app = Fastify({
    logger: { level: 'warn' },
    trustProxy: (_address: string, hop: number) => hop < config.trustedProxies,
    bodyLimit: 16 * 1024,
  }).withTypeProvider<ZodProvider>();
  const services: Services = { db, streams: new Streams(live) };
  const beat = new Beat(db);

  app.setValidatorCompiler(validateWithZod);
  app.setErrorHandler((error, request, reply) => {
    const { statusCode, message } = describe(error);
    if (statusCode >= 500) request.log.error(error);
    return reply.code(statusCode).send({ statusCode, message });
  });
  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({ statusCode: 404, message: 'Esse endereço não existe.' }),
  );
  app.addHook('preClose', () => services.streams.closeAll());

  void app.register(cookie);
  app.decorateRequest('user', null);
  app.decorateRequest('userId', '');
  app.addHook('onRequest', async (request) => {
    if (!READ_METHODS.has(request.method) && request.headers.origin !== config.webOrigin) {
      throw new HttpError(403, 'Origem não permitida.');
    }
  });
  app.addHook('preValidation', async (request) => {
    const token = request.cookies['sid'];
    if (token) request.user = await findUserByToken(db, token);
  });

  void app.register(
    async (api: App) => {
      authRoutes(api, services);
      publicRoutes(api, services);
      api.post('/beat', async (_request, reply) => {
        await beat.run();
        return reply.code(204).send();
      });
      await api.register(async (owned: App) => {
        owned.addHook('preValidation', requireUser);
        villageRoutes(owned, services);
        siteRoutes(owned, services);
      });
    },
    { prefix: '/api' },
  );
  return app;
}

async function requireUser(request: FastifyRequest): Promise<void> {
  if (!request.user) throw new HttpError(401, 'Entre na sua conta para continuar.');
  request.userId = request.user.id;
}

function describe(error: unknown): { statusCode: number; message: string } {
  if (error instanceof HttpError) return error;
  if (error instanceof ZodError) {
    return { statusCode: 400, message: error.issues[0]?.message ?? 'Pedido inválido.' };
  }
  const statusCode = (error as { statusCode?: number }).statusCode ?? 500;
  return statusCode < 500
    ? { statusCode, message: 'Pedido inválido.' }
    : { statusCode: 500, message: 'Algo falhou do nosso lado. Tente de novo em instantes.' };
}
