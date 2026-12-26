import { can, toCsv, type Permission } from "@vyapar/shared";
import type { NextFunction, Request, Response, Router } from "express";
import { z, type ZodType } from "zod";
import { COOKIE, requireMember, requireUser } from "../modules/session.ts";
import type { Ctx } from "./context.ts";
import { AppError, forbidden } from "./errors.ts";
import { describe, report } from "./monitor.ts";

export type User = { id: string; name: string; email: string; emailVerifiedAt: Date | null; isPlatformAdmin: boolean; isDemo: boolean; sessionId: string };
type Method = "get" | "post" | "patch" | "delete";
type Base = { req: Request; res: Response; params: Record<string, string> };
type Spec<B extends ZodType, Q extends ZodType> = { summary: string; body?: B; query?: Q; status?: number };
type In<B extends ZodType, Q extends ZodType> = { body: z.output<B>; query: z.output<Q> };

export const registry: { method: Method; path: string; summary: string; access: string; body?: ZodType; query?: ZodType }[] = [];

function parse<T extends ZodType>(schema: T | undefined, value: unknown): z.output<T> {
  if (!schema) return undefined as z.output<T>;
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const fields: Record<string, string> = {};
  for (const i of r.error.issues) fields[i.path.join(".") || "form"] ??= i.message;
  throw new AppError(422, "invalid", Object.values(fields)[0] ?? "Check the form and try again.", fields);
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `guard` runs before the body is even looked at, so a stranger learns nothing from validation messages. */
function mount<B extends ZodType, Q extends ZodType, G>(router: Router, method: Method, path: string, access: string, spec: Spec<B, Q>, guard: (i: Base) => Promise<G>, run: (i: Base & In<B, Q> & G) => Promise<unknown>) {
  registry.push({ method, path, summary: spec.summary, access, body: spec.body, query: spec.query });
  router[method](path, async (req: Request, res: Response) => {
    const params = req.params as Record<string, string>;
    for (const [k, v] of Object.entries(params)) if ((k === "id" || k === "orgId" || k.endsWith("Id")) && !UUID.test(v)) throw new AppError(404, "not_found", "That was not found.");
    const granted = await guard({ req, res, params });
    const out = await run({ ...granted, req, res, params, body: parse(spec.body, req.body ?? {}), query: parse(spec.query, req.query) });
    if (!res.headersSent) out === undefined ? res.status(204).end() : res.status(spec.status ?? 200).json(out);
  });
}

/** Open to anyone. */
export const open = (router: Router) => <B extends ZodType, Q extends ZodType>(m: Method, path: string, spec: Spec<B, Q>, run: (i: Base & In<B, Q>) => Promise<unknown>) =>
  mount(router, m, path, "public", spec, async () => ({}), run);

/** Needs a signed-in user. */
export const authed = (router: Router) => <B extends ZodType, Q extends ZodType>(m: Method, path: string, spec: Spec<B, Q>, run: (i: Base & In<B, Q> & { user: User }) => Promise<unknown>) =>
  mount(router, m, path, "signed in", spec, async ({ req }) => ({ user: await requireUser(req) }), run);

/** Needs an active membership of :orgId whose role holds `permission`. Handlers can only reach data through `ctx`. */
export const tenant = (router: Router) => <B extends ZodType, Q extends ZodType>(m: Method, path: string, permission: Permission, spec: Spec<B, Q>, run: (i: Base & In<B, Q> & { ctx: Ctx; user: User }) => Promise<unknown>) =>
  mount(router, m, `/organizations/:orgId${path}`, permission, spec, async ({ req, params }) => {
    const user = await requireUser(req);
    const ctx = await requireMember(user, params.orgId!);
    if (!can(ctx.role, permission)) throw forbidden();
    return { ctx, user };
  }, run);

export function sendCsv(res: Response, name: string, data: (string | number | null | undefined)[][]) {
  res.type("text/csv").attachment(`${name}.csv`).send(toCsv(data));
}

export function errorHandler(err: any, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) return void res.status(err.status).json({ error: { code: err.code, message: err.message, fields: err.fields } });
  if (err?.type === "entity.too.large") return void res.status(413).json({ error: { code: "too_large", message: "That file is too large. The limit is 2 MB." } });
  if (err?.type === "entity.parse.failed") return void res.status(400).json({ error: { code: "bad_json", message: "The request could not be read." } });
  (req as any).log?.error({ err }, "unhandled");
  void report(describe(err), `${req.method} ${req.path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id")}`);
  res.status(500).json({ error: { code: "server_error", message: "Something went wrong on our side. Nothing was saved. Please try again." } });
}

/** Builds the OpenAPI document from the same schemas that validate requests, so the two can't drift. */
export function openApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  const schema = (s: ZodType) => z.toJSONSchema(s, { unrepresentable: "any", io: "input" });
  for (const r of registry) {
    const url = r.path.replace(/:(\w+)/g, "{$1}");
    (paths[url] ??= {})[r.method] = {
      summary: r.summary, description: `Access: ${r.access}`, tags: [url.replace("/organizations/{orgId}", "").split("/")[1] || "organizations"],
      parameters: [
        ...[...r.path.matchAll(/:(\w+)/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } })),
        ...(r.query ? Object.entries((schema(r.query) as any).properties ?? {}).map(([name, s]) => ({ name, in: "query", schema: s })) : []),
      ],
      ...(r.access === "public" ? {} : { security: [{ session: [] }] }),
      ...(r.body ? { requestBody: { content: { "application/json": { schema: schema(r.body) } } } } : {}),
      responses: { 200: { description: "OK" }, 401: { description: "Not signed in" }, 403: { description: "Role not allowed" }, 422: { description: "Validation failed" } },
    };
  }
  return {
    openapi: "3.1.0", servers: [{ url: "/api/v1" }], paths,
    info: { title: "VyaparFlow API", version: "1.0.0", description: "Money is in paise and quantities have up to three decimals. Sign in with POST /auth/login, or POST /auth/demo on a demo server; the session cookie is then sent with every request, including the ones made from this page." },
    components: { securitySchemes: { session: { type: "apiKey", in: "cookie", name: COOKIE } } },
  };
}
