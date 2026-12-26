import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import {
  checks,
  deliveries,
  incidentEntries,
  incidents,
  type Site,
  sites,
  villages,
  type WebhookPayload,
} from '../db/schema.js';
import { announce, type SiteState } from '../live/live.js';
import type { ProbeResult } from './probe.js';
import { judge, secondsUntilNext } from './watch.js';

const SLOW_MS = 2000;
const CERTIFICATE_WARNING_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export function readState(site: Site): SiteState {
  return {
    id: site.id,
    status: site.status,
    slow: site.status === 'up' && (site.lastDurationMs ?? 0) >= SLOW_MS,
    cause: site.cause,
    statusCode: site.statusCode,
    lastCheckedAt: site.lastCheckedAt?.toISOString() ?? null,
    lastDurationMs: site.lastDurationMs,
    certExpiresAt: site.certExpiresAt?.toISOString() ?? null,
  };
}

export async function recordCheck(
  db: Database,
  claimed: Pick<Site, 'id' | 'nextCheckAt'>,
  result: ProbeResult,
  now: Date,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [before] = await tx
      .select()
      .from(sites)
      .where(and(eq(sites.id, claimed.id), eq(sites.nextCheckAt, claimed.nextCheckAt)))
      .for('update');
    if (!before) return false;

    const { cause, statusCode, durationMs } = result;
    const { status, change } = judge(before.status, cause !== null);
    const failingSince = cause ? (before.failingSince ?? now) : null;
    const certExpiresAt = result.certExpiresAt ?? before.certExpiresAt;
    const warnCertificate = needsWarning(certExpiresAt, before.certWarnedFor, now);

    await tx.insert(checks).values({
      siteId: before.id,
      checkedAt: now,
      ok: cause === null,
      durationMs,
      cause,
      statusCode,
    });
    const [site] = await tx
      .update(sites)
      .set({
        status,
        failingSince,
        cause,
        statusCode,
        certExpiresAt,
        certWarnedFor: warnCertificate ? certExpiresAt : before.certWarnedFor,
        lastCheckedAt: now,
        lastDurationMs: durationMs,
        nextCheckAt: new Date(now.getTime() + secondsUntilNext(status, before.intervalSeconds) * 1000),
      })
      .where(eq(sites.id, before.id))
      .returning();
    if (!site) return false;

    if (change === 'fell' && cause && failingSince) {
      const [incident] = await tx
        .insert(incidents)
        .values({ siteId: site.id, startedAt: failingSince, cause, statusCode })
        .returning();
      if (incident) {
        await tx.insert(incidentEntries).values([
          {
            incidentId: incident.id,
            at: failingSince,
            kind: 'failed',
            cause: before.cause,
            statusCode: before.statusCode,
          },
          { incidentId: incident.id, at: now, kind: 'confirmed', cause, statusCode },
        ]);
        await queueWebhook(tx, site, 'site.down', now, incident);
      }
    }

    if (status === 'down' && !change && (cause !== before.cause || statusCode !== before.statusCode)) {
      const [incident] = await tx.select().from(incidents).where(openIncidentOf(site.id));
      if (incident) {
        await tx
          .insert(incidentEntries)
          .values({ incidentId: incident.id, at: now, kind: 'cause', cause, statusCode });
      }
    }

    if (change === 'recovered') {
      const [incident] = await tx
        .update(incidents)
        .set({ endedAt: now })
        .where(openIncidentOf(site.id))
        .returning();
      if (incident) {
        await tx.insert(incidentEntries).values({ incidentId: incident.id, at: now, kind: 'recovered' });
        await queueWebhook(tx, site, 'site.up', now, incident);
      }
    }

    if (warnCertificate) await queueWebhook(tx, site, 'certificate.expiring', now);

    await announce(tx, { villageId: site.villageId, incident: change !== null, site: readState(site) });
    return true;
  });
}

const openIncidentOf = (siteId: string) => and(eq(incidents.siteId, siteId), isNull(incidents.endedAt));

function needsWarning(expiresAt: Date | null, warnedFor: Date | null, now: Date): boolean {
  if (!expiresAt || expiresAt.getTime() === warnedFor?.getTime()) return false;
  return expiresAt.getTime() - now.getTime() < CERTIFICATE_WARNING_DAYS * DAY_MS;
}

async function queueWebhook(
  db: Database,
  site: Site,
  event: WebhookPayload['event'],
  now: Date,
  incident?: typeof incidents.$inferSelect,
): Promise<void> {
  const [village] = await db.select().from(villages).where(eq(villages.id, site.villageId));
  if (!village?.webhookUrl) return;
  await db.insert(deliveries).values({
    villageId: village.id,
    incidentId: incident?.id,
    nextAttemptAt: now,
    payload: {
      event,
      at: now.toISOString(),
      village: village.name,
      site: { name: site.name, url: site.url },
      ...(incident && {
        incident: {
          startedAt: incident.startedAt.toISOString(),
          endedAt: incident.endedAt?.toISOString() ?? null,
          cause: incident.cause,
          statusCode: incident.statusCode,
        },
      }),
      ...(event === 'certificate.expiring' && { certificateExpiresAt: site.certExpiresAt?.toISOString() }),
    },
  });
}
