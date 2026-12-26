import { and, eq } from 'drizzle-orm';
import { notFound } from '../common/http-error.js';
import type { Database } from '../db/database.js';
import { incidents, type Site, sites, villages } from '../db/schema.js';
import type { Village } from './create-village.js';

export async function ownVillage(db: Database, userId: string, id: string): Promise<Village> {
  const [village] = await db
    .select()
    .from(villages)
    .where(and(eq(villages.id, id), eq(villages.userId, userId)));
  if (!village) throw notFound('Essa vila');
  return village;
}

export async function ownSite(db: Database, userId: string, id: string): Promise<Site> {
  const [found] = await db
    .select({ site: sites })
    .from(sites)
    .innerJoin(villages, eq(villages.id, sites.villageId))
    .where(and(eq(sites.id, id), eq(villages.userId, userId)));
  if (!found) throw notFound('Esse site');
  return found.site;
}

export async function ownIncident(db: Database, userId: string, id: string): Promise<string> {
  const [found] = await db
    .select({ id: incidents.id })
    .from(incidents)
    .innerJoin(sites, eq(sites.id, incidents.siteId))
    .innerJoin(villages, eq(villages.id, sites.villageId))
    .where(and(eq(incidents.id, id), eq(villages.userId, userId)));
  if (!found) throw notFound('Esse incidente');
  return found.id;
}
