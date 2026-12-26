import { timingSafeEqual } from "node:crypto";
import express from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { env } from "./env.ts";
import { chores } from "./jobs.ts";
import { AppError } from "./lib/errors.ts";
import { errorHandler } from "./lib/http.ts";
import { describe, report } from "./lib/monitor.ts";
import { auth } from "./modules/auth.ts";
import { docs } from "./modules/docs.ts";
import { contacts } from "./modules/contacts.ts";
import { expenses } from "./modules/expenses.ts";
import { invoices } from "./modules/invoices.ts";
import { locations } from "./modules/locations.ts";
import { misc } from "./modules/misc.ts";
import { organizations } from "./modules/organizations.ts";
import { products } from "./modules/products.ts";
import { purchases } from "./modules/purchases.ts";
import { reports } from "./modules/reports.ts";
import { subscriptions, webhook } from "./modules/subscriptions.ts";

export function createApp() {
  const app = express();
  app.set("trust proxy", "loopback, linklocal, uniquelocal");
  app.disable("x-powered-by");
  app.use(helmet());
  if (env.NODE_ENV !== "test") app.use(pinoHttp({
    level: env.production ? "info" : "warn",
    serializers: { req: (r) => ({ method: r.method, url: String(r.url).split("?")[0] }), res: (r) => ({ status: r.statusCode }) },
    customLogLevel: (_q, res, err) => (err || res.statusCode >= 500 ? "error" : "info"),
  }));
  const api = express.Router();
  api.use(webhook);
  // Cookies are SameSite=Lax; this also refuses writes a browser sends from another site.
  api.use((req, _res, next) => {
    const origin = req.headers.origin;
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && origin && origin !== env.WEB_ORIGIN) throw new AppError(403, "bad_origin", "This request came from another site.");
    next();
  });
  api.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  api.use(express.json({ limit: "2mb" }));
  api.use(docs);
  api.get("/tasks/nightly", async (req, res) => {
    const given = Buffer.from(req.headers.authorization ?? ""), want = Buffer.from(`Bearer ${env.CRON_SECRET}`);
    if (!env.CRON_SECRET || given.length !== want.length || !timingSafeEqual(given, want)) throw new AppError(404, "not_found", "There is nothing at this address.");
    let failed = 0;
    await chores((e) => { failed++; console.error("nightly:", e); void report(describe(e), "nightly"); });
    res.status(failed ? 500 : 200).json({ failed });
  });
  for (const r of [auth, organizations, locations, products, invoices, contacts, purchases, expenses, reports, subscriptions, misc]) api.use(r);
  app.use("/api/v1", api);
  app.use((_req, _res, next) => next(new AppError(404, "not_found", "There is nothing at this address.")));
  app.use(errorHandler);
  return app;
}
