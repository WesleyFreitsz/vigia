import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, lt } from 'drizzle-orm';
import { HttpError } from '../common/http-error.js';
import { type Database, isUniqueViolation } from '../db/database.js';
import { attempts, sessions, users } from '../db/schema.js';
import { insertVillage } from '../villages/create-village.js';
import { consumeAttempt, releaseAttempts } from './limiter.js';
import { hashPassword, verifyPassword } from './password.js';

export const SESSION_SECONDS = 30 * 24 * 60 * 60;
const MAX_PER_ADDRESS = 30;
const MAX_PER_ACCOUNT = 5;

export interface User {
  id: string;
  email: string;
}

export interface SignedIn {
  user: User;
  token: string;
}

interface Credentials {
  email: string;
  password: string;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function register(
  db: Database,
  { email, password }: Credentials,
  ip: string,
): Promise<SignedIn> {
  await consumeAttempt(db, ip, MAX_PER_ADDRESS);
  const passwordHash = await hashPassword(password);
  try {
    return await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({ email, passwordHash })
        .returning({ id: users.id, email: users.email });
      await insertVillage(tx, user!.id, 'Minha vila');
      return openSession(tx, user!);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'Já existe uma conta com esse e-mail.');
    throw error;
  }
}

export async function signIn(db: Database, { email, password }: Credentials, ip: string): Promise<SignedIn> {
  const accountKey = `${ip}|${email}`;
  await consumeAttempt(db, ip, MAX_PER_ADDRESS);
  await consumeAttempt(db, accountKey, MAX_PER_ACCOUNT);
  const [found] = await db.select().from(users).where(eq(users.email, email));
  const valid = await verifyPassword(password, found?.passwordHash);
  if (!valid || !found) throw new HttpError(401, 'E-mail ou senha incorretos.');
  await releaseAttempts(db, accountKey);
  await deleteExpired(db);
  return openSession(db, { id: found.id, email: found.email });
}

export async function findUserByToken(db: Database, token: string): Promise<User | null> {
  const [user] = await db
    .select({ id: users.id, email: users.email })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())));
  return user ?? null;
}

export async function signOut(db: Database, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

async function openSession(db: Database, user: User): Promise<SignedIn> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000);
  await db.insert(sessions).values({ tokenHash: hashToken(token), userId: user.id, expiresAt });
  return { user, token };
}

async function deleteExpired(db: Database): Promise<void> {
  const now = new Date();
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  await db.delete(attempts).where(lt(attempts.resetAt, now));
}
