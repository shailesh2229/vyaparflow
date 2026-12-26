import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { connect } from "node:net";
import path from "node:path";

export const inUse = (port) => new Promise((ok) => { const s = connect(port, "127.0.0.1").on("connect", () => (s.destroy(), ok(true))).on("error", () => ok(false)); });
/** Other projects, and VyaparFlow itself during tests, may already hold a port. */
export async function freePort(from) { while (await inUse(from)) from++; return from; }

/** A real Postgres, installed by npm and run from a project folder. No Docker needed. */
export async function startPostgres({ dir, port, database, persistent = true }) {
  const server = new EmbeddedPostgres({ databaseDir: dir, user: "vyapar", password: "vyapar", port, persistent, onLog: () => {}, onError: () => {}, initdbFlags: ["--encoding=UTF8", "--locale=C"] });
  if (!existsSync(path.join(dir, "PG_VERSION"))) await server.initialise();
  await server.start();
  const client = server.getPgClient();
  await client.connect();
  const { rowCount } = await client.query("select 1 from pg_database where datname = $1", [database]);
  if (!rowCount) await client.query(`create database "${database}"`);
  await client.end();
  return { url: `postgres://vyapar:vyapar@localhost:${port}/${database}`, stop: () => server.stop() };
}
