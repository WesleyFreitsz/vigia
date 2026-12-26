import { connect, type Connection } from '../db/database.js';
import { type Site, sites, users } from '../db/schema.js';
import { insertVillage, type Village } from '../villages/create-village.js';

export const memoryDatabase = (): Promise<Connection> => connect('pglite:memory://');

export async function seedVillage({ db }: Connection, email = 'dona@example.com'): Promise<Village> {
  const [user] = await db.insert(users).values({ email, passwordHash: '-' }).returning();
  return insertVillage(db, user!.id, 'Vila de teste');
}

export async function seedSite(
  { db }: Connection,
  villageId: string,
  changes: Partial<typeof sites.$inferInsert> = {},
): Promise<Site> {
  const [site] = await db
    .insert(sites)
    .values({
      villageId,
      plot: 0,
      name: 'Loja',
      url: 'https://loja.example/',
      intervalSeconds: 60,
      ...changes,
    })
    .returning();
  return site!;
}
