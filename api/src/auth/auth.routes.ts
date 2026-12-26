import type { CookieSerializeOptions } from '@fastify/cookie';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { App, Services } from '../app.js';
import { config } from '../config.js';
import { register, SESSION_SECONDS, type SignedIn, signIn, signOut } from './accounts.js';

const cookieOptions: CookieSerializeOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: config.production,
  path: '/',
};

const email = z
  .string('Informe um e-mail válido.')
  .trim()
  .toLowerCase()
  .max(254, 'E-mail longo demais.')
  .pipe(z.email('Informe um e-mail válido.'));

const signInSchema = z.object({
  email,
  password: z.string('Informe a senha.').max(200, 'Senha longa demais.'),
});

const registerSchema = z.object({
  email,
  password: z
    .string('Informe uma senha.')
    .min(10, 'A senha precisa de pelo menos 10 caracteres.')
    .max(200, 'Senha longa demais.'),
});

function start(reply: FastifyReply, { user, token }: SignedIn) {
  void reply.setCookie('sid', token, { ...cookieOptions, maxAge: SESSION_SECONDS });
  return { user };
}

export function authRoutes(app: App, { db }: Services): void {
  app.get('/session', (request) => ({ user: request.user }));

  app.post('/session', { schema: { body: signInSchema } }, async (request, reply) =>
    start(reply, await signIn(db, request.body, request.ip)),
  );

  app.post('/users', { schema: { body: registerSchema } }, async (request, reply) => {
    reply.code(201);
    return start(reply, await register(db, request.body, request.ip));
  });

  app.delete('/session', async (request, reply) => {
    const token = request.cookies['sid'];
    if (token) await signOut(db, token);
    return reply.clearCookie('sid', cookieOptions).code(204).send();
  });
}
