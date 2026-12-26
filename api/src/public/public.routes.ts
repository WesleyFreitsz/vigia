import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { App, Services } from '../app.js';
import { HttpError } from '../common/http-error.js';
import type { Database } from '../db/database.js';
import { incidents, sites, villages } from '../db/schema.js';
import type { Village } from '../villages/create-village.js';
import { readIncident, readTide, readVillage, TIDE_RANGES } from '../villages/village-view.js';

const slug = z.string().max(80);
const missing = () => new HttpError(404, 'Essa página não existe ou não está publicada.');

async function publishedVillage(db: Database, slug: string): Promise<Village> {
  const [village] = await db
    .select()
    .from(villages)
    .where(and(eq(villages.slug, slug), eq(villages.published, true)));
  if (!village) throw missing();
  return village;
}

export function publicRoutes(app: App, { db, streams }: Services): void {
  app.get('/public/:slug', { schema: { params: z.object({ slug }) } }, async ({ params }) =>
    readVillage(db, await publishedVillage(db, params.slug), new Date(), 'public'),
  );

  app.get('/public/:slug/events', { schema: { params: z.object({ slug }) } }, async (request, reply) => {
    const village = await publishedVillage(db, request.params.slug);
    streams.start(request, reply, village.id);
  });

  app.get(
    '/public/:slug/incidents/:id',
    { schema: { params: z.object({ slug, id: z.uuid('Endereço inválido.') }) } },
    async ({ params }) => {
      const village = await publishedVillage(db, params.slug);
      const [incident] = await db
        .select({ id: incidents.id })
        .from(incidents)
        .innerJoin(sites, eq(sites.id, incidents.siteId))
        .where(and(eq(incidents.id, params.id), eq(sites.villageId, village.id)));
      if (!incident) throw missing();
      return readIncident(db, incident.id, 'public');
    },
  );

  app.get(
    '/public/:slug/sites/:id/tide',
    {
      schema: {
        params: z.object({ slug, id: z.uuid('Endereço inválido.') }),
        querystring: z.object({ range: z.enum(TIDE_RANGES) }),
      },
    },
    async ({ params, query }) => {
      const village = await publishedVillage(db, params.slug);
      const [site] = await db
        .select({ id: sites.id })
        .from(sites)
        .where(and(eq(sites.id, params.id), eq(sites.villageId, village.id)));
      if (!site) throw missing();
      return readTide(db, site, query.range, new Date());
    },
  );
}
