export type SiteStatus = 'new' | 'up' | 'suspect' | 'down';
export type Cause = 'dns' | 'tls' | 'timeout' | 'connection' | 'http' | 'text' | 'blocked';
export type EntryKind = 'failed' | 'confirmed' | 'cause' | 'recovered' | 'moved' | 'notified' | 'gave_up';

export interface SiteState {
  id: string;
  status: SiteStatus;
  slow: boolean;
  cause: Cause | null;
  statusCode: number | null;
  lastCheckedAt: string | null;
  lastDurationMs: number | null;
  certExpiresAt: string | null;
}

export interface Site extends SiteState {
  name: string;
  plot: number;
  intervalSeconds: number;
  days: (number | null)[];
  uptime: number | null;
  url?: string;
  expectedText?: string | null;
}

export interface Incident {
  id: string;
  siteId: string;
  siteName: string;
  startedAt: string;
  endedAt: string | null;
  cause: Cause;
  statusCode: number | null;
}

export interface IncidentEntry {
  at: string;
  kind: EntryKind;
  cause: Cause | null;
  statusCode: number | null;
}

export interface IncidentPage extends Incident {
  entries: IncidentEntry[];
}

export interface VillageSummary {
  id: string;
  name: string;
  slug: string;
  published: boolean;
}

export interface Village extends VillageSummary {
  webhookUrl?: string | null;
  sites: Site[];
  incidents: Incident[];
}

export interface LiveEvent {
  incident: boolean;
  site: SiteState;
}

export interface TidePoint {
  at: string;
  ms: number | null;
}

export type TideRange = '24h' | '7d' | '90d';

export interface SiteInput {
  name: string;
  url: string;
  intervalMinutes: 1 | 5 | 15;
  expectedText: string;
}
