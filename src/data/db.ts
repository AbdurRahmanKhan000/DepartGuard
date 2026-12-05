/**
 * Database access (Repository pattern: the one central database).
 *
 * The rest of the system talks to the small `Db` interface below and never to a
 * driver. Two drivers implement it:
 *   - PGlite (Postgres compiled to run inside Node) for local work and tests;
 *   - `pg` for a hosted Postgres, chosen when DATABASE_URL is set.
 * Both run the same SQL from db/migrations.
 */
import fs from "node:fs";
import path from "node:path";

export type Row = Record<string, unknown>;

export interface Db {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  /** Runs `fn` inside one transaction; everything is undone if it throws. */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  readonly kind: "pglite" | "postgres";
}

// PGlite ---------------------------------------------------------------------

type PgliteLike = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
  exec: (sql: string) => Promise<unknown>;
  transaction?: <T>(fn: (tx: PgliteLike) => Promise<T>) => Promise<T | undefined>;
  close?: () => Promise<void>;
};

function wrapPglite(client: PgliteLike, root: PgliteLike | null): Db {
  return {
    kind: "pglite",
    async query<T>(sql: string, params: unknown[] = []) {
      const res = await client.query(sql, params);
      return res.rows as T[];
    },
    async exec(sql: string) {
      await client.exec(sql);
    },
    async tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
      if (!client.transaction) return fn(this); // already inside a transaction
      return (await client.transaction(async (tx) => fn(wrapPglite({ query: tx.query.bind(tx), exec: tx.exec.bind(tx) }, null)))) as T;
    },
    async close() {
      if (root?.close) await root.close();
    },
  };
}

export async function openPglite(dataDir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { pg_trgm } = await import("@electric-sql/pglite/contrib/pg_trgm");
  if (dataDir) fs.mkdirSync(dataDir, { recursive: true });
  const client = (await PGlite.create({ dataDir, extensions: { pg_trgm } })) as unknown as PgliteLike;
  return wrapPglite(client, client);
}

// Hosted Postgres -------------------------------------------------------------

type PgClientLike = { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> };

function wrapPgClient(client: PgClientLike): Db {
  return {
    kind: "postgres",
    async query<T>(sql: string, params: unknown[] = []) {
      return (await client.query(sql, params)).rows as T[];
    },
    async exec(sql: string) {
      await client.query(sql);
    },
    async tx<T>(fn: (db: Db) => Promise<T>) {
      return fn(this);
    },
    async close() {},
  };
}

export async function openPostgres(connectionString: string): Promise<Db> {
  const pg = await import("pg");
  // Dates come back as text ("2026-12-31"), the same as the local driver is asked to give.
  pg.types.setTypeParser(1082, (v: string) => v);
  const ssl = /localhost|127\.0\.0\.1/.test(connectionString) ? undefined : { rejectUnauthorized: false };
  const pool = new pg.Pool({ connectionString, max: 5, ssl });
  return {
    kind: "postgres",
    async query<T>(sql: string, params: unknown[] = []) {
      return (await pool.query(sql, params)).rows as T[];
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
    async tx<T>(fn: (db: Db) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const out = await fn(wrapPgClient(client));
        await client.query("commit");
        return out;
      } catch (err) {
        await client.query("rollback").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

// Migrations -----------------------------------------------------------------

export function migrationsDir(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "db", "migrations");
}

/** Applies every SQL file in db/migrations that has not been applied yet, in name order. */
export async function migrate(db: Db, dir = migrationsDir()): Promise<string[]> {
  await db.exec(
    "create table if not exists schema_migration (name text primary key, applied_at timestamptz not null default now())",
  );
  const done = new Set((await db.query<{ name: string }>("select name from schema_migration")).map((r) => r.name));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = fs.readFileSync(path.join(/*turbopackIgnore: true*/ dir, file), "utf8");
    await db.tx(async (tx) => {
      await tx.exec(sql);
      await tx.query("insert into schema_migration (name) values ($1)", [file]);
    });
    applied.push(file);
  }
  return applied;
}

// The application's shared connection ------------------------------------------

const globalKey = Symbol.for("departguard.db");
type Holder = { [globalKey]?: Promise<Db> };

/** The one database connection of the running application. */
export function getDb(): Promise<Db> {
  const holder = globalThis as Holder;
  if (!holder[globalKey]) {
    holder[globalKey] = (async () => {
      const url = process.env.DATABASE_URL?.trim();
      if (url) return openPostgres(url); // migrations are run with `npm run db:migrate`
      const db = await openPglite(process.env.PGLITE_DATA_DIR?.trim() || path.join(/*turbopackIgnore: true*/ process.cwd(), ".data", "pglite"));
      await migrate(db);
      return db;
    })();
  }
  return holder[globalKey]!;
}
