import { asc, inArray, lte } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { type Site, sites } from '../db/schema.js';
import { probe, type ProbeResult } from './probe.js';
import { recordCheck } from './record.js';
import { simulate } from './simulation.js';
import { summarize } from './summary.js';
import { claimDeliveries, deliver } from './webhooks.js';

const TICK_MS = 1000;
const MAX_RUNNING = 20;
const CLAIM_MS = 30_000;
const SUMMARY_EVERY_MS = 10 * 60_000;

export type Check = (site: Site, now: Date) => Promise<ProbeResult>;

const checkSite: Check = async (site, now) =>
  site.simulation ? simulate(site.simulation, now) : probe(site);

export async function claimSites(db: Database, now: Date, limit: number): Promise<Site[]> {
  if (limit <= 0) return [];
  return db.transaction(async (tx) => {
    const due = await tx
      .select({ id: sites.id })
      .from(sites)
      .where(lte(sites.nextCheckAt, now))
      .orderBy(asc(sites.nextCheckAt))
      .limit(limit)
      .for('update', { skipLocked: true });
    if (due.length === 0) return [];
    return tx
      .update(sites)
      .set({ nextCheckAt: new Date(now.getTime() + CLAIM_MS) })
      .where(
        inArray(
          sites.id,
          due.map(({ id }) => id),
        ),
      )
      .returning();
  });
}

export class Scheduler {
  private readonly running = new Set<Promise<void>>();
  private timer: NodeJS.Timeout | undefined;
  private ticking: Promise<void> = Promise.resolve();
  private summaryDueAt = 0;
  private stopped = false;

  constructor(
    private readonly db: Database,
    private readonly check: Check = checkSite,
  ) {}

  start(): void {
    this.ticking = this.tick(new Date())
      .then(() => undefined)
      .catch((error: unknown) => console.error(error))
      .finally(() => {
        if (!this.stopped) this.timer = setTimeout(() => this.start(), TICK_MS);
      });
  }

  async tick(now: Date): Promise<number> {
    const due = await claimSites(this.db, now, MAX_RUNNING - this.running.size);
    for (const site of due) this.track(this.checkAndRecord(site, now));
    const pending = await claimDeliveries(this.db, now, MAX_RUNNING - this.running.size);
    for (const delivery of pending) this.track(deliver(this.db, delivery, now));
    if (now.getTime() >= this.summaryDueAt) {
      this.summaryDueAt = now.getTime() + SUMMARY_EVERY_MS;
      await summarize(this.db, now);
    }
    return due.length + pending.length;
  }

  async settle(): Promise<void> {
    await Promise.all(this.running);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    await this.ticking;
    clearTimeout(this.timer);
    await this.settle();
  }

  private async checkAndRecord(site: Site, now: Date): Promise<void> {
    await recordCheck(this.db, site, await this.check(site, now), now);
  }

  private track(work: Promise<void>): void {
    const tracked = work
      .catch((error: unknown) => console.error(error))
      .finally(() => this.running.delete(tracked));
    this.running.add(tracked);
  }
}
