import { Router } from "express";
import helmet from "helmet";
import { createRequire } from "node:module";
import path from "node:path";
import { openApi } from "../lib/http.ts";

/** Swagger UI, served from our own files so it works offline and sends nothing to a CDN. */
const dist = path.dirname(createRequire(import.meta.url).resolve("swagger-ui-dist/package.json"));
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>VyaparFlow API</title><link rel="stylesheet" href="/api/v1/docs/swagger-ui.css"><link rel="icon" href="data:,"><style>body{margin:0;background:#fff}.topbar{display:none}.swagger-ui .info{margin:32px 0}</style></head><body><div id="ui"></div><script src="/api/v1/docs/swagger-ui-bundle.js"></script><script src="/api/v1/docs/start.js"></script></body></html>`;

export const docs = Router();
docs.get("/openapi.json", (_req, res) => void res.json(openApi()));
docs.use("/docs", helmet({ contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", "data:"], frameAncestors: ["'none'"] } } }));
docs.get("/docs", (_req, res) => void res.type("html").send(PAGE));
docs.get("/docs/start.js", (_req, res) => void res.type("js").send(`SwaggerUIBundle({ url: "/api/v1/openapi.json", dom_id: "#ui", docExpansion: "none", filter: true, tagsSorter: "alpha", validatorUrl: null, deepLinking: true });`));
for (const f of ["swagger-ui.css", "swagger-ui-bundle.js"]) docs.get(`/docs/${f}`, (_req, res) => res.sendFile(path.join(dist, f)));
