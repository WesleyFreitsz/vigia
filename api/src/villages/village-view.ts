import { and, asc, desc, eq, gt, isNull, notInArray, or, sql } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import {
  type Cause,
  checkHours,
  checks,
  type EntryKind,
  incidentEntries,
  incidents,
  type Site,
  sites,
} from '../db/schema.js';
import type { SiteState } from '../live/live.js';
import { type History, historyStart, readHistory } from '../monitor/history.js';
import { readState } from '../monitor/record.js';
import type { Village } from './create-village.js';

const LOGBOOK_SIZE = 30;
const PRIVATE_ENTRIES: EntryKind[] = ['notified', 'gave_up'];

export interface SiteView extends SiteState, History {
  name: string;
  plot: number;
  intervalSeconds: number;
  url?: string;
  expectedText?: string | null;
}

export interface IncidentView {
  id: string;
  siteId: string;
  siteName: string;
  startedAt: Date;
  endedAt: Date | null;
  cause: Cause;
  statusCode: number | null;
}

export interface VillageView {
  id: string;
  name: string;
  slug: string;
  published: boolean;
  webhookUrl?: string | null;
  sites: SiteView[];
  incidents: IncidentView[];
}

const incidentColumns = {
  id: incidents.id,
  siteId: incidents.siteId,
  siteName: sites.name,
  startedAt: incidents.startedAt,
  endedAt: incidents.endedAt,
  cause: incidents.cause,
  statusCode: incidents.statusCode,
};

export async function readVillage(
  db: Database,
  village: Village,
  now: Date,
  audience: 'owner' | 'public',
): Promise<VillageView> {
  const [houses, recent] = await Promise.all([
    db.select().from(sites).where(eq(sites.villageId, village.id)).orderBy(asc(sites.plot)),
    db
      .select(incidentColumns)
      .from(incidents)
      .innerJoin(sites, eq(sites.id, incidents.siteId))
      .where(
        and(
          eq(sites.villageId, village.id),
          or(isNull(incidents.endedAt), gt(incidents.endedAt, historyStart(now))),
        ),
      )
      .orderBy(desc(incidents.startedAt)),
  ]);

  return {
    id: village.id,
    name: village.name,
    slug: village.slug,
    published: village.published,
    ...(audience === 'owner' && { webhookUrl: village.webhookUrl }),
    sites: houses.map((site) => ({
      ...readState(site),
      ...readHistory(
        recent.filter(({ siteId }) => siteId === site.id),
        site.createdAt,
        now,
      ),
      name: site.name,
      plot: site.plot,
      intervalSeconds: site.intervalSeconds,
      ...(audience === 'owner' && { url: site.url, expectedText: site.expectedText }),
    })),
    incidents: recent.slice(0, LOGBOOK_SIZE),
  };
}

export interface IncidentPage extends IncidentView {
  entries: { at: Date; kind: EntryKind; cause: Cause | null; statusCode: number | null }[];
}

export async function readIncident(
  db: Database,
  id: string,
  audience: 'owner' | 'public',
): Promise<IncidentPage> {
  const [incident] = await db
    .select(incidentColumns)
    .from(incidents)
    .innerJoin(sites, eq(sites.id, incidents.siteId))
    .where(eq(incidents.id, id));
  const entries = await db
    .select({
      at: incidentEntries.at,
      kind: incidentEntries.kind,
      cause: incidentEntries.cause,
      statusCode: incidentEntries.statusCode,
    })
    .from(incidentEntries)
    .where(
      and(
        eq(incidentEntries.incidentId, id),
        audience === 'public' ? notInArray(incidentEntries.kind, PRIVATE_ENTRIES) : undefined,
      ),
    )
    .orderBy(asc(incidentEntries.at), asc(incidentEntries.id));
  return { ...incident!, entries };
}

export const TIDE_RANGES = ['24h', '7d', '90d'] as const;
export type TideRange = (typeof TIDE_RANGES)[number];

export interface TidePoint {
  at: Date;
  ms: number | null;
}

export async function readTide(
  db: Database,
  site: Pick<Site, 'id'>,
  range: TideRange,
  now: Date,
): Promise<TidePoint[]> {
  const since = (hours: number) => new Date(now.getTime() - hours * 60 * 60 * 1000);
  if (range === '24h') {
    const slot = sql`date_bin('10 minutes', ${checks.checkedAt}, timestamptz '2000-01-01')`;
    return db
      .select({
        at: slot.mapWith(checks.checkedAt),
        ms: sql<number | null>`(avg(${checks.durationMs}) filter (where ${checks.ok}))::int`,
      })
      .from(checks)
      .where(and(eq(checks.siteId, site.id), gt(checks.checkedAt, since(24))))
      .groupBy(sql`1`)
      .orderBy(sql`1`);
  }
  if (range === '7d') {
    return db
      .select({ at: checkHours.hour, ms: checkHours.averageMs })
      .from(checkHours)
      .where(and(eq(checkHours.siteId, site.id), gt(checkHours.hour, since(7 * 24))))
      .orderBy(asc(checkHours.hour));
  }
  const day = sql`date_bin('1 day', ${checkHours.hour}, timestamptz '2000-01-01 03:00:00Z')`;
  const answered = sql`(${checkHours.total} - ${checkHours.failed})`;
  return db
    .select({
      at: day.mapWith(checkHours.hour),
      ms: sql<number | null>`(sum(${checkHours.averageMs} * ${answered}) / nullif(sum(${answered}), 0))::int`,
    })
    .from(checkHours)
    .where(and(eq(checkHours.siteId, site.id), gt(checkHours.hour, since(90 * 24))))
    .groupBy(sql`1`)
    .orderBy(sql`1`);
}
