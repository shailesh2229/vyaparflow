import path from "node:path";
import type { NextConfig } from "next";

if (process.argv.includes("build") && !process.env.NEXT_PUBLIC_SUPPORT_EMAIL) console.warn("\n⚠ NEXT_PUBLIC_SUPPORT_EMAIL is not set. The contact page will say the support address isn't ready yet.\n");
const api = process.env.API_URL ?? "http://localhost:4000";
export default {
  transpilePackages: ["@vyapar/shared"],
  // The browser tests build into a folder of their own, so they can run beside `npm run dev`. Docker needs the self-contained build.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  outputFileTracingRoot: path.resolve(import.meta.dirname, "../.."),
  // The browser only ever talks to this origin, so the session cookie stays first-party.
  rewrites: async () => [{ source: "/api/v1/:path*", destination: `${api}/api/v1/:path*` }],
  headers: async () => [
    { source: "/:path*", headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "Referrer-Policy", value: "same-origin" }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Strict-Transport-Security", value: "max-age=31536000" }] },
    { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
  ],
  devIndicators: false,
  agentRules: false,
} satisfies NextConfig;
