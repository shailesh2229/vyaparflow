import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, beforeAll, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "../src/db/client.ts";
import { env } from "../src/env.ts";
import { describe as say, report } from "../src/lib/monitor.ts";
import { app } from "./helpers.ts";

const got: string[] = []; let hook: Server;
beforeAll(async () => {
  hook = createServer((q, r) => { let b = ""; q.on("data", (x) => (b += x)).on("end", () => { got.push(JSON.parse(b).text); r.end(); }); });
  await new Promise<void>((ok) => hook.listen(0, ok));
  env.ERROR_WEBHOOK_URL = `http://localhost:${(hook.address() as AddressInfo).port}`;
});
afterAll(() => { env.ERROR_WEBHOOK_URL = undefined; hook.close(); });

it("announces a problem once, not every time it happens", async () => {
  await report("TypeError", "GET /somewhere"); await report("TypeError", "GET /somewhere"); await report("TypeError", "GET /elsewhere");
  expect(got).toEqual(["VyaparFlow: TypeError at GET /somewhere", "VyaparFlow: TypeError at GET /elsewhere"]);
});
it("never repeats what was in a failed query", async () => {
  const e = await db.execute(sql`select ${"Meera 98980 22002"}::int`).catch((e: unknown) => e);
  expect(String((e as Error).message)).toContain("Meera");
  expect(say(e)).not.toContain("Meera");
  expect(say(e)).toMatch(/22P02/);
});
it("takes a short report from a broken page, and nothing it could be tricked with", async () => {
  got.length = 0;
  const r = await request(app).post("/api/v1/client-errors").send({ name: "TypeError", message: "x is undefined", page: "/app/sales/0b9f0a52-1f0e-4f7a-9d55-2d9b8a3b1c11" });
  expect(r.status).toBe(204);
  await request(app).post("/api/v1/client-errors").send({ name: "<!channel> click https://bad.example", message: "x", page: "https://bad.example" });
  await expect.poll(() => got.length).toBe(2);
  expect(got).toEqual(["VyaparFlow: TypeError at the page /app/sales/:id", "VyaparFlow: Error at the page /"]);
});
it("lets only the scheduler start the nightly work", async () => {
  const go = (key?: string) => { const q = request(app).get("/api/v1/tasks/nightly"); return key ? q.set("Authorization", `Bearer ${key}`) : q; };
  expect((await go()).status).toBe(404);
  env.CRON_SECRET = "only-the-scheduler-knows";
  try {
    expect((await go()).status).toBe(404);
    expect((await go("only-the-scheduler-knowz")).status).toBe(404);
    expect((await go("only-the-scheduler-knows")).body).toEqual({ failed: 0 });
  } finally { env.CRON_SECRET = undefined; }
});
