import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { DrizzleQueryError } from 'drizzle-orm';
import { drizzle as drizzlePool } from 'drizzle-orm/node-postgres';
import { migrate as migratePool } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { Client, Pool } from 'pg';

export type Database = PgDatabase<PgQueryResultHKT, Record<string, never>>;

export interface Connection {
  db: Database;
  listen: (channel: string, onMessage: (payload: string) => void) => Promise<void>;
  close: () => Promise<void>;
}

const RECONNECT_MS = 2000;
const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));

export async function connect(databaseUrl: string): Promise<Connection> {
  return databaseUrl.startsWith('pglite:')
    ? connectPglite(databaseUrl.slice('pglite:'.length))
    : connectPostgres(databaseUrl);
}

async function connectPglite(dataDir: string): Promise<Connection> {
  const client = new PGlite(dataDir);
  const db = drizzlePglite(client);
  await migratePglite(db, { migrationsFolder });
  return {
    db,
    listen: async (channel, onMessage) => void (await client.listen(channel, onMessage)),
    close: () => client.close(),
  };
}

async function connectPostgres(connectionString: string): Promise<Connection> {
  const pool = new Pool({ connectionString });
  pool.on('error', (error) => console.error(error));
  const db = drizzlePool(pool);
  await migratePool(db, { migrationsFolder });

  let closing = false;
  let listener: Client | undefined;

  async function listen(channel: string, onMessage: (payload: string) => void): Promise<void> {
    const client = new Client({ connectionString });
    let retried = false;
    const retry = (error?: Error) => {
      if (error) console.error(error);
      if (closing || retried) return;
      retried = true;
      setTimeout(() => void listen(channel, onMessage), RECONNECT_MS).unref();
    };
    client.on('error', retry);
    client.on('end', () => retry());
    client.on('notification', ({ payload }) => onMessage(payload ?? ''));
    try {
      await client.connect();
      await client.query(`listen ${client.escapeIdentifier(channel)}`);
      listener = client;
    } catch (error) {
      retry(error as Error);
    }
  }

  return {
    db,
    listen,
    close: async () => {
      closing = true;
      await listener?.end();
      await pool.end();
    },
  };
}

const hasCode = (code: string) => (error: unknown) =>
  error instanceof DrizzleQueryError && (error.cause as { code?: string } | undefined)?.code === code;

export const isUniqueViolation = hasCode('23505');
