import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** A throwaway Postgres per run. Set TEST_DATABASE_URL to use an empty database of your own, as CI does. */
export default async function setup() {
  let stop = async () => {};
  let url = process.env.TEST_DATABASE_URL;
  if (!url) {
    // @ts-expect-error plain JS helper
    const { freePort, startPostgres } = await import("../../../scripts/postgres.mjs");
    const dir = mkdtempSync(path.join(tmpdir(), "vyapar-test-"));
    const pg = await startPostgres({ dir: path.join(dir, "pg"), port: await freePort(5450), database: "vyapar_test", persistent: false });
    url = pg.url as string;
    stop = async () => { await pg.stop(); rmSync(dir, { recursive: true, force: true }); };
  }
  process.env.DATABASE_URL = url;
  const api = fileURLToPath(new URL("..", import.meta.url));
  execFileSync(path.join(api, "../../node_modules/.bin/tsx"), ["src/db/migrate.ts"], { cwd: api, env: { ...process.env, DATABASE_URL: url, NODE_ENV: "test" } });
  return stop;
}
