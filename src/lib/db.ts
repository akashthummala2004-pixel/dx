import "server-only";
import fs from "node:fs";
import path from "node:path";

/**
 * Data access layer.
 *
 * - With DATABASE_URL set (Supabase / any Postgres) it uses postgres.js.
 * - Without it, it runs an embedded Postgres (PGlite) persisted in ./.data/pglite,
 *   so the whole platform works on a laptop with zero setup.
 *
 * Every request-scoped query runs through `tenant()`, which opens a transaction,
 * drops to the restricted `app_user` role and sets the tenant/user/role settings
 * that the RLS policies in db/migrations read. `system()` is reserved for login,
 * bootstrap and background dispatch.
 */

export type Row = Record<string, unknown>;
export interface Tx {
  q<T = Row>(text: string, params?: unknown[]): Promise<T[]>;
  one<T = Row>(text: string, params?: unknown[]): Promise<T | null>;
}
export interface Scope {
  institutionId: string;
  userId: string;
  role: string;
}

type Driver = {
  kind: "postgres" | "pglite";
  transaction<T>(fn: (raw: RawTx) => Promise<T>): Promise<T>;
};
type RawTx = (text: string, params?: unknown[]) => Promise<Row[]>;

const g = globalThis as unknown as { __mmDriver?: Promise<Driver> };

async function createDriver(): Promise<Driver> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    // Callers pass JSON parameters already stringified (as PGlite expects). postgres.js would JSON.stringify them
    // again, storing a quoted string instead of an object/array, so pass strings through untouched.
    const json = { to: 114, from: [114, 3802], serialize: (x: unknown) => (typeof x === "string" ? x : JSON.stringify(x)), parse: (x: string) => JSON.parse(x) };
    const sql = postgres(url, { max: 10, prepare: false, onnotice: () => {}, types: { json } });
    return {
      kind: "postgres",
      transaction: (fn) =>
        sql.begin(async (tx) => fn((text, params) => tx.unsafe(text, (params ?? []) as never[]) as unknown as Promise<Row[]>)) as unknown as Promise<never>,
    };
  }
  // On a real server a local database file can vanish on redeploy or restart, taking school data with it.
  // Refuse to start in production without DATABASE_URL unless someone explicitly opts in (e.g. a single-box trial).
  if (process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build" && process.env.ALLOW_EMBEDDED_DB !== "true")
    throw new Error("DATABASE_URL is not set. In production Mind Masters needs a real PostgreSQL database (e.g. Supabase, Mumbai region). Set DATABASE_URL, or ALLOW_EMBEDDED_DB=true for a throwaway trial only.");
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = path.join(process.cwd(), ".data", "pglite");
  fs.mkdirSync(dir, { recursive: true });
  const db = new PGlite(dir);
  await db.waitReady;
  // PGlite is single-connection: serialize transactions.
  let chain: Promise<unknown> = Promise.resolve();
  return {
    kind: "pglite",
    transaction<T>(fn: (raw: RawTx) => Promise<T>) {
      const run = chain.then(() =>
        db.transaction(async (tx) =>
          fn(async (text, params) => {
            if (!params?.length && /;\s*\S/.test(text)) {
              await tx.exec(text);
              return [];
            }
            return (await tx.query<Row>(text, params ?? [])).rows;
          }),
        ),
      );
      chain = run.catch(() => undefined);
      return run;
    },
  };
}

async function driver(): Promise<Driver> {
  if (!g.__mmDriver) {
    g.__mmDriver = (async () => {
      const d = await createDriver();
      await bootstrap(d);
      if (!process.env.DATABASE_URL) {
        // Embedded Postgres has no autovacuum worker, so planner statistics would never be
        // collected; stale stats make RLS-filtered joins pick terrible nested-loop plans.
        // (Hosted Postgres/Supabase runs autovacuum and doesn't need this.)
        const refresh = () => d.transaction((raw) => raw("analyze")).catch(() => undefined);
        await refresh();
        setInterval(refresh, 15 * 60_000).unref?.();
      }
      return d;
    })().catch((e) => {
      g.__mmDriver = undefined;
      throw e;
    });
  }
  return g.__mmDriver;
}

function wrap(raw: RawTx): Tx {
  // A transaction owns one connection: run its queries one at a time so callers may Promise.all freely.
  let chain: Promise<unknown> = Promise.resolve();
  const run = (text: string, params?: unknown[]) => {
    const p = chain.then(() => raw(text, params));
    chain = p.catch(() => undefined);
    return p;
  };
  return {
    q: (text, params) => run(text, params) as never,
    one: async (text, params) => ((await run(text, params))[0] ?? null) as never,
  };
}

/** Run queries as the signed-in user, inside their tenant, under RLS. */
export async function tenant<T>(scope: Scope, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const d = await driver();
  return d.transaction(async (raw) => {
    await raw(
      `select set_config('app.institution_id', $1, true), set_config('app.user_id', $2, true), set_config('app.role', $3, true)`,
      [scope.institutionId, scope.userId, scope.role],
    );
    await raw("set local role app_user");
    return fn(wrap(raw));
  });
}

/** Unscoped access (bypasses RLS). Only for auth, bootstrap and background jobs. */
export async function system<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const d = await driver();
  return d.transaction(async (raw) => fn(wrap(raw)));
}

export async function driverKind() {
  return (await driver()).kind;
}

/**
 * Applies db/migrations/NNN_*.sql in order, once each, recorded in schema_migrations.
 * A transaction-scoped advisory lock stops two server instances migrating at once.
 * Demo data is loaded only into a brand-new database, and only when SEED_DEMO=true
 * (default: on in development, off in production).
 */
async function bootstrap(d: Driver) {
  const dir = path.join(process.cwd(), "db", "migrations");
  const files = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
  const fresh = await d.transaction(async (raw) => {
    await raw("select pg_advisory_xact_lock(727274)");
    await raw("create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())");
    const hadTables = !!(await raw(`select to_regclass('public.institutions') as t`))[0]?.t;
    const done = new Set((await raw("select version from schema_migrations")).map((r) => String(r.version)));
    // databases created before migrations existed already contain 001
    if (hadTables && done.size === 0) {
      await raw("insert into schema_migrations (version) values ('001_init.sql')");
      done.add("001_init.sql");
    }
    for (const f of files) {
      if (done.has(f)) continue;
      // multi-statement script: no params → simple query protocol on both drivers
      await raw(fs.readFileSync(path.join(dir, f), "utf8"));
      await raw("insert into schema_migrations (version) values ($1)", [f]);
    }
    return !hadTables;
  });
  const seed = process.env.SEED_DEMO ? process.env.SEED_DEMO === "true" : process.env.NODE_ENV !== "production";
  if (fresh && seed) {
    const { seedDemo } = await import("./seed");
    await d.transaction(async (raw) => seedDemo(wrap(raw)));
  }
}

/** Insert many rows in one statement via json_populate_recordset. */
export async function bulkInsert(tx: Tx, table: string, rows: Row[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const list = cols.map((c) => `"${c}"`).join(",");
  for (let i = 0; i < rows.length; i += 2000) {
    const chunk = rows.slice(i, i + 2000);
    await tx.q(
      `insert into ${table} (${list}) select ${list} from json_populate_recordset(null::${table}, $1::json)`,
      [JSON.stringify(chunk)],
    );
  }
}
