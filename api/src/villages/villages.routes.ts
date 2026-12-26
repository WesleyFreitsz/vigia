import { asc, count, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { App, Services } from '../app.js';
import { HttpError } from '../common/http-error.js';
import { byId, line } from '../common/zod-provider.js';
import type { Database } from '../db/database.js';
import { users, villages } from '../db/schema.js';
import { createSecret } from '../monitor/webhooks.js';
import { isAllowedUrl } from '../network/guarded-request.js';
import { insertVillage, type Village } from './create-village.js';
import { ownIncident, ownVillage } from './ownership.js';
import { readIncident, readVillage } from './village-view.js';

const MAX_VILLAGES = 5;

const villageName = line('o nome da vila', 40);

export const publicUrl = z
  .string('Informe o endereço.')
  .trim()
  .max(500, 'Endereço longo demais.')
  .refine((value) => URL.canParse(value), 'Escreva o endereço completo, com https:// no começo.')
  .transform((value) => new URL(value).href)
  .refine(
    (value) => isAllowedUrl(new URL(value)),
    'Use um endereço público, com http ou https e sem senha no meio.',
  );

const summaryOf = ({ id, name, slug, published }: Village) => ({ id, name, slug, published });

export function villageRoutes(app: App, { db, streams }: Services): void {
  app.get('/villages', async ({ userId }) =>
    (
      await db.select().from(villages).where(eq(villages.userId, userId)).orderBy(asc(villages.createdAt))
    ).map(summaryOf),
  );

  app.post(
    '/villages',
    { schema: { body: z.object({ name: villageName }) } },
    async ({ userId, body }, reply) => {
      reply.code(201);
      return summaryOf(await addVillage(db, userId, body.name));
    },
  );

  app.get('/villages/:id', { schema: byId }, async ({ userId, params }) =>
    readVillage(db, await ownVillage(db, userId, params.id), new Date(), 'owner'),
  );

  app.get('/villages/:id/events', { schema: byId }, async (request, reply) => {
    const village = await ownVillage(db, request.userId, request.params.id);
    streams.start(request, reply, village.id);
  });

  app.patch(
    '/villages/:id',
    {
      schema: { ...byId, body: z.object({ name: villageName, published: z.boolean() }).partial().strict() },
    },
    async ({ userId, params, body }) => {
      const village = await ownVillage(db, userId, params.id);
      if (Object.keys(body).length === 0) return summaryOf(village);
      const [updated] = await db.update(villages).set(body).where(eq(villages.id, village.id)).returning();
      return summaryOf(updated!);
    },
  );

  app.delete('/villages/:id', { schema: byId }, async ({ userId, params }, reply) => {
    const village = await ownVillage(db, userId, params.id);
    await db.delete(villages).where(eq(villages.id, village.id));
    return reply.code(204).send();
  });

  app.put(
    '/villages/:id/webhook',
    { schema: { ...byId, body: z.object({ url: publicUrl }) } },
    async ({ userId, params, body }) => {
      const village = await ownVillage(db, userId, params.id);
      const secret = createSecret();
      await db
        .update(villages)
        .set({ webhookUrl: body.url, webhookSecret: secret })
        .where(eq(villages.id, village.id));
      return { url: body.url, secret };
    },
  );

  app.delete('/villages/:id/webhook', { schema: byId }, async ({ userId, params }, reply) => {
    const village = await ownVillage(db, userId, params.id);
    await db
      .update(villages)
      .set({ webhookUrl: null, webhookSecret: null })
      .where(eq(villages.id, village.id));
    return reply.code(204).send();
  });

  app.get('/incidents/:id', { schema: byId }, async ({ userId, params }) =>
    readIncident(db, await ownIncident(db, userId, params.id), 'owner'),
  );
}

function addVillage(db: Database, userId: string, name: string): Promise<Village> {
  return db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
    const [owned] = await tx.select({ total: count() }).from(villages).where(eq(villages.userId, userId));
    if (owned!.total >= MAX_VILLAGES) {
      throw new HttpError(409, `Cada conta tem no máximo ${MAX_VILLAGES} vilas.`);
    }
    return insertVillage(tx, userId, name);
  });
}
