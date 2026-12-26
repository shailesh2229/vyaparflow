// Checks a deployed copy from the outside: npm run check:live -- https://shop.yourdomain.com
// It only reads, apart from one demo sign-in that it ends again.
const arg = process.argv[2];
if (!arg || !URL.canParse(arg)) { console.error("Give the web app's address: npm run check:live -- https://shop.yourdomain.com"); process.exit(1); }
const base = new URL(arg).origin, local = ["localhost", "127.0.0.1"].includes(new URL(base).hostname);
const get = (path, init) => fetch(path.startsWith("http") ? path : base + path, { redirect: "manual", signal: AbortSignal.timeout(20_000), ...init });
const json = (path, body, headers = {}) => get(`/api/v1${path}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: base, ...headers }, body: JSON.stringify(body) });
let failed = 0;
const say = (mark, name, note = "") => console.log(`${mark} ${name}${note ? `: ${note}` : ""}`);
async function check(name, run) {
  try { const note = await run(); if (note?.skip) say("–", name, note.skip); else say("✓", name, note ?? ""); }
  catch (e) { failed++; say("✗", name, e.cause?.code ?? e.message); }
}
const must = (ok, why) => { if (!ok) throw new Error(why); };
let demo = false;

await check("HTTPS", async () => {
  if (local) return { skip: "not checked on this computer" };
  must(base.startsWith("https:"), "the address must start with https://");
  const r = await get(base.replace("https:", "http:")).catch(() => null);
  must(!r || (r.status >= 300 && r.status < 400 && r.headers.get("location")?.startsWith("https:")), "the http:// address answers without sending visitors to https://");
});
await check("Security headers", async () => { const h = (await get("/")).headers; for (const k of ["strict-transport-security", "x-frame-options", "x-content-type-options"]) must(h.get(k), `${k} is missing`); });
await check("API and database", async () => { const r = await get("/api/v1/health"); must(r.ok, `the health check answered ${r.status}`); demo = (await r.json()).demo; });
await check("WEB_ORIGIN matches this address", async () => { const r = await json("/auth/login", {}); must(r.status !== 403, "sign-in is refused as coming from another site"); must(r.status >= 400 && r.status < 500, `sign-in answered ${r.status}`); });
await check("Other sites are refused", async () => { const r = await json("/auth/login", {}, { Origin: "https://another-site.test" }); must(r.status === 403, `a request from another site answered ${r.status}`); });
await check("Mail viewer is closed", async () => { const r = await get("/api/v1/dev/mail"); must(!r.ok, "anyone can read the mail this server sends. Set NODE_ENV=production"); });
await check("Demo sign-in and secure cookie", async () => {
  if (!demo) return { skip: "the demo is off. Sign in and check that the cookie is marked Secure" };
  const r = await json("/auth/demo", { role: "staff" }); must(r.ok, `it answered ${r.status}`);
  const cookie = r.headers.getSetCookie()[0] ?? ""; must(/; *Secure/i.test(cookie) && /HttpOnly/i.test(cookie), "the session cookie isn't marked Secure and HttpOnly. Set NODE_ENV=production");
  await json("/auth/logout", {}, { Cookie: cookie.split(";")[0] });
});
await check("Public pages", async () => { for (const p of ["/", "/login", "/contact", "/privacy", "/terms", "/architecture", "/case-study", "/api/v1/docs/"]) { const r = await get(p); must(r.status < 400, `${p} answered ${r.status}`); must(!/vyaparflow\.example/.test(await r.text()), `${p} shows the placeholder address`); } });
await check("Support address", async () => { const html = await (await get("/contact")).text(); must(/mailto:/.test(html), "none is set. Build the web app with NEXT_PUBLIC_SUPPORT_EMAIL"); });

console.log("\nCheck by hand: a password recovery mail arrives, a bill made in one window appears in another, and a backup restores. See docs/DEPLOYMENT.md.");
process.exitCode = failed ? 1 : 0;
