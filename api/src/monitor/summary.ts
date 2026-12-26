import { sql } from 'drizzle-orm';
import type { Database } from '../db/database.js';

const LOCK_ID = 8_144_207;

export async function summarize(db: Database, now: Date): Promise<void> {
  const at = sql`${now.toISOString()}::timestamptz`;
  await db.transaction(async (tx) => {
    const lock = await tx.execute(sql`select pg_try_advisory_xact_lock(${LOCK_ID}) as acquired`);
    if (!(lock as { rows: { acquired: boolean }[] }).rows[0]?.acquired) return;

    await tx.execute(sql`
      insert into check_hours (site_id, hour, total, failed, average_ms)
      select checks.site_id, date_trunc('hour', checked_at), count(*), count(*) filter (where not ok),
        round(avg(duration_ms) filter (where ok))
      from checks
      left join (select site_id, max(hour) as hour from check_hours group by site_id) as last
        on last.site_id = checks.site_id
      where checked_at < date_trunc('hour', ${at})
        and checked_at >= coalesce(last.hour, '-infinity')
      group by 1, 2
      on conflict (site_id, hour) do update
      set total = excluded.total, failed = excluded.failed, average_ms = excluded.average_ms`);
    await tx.execute(
      sql`delete from checks where checked_at < date_trunc('hour', ${at} - interval '7 days')`,
    );
    await tx.execute(sql`delete from check_hours where hour < ${at} - interval '91 days'`);
    await tx.execute(sql`
      delete from incidents using sites, villages
      where incidents.site_id = sites.id and sites.village_id = villages.id
        and sites.simulation is not null
        and incidents.started_at > villages.created_at
        and incidents.ended_at < ${at} - interval '1 hour'`);
  });
}
