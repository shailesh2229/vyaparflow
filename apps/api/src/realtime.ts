import { randomUUID } from "node:crypto";
import type { Server as HttpServer } from "node:http";
import pg from "pg";
import { Server } from "socket.io";
import { pool } from "./db/client.ts";
import { env } from "./env.ts";
import { requireMember, userFromCookie } from "./modules/session.ts";

let io: Server | null = null;

export function startRealtime(server: HttpServer) {
  io = new Server(server, { cors: { origin: env.WEB_ORIGIN, credentials: true }, serveClient: false });
  io.use(async (socket, next) => {
    try {
      const user = await userFromCookie(socket.handshake.headers.cookie);
      const orgId = String(socket.handshake.auth.orgId ?? "");
      if (!user || !/^[0-9a-f-]{36}$/i.test(orgId)) return next(new Error("unauthorized"));
      await requireMember(user, orgId);
      await socket.join([`org:${orgId}`, `member:${orgId}:${user.id}`, `user:${user.id}`]);
      next();
    } catch { next(new Error("unauthorized")); }
  });
  void listen();
}

/** Sent only after a commit. It names what changed; clients refetch through the API, so role checks still apply. */
export const publish = (orgId: string, ...topics: string[]) => tell({ room: `org:${orgId}`, topics });
export const dropMember = (orgId: string, userId: string) => tell({ room: `member:${orgId}:${userId}` });
export const dropUser = (userId: string) => tell({ room: `user:${userId}` });

/** With topics, says what changed. Without, ends the room's connections. */
type Message = { room: string; topics?: string[] };
const apply = ({ room, topics }: Message) => void (topics ? io?.to(room).emit("changed", topics) : io?.in(room).disconnectSockets(true));

// A host may run several copies of the API, and people in one shop can be connected to different ones. Postgres passes each message on to the other copies.
const CHANNEL = "vyapar_live", me = randomUUID();
let listener: pg.Client | null = null, stopped = false;
function tell(m: Message) {
  apply(m);
  if (io) pool.query("select pg_notify($1, $2)", [CHANNEL, JSON.stringify({ from: me, ...m })]).catch((e) => console.warn("live update not passed on:", e.message));
}
async function listen() {
  const c = new pg.Client({ connectionString: env.DATABASE_URL, keepAlive: true });
  let over = false;
  const again = () => { if (over) return; over = true; void c.end().catch(() => {}); if (!stopped) setTimeout(() => void listen(), 2000).unref(); };
  c.on("error", again).on("end", again);
  c.on("notification", (n) => { const m = JSON.parse(n.payload ?? "{}") as Message & { from: string }; if (m.from !== me) apply(m); });
  try { await c.connect(); await c.query(`listen ${CHANNEL}`); if (stopped) return void c.end(); listener = c; } catch { again(); }
}
export async function stopRealtime() { stopped = true; await listener?.end().catch(() => {}); listener = null; io = null; }
