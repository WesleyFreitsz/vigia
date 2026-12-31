import { fileURLToPath } from 'node:url';
import { DrizzleQueryError } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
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
  const [{ PGlite }, { drizzle }, { migrate }] = await Promise.all([
    import('@electric-sql/pglite'),
    import('drizzle-orm/pglite'),
    import('drizzle-orm/pglite/migrator'),
  ]);
  const client = new PGlite(dataDir);
  const db = drizzle(client);
  await migrate(db, { migrationsFolder });
  return {
    db,
    listen: async (channel, onMessage) => void (await client.listen(channel, onMessage)),
    close: () => client.close(),
  };
}

async function connectPostgres(connectionString: string): Promise<Connection> {
  const pool = new Pool({ connectionString });
  pool.on('error', (error) => console.error(error));
  const db = drizzle(pool);
  await migrate(db, { migrationsFolder });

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
