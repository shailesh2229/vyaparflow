import { createServer } from "node:http";
import { createApp } from "./app.ts";
import { pool } from "./db/client.ts";
import { env } from "./env.ts";
import { startWorker } from "./jobs.ts";
import { describe, report } from "./lib/monitor.ts";
import { startRealtime, stopRealtime } from "./realtime.ts";

const server = createServer(createApp());
startRealtime(server);
const stopWorker = startWorker((e) => { console.error("worker:", e); void report(describe(e), "worker"); });
// Nothing should get this far. If it does, say so before the host restarts the server.
for (const kind of ["uncaughtException", "unhandledRejection"] as const) process.on(kind, (e) => { console.error(`${kind}:`, e); void report(describe(e), kind).finally(() => process.exit(1)); });
server.listen(env.API_PORT, () => console.log(`API ready on http://localhost:${env.API_PORT}`));

let closing = false;
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => {
  if (closing) return;
  closing = true;
  stopWorker();
  void stopRealtime();
  server.closeAllConnections();
  server.close(() => void pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(0), 3000).unref();
});
