import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { App, Services } from '../app.js';
import { HttpError } from '../common/http-error.js';
import { byId, line } from '../common/zod-provider.js';
import type { Database } from '../db/database.js';
import { incidentEntries, incidents, type Site, sites, villages } from '../db/schema.js';
import { ownSite, ownVillage } from './ownership.js';
import { readTide, TIDE_RANGES } from './village-view.js';
import { publicUrl } from './villages.routes.js';

const PLOTS = 12;

const siteSchema = z.object({
  name: line('o nome do site', 40),
  url: publicUrl,
  intervalMinutes: z.literal([1, 5, 15], 'Escolha 1, 5 ou 15 minutos.'),
  expectedText: z
    .string()
    .trim()
    .max(200, 'Use no máximo 200 caracteres.')
    .regex(/^\P{Cc}*$/u, 'Há um caractere inválido no texto.')
    .default('')
    .transform((text) => text || null),
});
type SiteInput = z.output<typeof siteSchema>;

const columnsOf = ({ intervalMinutes, ...input }: SiteInput) => ({
  ...input,
  intervalSeconds: intervalMinutes * 60,
});

export function siteRoutes(app: App, { db }: Services): void {
  app.post(
    '/villages/:id/sites',
    { schema: { ...byId, body: siteSchema } },
    async ({ userId, params, body }, reply) => {
      const village = await ownVillage(db, userId, params.id);
      reply.code(201);
      return addSite(db, village.id, body);
    },
  );

  app.put(
    '/sites/:id',
    { schema: { ...byId, body: siteSchema } },
    async ({ userId, params, body }, reply) => {
      await updateSite(db, await ownSite(db, userId, params.id), body);
      return reply.code(204).send();
    },
  );

  app.delete('/sites/:id', { schema: byId }, async ({ userId, params }, reply) => {
    const site = await ownSite(db, userId, params.id);
    await db.delete(sites).where(eq(sites.id, site.id));
    return reply.code(204).send();
  });

  app.get(
    '/sites/:id/tide',
    { schema: { ...byId, querystring: z.object({ range: z.enum(TIDE_RANGES) }) } },
    async ({ userId, params, query }) =>
      readTide(db, await ownSite(db, userId, params.id), query.range, new Date()),
  );
}

function addSite(db: Database, villageId: string, input: SiteInput): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    await tx.select({ id: villages.id }).from(villages).where(eq(villages.id, villageId)).for('update');
    const taken = await tx.select({ plot: sites.plot }).from(sites).where(eq(sites.villageId, villageId));
    const used = new Set(taken.map(({ plot }) => plot));
    const plot = Array.from({ length: PLOTS }, (_, index) => index).find((index) => !used.has(index));
    if (plot === undefined) throw new HttpError(409, `Cada vila tem no máximo ${PLOTS} casas.`);
    const [site] = await tx
      .insert(sites)
      .values({ ...columnsOf(input), villageId, plot })
      .returning({ id: sites.id });
    return site!;
  });
}

async function updateSite(db: Database, site: Site, input: SiteInput): Promise<void> {
  const now = new Date();
  const moved = input.url !== site.url;
  await db.transaction(async (tx) => {
    await tx
      .update(sites)
      .set({
        ...columnsOf(input),
        nextCheckAt: now,
        ...(moved && {
          status: 'new' as const,
          failingSince: null,
          cause: null,
          statusCode: null,
          certExpiresAt: null,
          certWarnedFor: null,
        }),
      })
      .where(eq(sites.id, site.id));
    if (!moved) return;
    const [incident] = await tx
      .update(incidents)
      .set({ endedAt: now })
      .where(and(eq(incidents.siteId, site.id), isNull(incidents.endedAt)))
      .returning();
    if (incident) {
      await tx.insert(incidentEntries).values({ incidentId: incident.id, at: now, kind: 'moved' });
    }
  });
}
