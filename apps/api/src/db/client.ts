import { drizzle } from "drizzle-orm/node-postgres";
import { sql, type SQL } from "drizzle-orm";
import pg from "pg";
import { env } from "../env.ts";
import * as schema from "./schema.ts";

// int8 and numeric arrive as strings by default. Validation caps every amount far below 2^53, so numbers are exact here.
pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1700, Number);

// The home screen asks about fifteen things at once. Connections are kept between visitors, so the first one after a quiet spell doesn't wait for all of them to open.
export const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 15, idleTimeoutMillis: 5 * 60_000 });
// A database that sleeps or restarts drops idle connections. The pool opens new ones; without this line the server would stop instead.
pool.on("error", (e) => console.warn("idle database connection closed:", e.message));
export const db = drizzle(pool, { schema });
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Db = typeof db | Tx;
export * as t from "./schema.ts";

export async function rows<T>(q: Db, query: SQL): Promise<T[]> {
  return (await q.execute(query)).rows as T[];
}
/** Timestamp as an ISO string, for hand-written SQL. */
export const iso = (col: SQL | unknown) => sql`to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
