import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import pg from "pg";
import { io as connect, type Socket } from "socket.io-client";
import { afterAll, beforeAll, expect, test } from "vitest";
import { env } from "../src/env.ts";
import { dropMember, publish, startRealtime, stopRealtime } from "../src/realtime.ts";
import { app, business } from "./helpers.ts";

// One copy of the API runs here. A plain database connection stands in for the other.
const server = createServer(app), other = new pg.Client({ connectionString: env.DATABASE_URL });
const heard: { from: string; room: string; topics?: string[] }[] = [];
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 30)); expect(ok()).toBe(true); };
const pass = (m: object) => other.query("select pg_notify('vyapar_live', $1)", [JSON.stringify({ from: "the-other-copy", ...m })]);
let url: string;

beforeAll(async () => {
  startRealtime(server);
  await new Promise<void>((r) => server.listen(0, r));
  url = `http://localhost:${(server.address() as AddressInfo).port}`;
  await other.connect(); other.on("notification", (n) => heard.push(JSON.parse(n.payload!))); await other.query("listen vyapar_live");
});
afterAll(async () => { await stopRealtime(); await other.end(); server.closeAllConnections(); await new Promise((r) => server.close(r)); });

test("a change reaches people connected to any copy of the API, once, and only in that shop", async () => {
  const a = await business(), b = await business(), got: Record<string, string[][]> = { a: [], b: [] };
  const open = (s: typeof a, k: string) => new Promise<Socket>((ok, no) => { const c = connect(url, { transports: ["websocket"], extraHeaders: { cookie: s.user.cookie }, auth: { orgId: s.orgId }, forceNew: true, reconnection: false }); c.on("changed", (x) => got[k]!.push(x)); c.once("connect", () => ok(c)); c.once("connect_error", no); });
  const [ca, cb] = await Promise.all([open(a, "a"), open(b, "b")]);

  publish(a.orgId, "stock");
  await until(() => heard.some((m) => m.room === `org:${a.orgId}` && m.topics?.[0] === "stock"));
  await pass({ room: `org:${a.orgId}`, topics: ["invoices"] });
  await until(() => got.a!.length >= 2);
  await new Promise((r) => setTimeout(r, 150));
  expect(got).toEqual({ a: [["stock"], ["invoices"]], b: [] });

  // Someone removed from the shop through the other copy is cut off here too.
  await pass({ room: `member:${a.orgId}:${a.user.userId}` });
  await until(() => ca.disconnected);
  expect(cb.connected).toBe(true);
  dropMember(b.orgId, b.user.userId);
  await until(() => cb.disconnected);
});
