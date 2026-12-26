import { randomBytes } from 'node:crypto';
import type { Database } from '../db/database.js';
import { villages } from '../db/schema.js';

export type Village = typeof villages.$inferSelect;

export function createSlug(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${base || 'vila'}-${randomBytes(4).toString('hex')}`;
}

export async function insertVillage(db: Database, userId: string, name: string): Promise<Village> {
  const [village] = await db
    .insert(villages)
    .values({ userId, name, slug: createSlug(name) })
    .returning();
  return village!;
}
