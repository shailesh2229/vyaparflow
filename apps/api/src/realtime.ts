import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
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
}

/** Sent only after a commit. It names what changed; clients refetch through the API, so role checks still apply. */
export const publish = (orgId: string, ...topics: string[]) => void io?.to(`org:${orgId}`).emit("changed", topics);
export const dropMember = (orgId: string, userId: string) => void io?.in(`member:${orgId}:${userId}`).disconnectSockets(true);
export const dropUser = (userId: string) => void io?.in(`user:${userId}`).disconnectSockets(true);
