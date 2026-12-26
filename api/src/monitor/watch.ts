import type { SiteStatus } from '../db/schema.js';

const RETRY_SECONDS = 10;
const RECOVERY_SECONDS = 60;

export interface Verdict {
  status: SiteStatus;
  change: 'fell' | 'recovered' | null;
}

export function judge(status: SiteStatus, failed: boolean): Verdict {
  if (!failed) return { status: 'up', change: status === 'down' ? 'recovered' : null };
  if (status === 'suspect') return { status: 'down', change: 'fell' };
  return { status: status === 'down' ? 'down' : 'suspect', change: null };
}

export function secondsUntilNext(status: SiteStatus, intervalSeconds: number): number {
  if (status === 'suspect') return Math.min(RETRY_SECONDS, intervalSeconds);
  if (status === 'down') return Math.min(RECOVERY_SECONDS, intervalSeconds);
  return intervalSeconds;
}
