import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, pool } from "./client.ts";

export const runMigrations = () => migrate(db, { migrationsFolder: fileURLToPath(new URL("./migrations", import.meta.url)) });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await runMigrations();
  await pool.end();
  console.log("Database is up to date.");
}
