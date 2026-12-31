import { and, eq, inArray, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm';
import type { Database } from './db/database.js';
import { type Cause, checkHours, checks, incidentEntries, incidents, sites, villages } from './db/schema.js';
import { simulate } from './monitor/simulation.js';

const SLUG = 'demo';
const INTERVAL_SECONDS = 12;
const STAGGER_MS = 2000;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const ASLEEP_MS = 2 * MINUTE_MS;

const houses = [
  { name: 'Padaria da Praça', simulation: 'padaria' },
  { name: 'Correio da Ilha', simulation: 'correio' },
  { name: 'Ateliê de Velas', simulation: 'velas' },
  { name: 'Pousada Maré Alta', simulation: 'pousada' },
  { name: 'Rádio do Porto', simulation: 'radio' },
  { name: 'Escola de Remo', simulation: 'escola' },
];

const pastOutages: [
  house: number,
  daysAgo: number,
  minutes: number,
  cause: Cause,
  statusCode: number | null,
][] = [
  [1, 3, 42, 'http', 502],
  [4, 9, 118, 'timeout', null],
  [2, 16, 25, 'tls', null],
  [1, 24, 9, 'http', 503],
  [3, 31, 260, 'dns', null],
  [4, 47, 14, 'connection', null],
  [5, 58, 71, 'http', 500],
  [1, 72, 33, 'timeout', null],
];

function sample(simulation: string, from: number, count: number, stepMs: number) {
  return Array.from({ length: count }, (_, index) => {
    const at = new Date(from + index * stepMs + ((index * 97) % 149) * 1000);
    return { at, ...simulate(simulation, at) };
  }).filter(({ cause }) => cause === null);
}

export async function ensureDemo(db: Database, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    const [village] = await tx
      .insert(villages)
      .values({ name: 'Vila de demonstração', slug: SLUG, published: true, createdAt: now })
      .onConflictDoNothing({ target: villages.slug })
      .returning();
    if (!village) return;

    const start = new Date(now.getTime() - 90 * DAY_MS);
    const built = await tx
      .insert(sites)
      .values(
        houses.map((house, plot) => ({
          ...house,
          plot,
          villageId: village.id,
          url: `https://${house.simulation}.example`,
          intervalSeconds: INTERVAL_SECONDS,
          nextCheckAt: new Date(now.getTime() + plot * STAGGER_MS),
          createdAt: start,
        })),
      )
      .returning({ id: sites.id, plot: sites.plot, simulation: sites.simulation });
    const bySlot = new Map(built.map((site) => [site.plot, site.id]));

    const lastHour = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS - HOUR_MS;
    for (const { id, simulation } of built) {
      await tx.insert(checkHours).values(
        Array.from({ length: 90 * 24 }, (_, index) => {
          const hour = lastHour - index * HOUR_MS;
          const answers = sample(simulation!, hour, 10, 6 * MINUTE_MS);
          const total = answers.reduce((sum, { durationMs }) => sum + durationMs, 0);
          return {
            siteId: id,
            hour: new Date(hour),
            total: 300,
            failed: 0,
            averageMs: Math.round(total / answers.length),
          };
        }),
      );
      await tx.insert(checks).values(
        sample(simulation!, now.getTime() - DAY_MS, 24 * 24, 2.5 * MINUTE_MS).map(
          ({ at, durationMs, statusCode }) => ({
            siteId: id,
            checkedAt: at,
            ok: true,
            durationMs,
            statusCode,
          }),
        ),
      );
    }

    for (const [house, daysAgo, minutes, cause, statusCode] of pastOutages) {
      const startedAt = new Date(now.getTime() - daysAgo * DAY_MS - house * 97 * MINUTE_MS);
      const endedAt = new Date(startedAt.getTime() + minutes * MINUTE_MS);
      const [incident] = await tx
        .insert(incidents)
        .values({ siteId: bySlot.get(house)!, startedAt, endedAt, cause, statusCode })
        .returning({ id: incidents.id });
      await tx.insert(incidentEntries).values([
        { incidentId: incident!.id, at: startedAt, kind: 'failed', cause, statusCode },
        {
          incidentId: incident!.id,
          at: new Date(startedAt.getTime() + 10_000),
          kind: 'confirmed',
          cause,
          statusCode,
        },
        { incidentId: incident!.id, at: endedAt, kind: 'recovered' },
      ]);
    }
  });
}

export async function wakeDemo(db: Database, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    const woken = await tx
      .update(sites)
      .set({
        status: 'new',
        failingSince: null,
        cause: null,
        statusCode: null,
        nextCheckAt: sql`${now.toISOString()}::timestamptz + ${sites.plot} * ${STAGGER_MS} * interval '1 ms'`,
      })
      .where(
        and(
          isNotNull(sites.simulation),
          ne(sites.status, 'new'),
          lt(sites.lastCheckedAt, new Date(now.getTime() - ASLEEP_MS)),
        ),
      )
      .returning({ id: sites.id });
    if (woken.length === 0) return;
    await tx.delete(incidents).where(
      and(
        isNull(incidents.endedAt),
        inArray(
          incidents.siteId,
          woken.map(({ id }) => id),
        ),
      ),
    );
  });
}

export async function removeDemo(db: Database): Promise<void> {
  await db.delete(villages).where(eq(villages.slug, SLUG));
}
