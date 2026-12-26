import { sql } from 'drizzle-orm';
import type { Connection, Database } from '../db/database.js';
import type { Cause, SiteStatus } from '../db/schema.js';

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

export interface LiveEvent {
  villageId: string;
  incident: boolean;
  site: SiteState;
}

type Listener = (event: Omit<LiveEvent, 'villageId'>) => void;

const CHANNEL = 'vigia';

export class Live {
  private readonly listeners = new Map<string, Set<Listener>>();

  static async open(connection: Connection): Promise<Live> {
    const live = new Live();
    await connection.listen(CHANNEL, (payload) => live.dispatch(JSON.parse(payload) as LiveEvent));
    return live;
  }

  subscribe(villageId: string, listener: Listener): () => void {
    const group = this.listeners.get(villageId) ?? new Set();
    this.listeners.set(villageId, group.add(listener));
    return () => {
      group.delete(listener);
      if (group.size === 0) this.listeners.delete(villageId);
    };
  }

  private dispatch({ villageId, ...event }: LiveEvent): void {
    this.listeners.get(villageId)?.forEach((listener) => listener(event));
  }
}

export async function announce(db: Database, event: LiveEvent): Promise<void> {
  await db.execute(sql`select pg_notify(${CHANNEL}, ${JSON.stringify(event)})`);
}
