import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';

export const CENTRAL = '00000000-0000-0000-0000-000000000001';
export const SHOWROOM = '00000000-0000-0000-0000-000000000002';
export const CONSIGNED = '00000000-0000-0000-0000-000000000003';

export const USERS = {
  admin: '10000000-0000-4000-8000-000000000001',
  seller: '10000000-0000-4000-8000-000000000002',
  store: '10000000-0000-4000-8000-000000000003',
  pending: '10000000-0000-4000-8000-000000000004',
  otherSeller: '10000000-0000-4000-8000-000000000005',
} as const;

type Row = Record<string, any>;

/**
 * The real schema: every file in supabase/migrations applied in order, once per test file.
 * Each test runs in a transaction that is rolled back, so tests cannot affect one another.
 */
export function useAppDatabase(seed = '') {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite({ extensions: { pgcrypto } });
    await db.exec(readFileSync('tests/support/legacySchema.sql', 'utf8'));
    for (const file of readdirSync('supabase/migrations').filter((name) => name.endsWith('.sql')).sort()) {
      try {
        await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
      } catch (error) {
        throw new Error(`${file}: ${(error as Error).message}`, { cause: error });
      }
    }
    await db.exec(`insert into profiles(id, full_name, role, is_approved) values
      ('${USERS.admin}', 'Admin', 'admin', true), ('${USERS.seller}', 'Seller', 'seller', true),
      ('${USERS.store}', 'Store', 'user', true), ('${USERS.pending}', 'Pending', 'user', false),
      ('${USERS.otherSeller}', 'Other seller', 'seller', true); ${seed}`);
  }, 90_000);
  beforeEach(async () => { await db.exec('begin'); });
  afterEach(async () => { await db.exec('rollback'); });
  afterAll(async () => { await db?.close(); });

  const rows = async <T = Row>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
  return {
    rows,
    exec: (sql: string) => db.exec(sql),
    /** First column of the first row. */
    value: async <T = any>(sql: string, params: unknown[] = []): Promise<T> =>
      Object.values((await rows(sql, params))[0] ?? {})[0] as T,
    /** Continue as a signed-in user, with that user's real database rights. */
    as: async (user: keyof typeof USERS) => {
      await db.exec(`reset role; select set_config('test.uid', '${USERS[user]}', true); set local role authenticated`);
    },
    asAnon: () => db.exec(`reset role; select set_config('test.uid', '', true); set local role anon`),
    asOwner: () => db.exec('reset role'),
    /** Runs a statement that must be refused and returns its error; the test can go on afterwards. */
    refused: async (sql: string, params: unknown[] = []): Promise<{ code: string; message: string }> => {
      await db.exec('savepoint refused');
      try {
        await db.query(sql, params);
      } catch (error) {
        await db.exec('rollback to savepoint refused');
        return error as { code: string; message: string };
      }
      throw new Error(`Expected the database to refuse: ${sql}`);
    },
  };
}

export const migrationsSql = () => readdirSync('supabase/migrations').sort()
  .map((file) => readFileSync(`supabase/migrations/${file}`, 'utf8')).join('\n');
