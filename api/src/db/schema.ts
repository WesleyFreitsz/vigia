import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const moment = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const id = () => uuid().primaryKey().defaultRandom();

export const SITE_STATUSES = ['new', 'up', 'suspect', 'down'] as const;
export type SiteStatus = (typeof SITE_STATUSES)[number];

export const CAUSES = ['dns', 'tls', 'timeout', 'connection', 'http', 'text', 'blocked'] as const;
export type Cause = (typeof CAUSES)[number];

export const ENTRY_KINDS = [
  'failed',
  'confirmed',
  'cause',
  'recovered',
  'moved',
  'notified',
  'gave_up',
] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

export const users = pgTable('users', {
  id: id(),
  email: text().notNull().unique(),
  passwordHash: text('password_hash').notNull(),
});

export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: moment('expires_at').notNull(),
});

export const attempts = pgTable('attempts', {
  key: text().primaryKey(),
  count: integer().notNull(),
  resetAt: moment('reset_at').notNull(),
});

export const villages = pgTable(
  'villages',
  {
    id: id(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    slug: text().notNull().unique(),
    published: boolean().notNull().default(false),
    webhookUrl: text('webhook_url'),
    webhookSecret: text('webhook_secret'),
    createdAt: moment('created_at').notNull().defaultNow(),
  },
  (table) => [index('villages_user_idx').on(table.userId)],
);

export const sites = pgTable(
  'sites',
  {
    id: id(),
    villageId: uuid('village_id')
      .notNull()
      .references(() => villages.id, { onDelete: 'cascade' }),
    plot: smallint().notNull(),
    name: text().notNull(),
    url: text().notNull(),
    expectedText: text('expected_text'),
    intervalSeconds: integer('interval_seconds').notNull(),
    simulation: text(),
    status: text({ enum: SITE_STATUSES }).notNull().default('new'),
    failingSince: moment('failing_since'),
    cause: text({ enum: CAUSES }),
    statusCode: integer('status_code'),
    lastCheckedAt: moment('last_checked_at'),
    lastDurationMs: integer('last_duration_ms'),
    certExpiresAt: moment('cert_expires_at'),
    certWarnedFor: moment('cert_warned_for'),
    nextCheckAt: moment('next_check_at').notNull().defaultNow(),
    createdAt: moment('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('sites_village_plot_unique').on(table.villageId, table.plot),
    index('sites_next_check_idx').on(table.nextCheckAt),
  ],
);
export type Site = typeof sites.$inferSelect;

export const checks = pgTable(
  'checks',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    checkedAt: moment('checked_at').notNull(),
    ok: boolean().notNull(),
    durationMs: integer('duration_ms').notNull(),
    cause: text({ enum: CAUSES }),
    statusCode: integer('status_code'),
  },
  (table) => [index('checks_site_idx').on(table.siteId, table.checkedAt)],
);

export const checkHours = pgTable(
  'check_hours',
  {
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    hour: moment('hour').notNull(),
    total: integer().notNull(),
    failed: integer().notNull(),
    averageMs: integer('average_ms'),
  },
  (table) => [primaryKey({ columns: [table.siteId, table.hour] })],
);

export const incidents = pgTable(
  'incidents',
  {
    id: id(),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    startedAt: moment('started_at').notNull(),
    endedAt: moment('ended_at'),
    cause: text({ enum: CAUSES }).notNull(),
    statusCode: integer('status_code'),
  },
  (table) => [
    uniqueIndex('incidents_one_open_idx')
      .on(table.siteId)
      .where(sql`${table.endedAt} is null`),
    index('incidents_site_idx').on(table.siteId, table.startedAt),
  ],
);

export const incidentEntries = pgTable(
  'incident_entries',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    incidentId: uuid('incident_id')
      .notNull()
      .references(() => incidents.id, { onDelete: 'cascade' }),
    at: moment('at').notNull(),
    kind: text({ enum: ENTRY_KINDS }).notNull(),
    cause: text({ enum: CAUSES }),
    statusCode: integer('status_code'),
  },
  (table) => [index('incident_entries_idx').on(table.incidentId, table.at)],
);

export const deliveries = pgTable(
  'deliveries',
  {
    id: id(),
    villageId: uuid('village_id')
      .notNull()
      .references(() => villages.id, { onDelete: 'cascade' }),
    incidentId: uuid('incident_id').references(() => incidents.id, { onDelete: 'cascade' }),
    payload: jsonb().$type<WebhookPayload>().notNull(),
    attempts: integer().notNull().default(0),
    nextAttemptAt: moment('next_attempt_at').notNull(),
  },
  (table) => [index('deliveries_next_attempt_idx').on(table.nextAttemptAt)],
);
export type Delivery = typeof deliveries.$inferSelect;

export interface WebhookPayload {
  event: 'site.down' | 'site.up' | 'certificate.expiring';
  at: string;
  village: string;
  site: { name: string; url: string };
  incident?: { startedAt: string; endedAt: string | null; cause: Cause; statusCode: number | null };
  certificateExpiresAt?: string;
}
