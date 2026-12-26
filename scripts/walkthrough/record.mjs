// Films the real app on its sample data and makes the homepage video. macOS only (it encodes with the system's own H.264).
//   1. node e2e/serve.mjs            a fresh, separate copy of the app
//   2. node scripts/walkthrough/record.mjs
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../.."), out = path.join(root, "apps/web/public/walkthrough"), dir = mkdtempSync(path.join(tmpdir(), "walkthrough-"));
const base = "http://localhost:3187", W = 1280, H = 720, STRIP = 80, SCALE = 1.5;
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ["--force-color-profile=srgb", "--hide-scrollbars"] });
const context = await browser.newContext({ baseURL: base, viewport: { width: W, height: H }, deviceScaleFactor: SCALE, locale: "en-IN", timezoneId: "Asia/Kolkata" });
const page = await context.newPage();
// A pointer people can follow. It lives outside <body>, so the app never knows about it.
await context.addInitScript(() => {
  addEventListener("DOMContentLoaded", () => {
    const c = document.createElement("div"), [x, y] = (sessionStorage.getItem("pointer") ?? "900,420").split(",").map(Number);
    c.innerHTML = '<svg width="26" height="30" viewBox="0 0 26 30"><path d="M3 2v21l5.4-5 3.5 8.2 4-1.7-3.5-8H20z" fill="#1c1a22" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>';
    c.style.cssText = `position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(${x}px,${y}px)`;
    const ring = document.createElement("div");
    ring.style.cssText = "position:fixed;left:-20px;top:-20px;width:40px;height:40px;border-radius:50%;background:#f5aa1c;opacity:0;z-index:2147483646;pointer-events:none";
    document.documentElement.append(ring, c);
    addEventListener("mousemove", (e) => { c.style.transform = `translate(${e.clientX - 3}px,${e.clientY - 2}px)`; sessionStorage.setItem("pointer", `${e.clientX},${e.clientY}`); }, true);
    addEventListener("mousedown", (e) => { ring.animate([{ transform: `translate(${e.clientX}px,${e.clientY}px) scale(.3)`, opacity: 0.65 }, { transform: `translate(${e.clientX}px,${e.clientY}px) scale(1.2)`, opacity: 0 }], { duration: 420, easing: "ease-out" }); }, true);
  });
});

const captions = [], frames = [], skips = [];
const wait = (ms) => page.waitForTimeout(ms), now = () => Date.now() / 1000;
const say = (text) => captions.push({ at: now(), text });
let at = [900, 420];
async function to(target) {
  await target.scrollIntoViewIfNeeded();
  const b = await target.boundingBox(), x = b.x + Math.min(b.width / 2, 120), y = b.y + b.height / 2, [fx, fy] = at, ms = Math.max(200, Math.hypot(x - fx, y - fy) * 0.65), from = now();
  // Moves by the clock, not by a number of steps, so a busy computer drops frames instead of making a longer film.
  for (let k = 0; k < 1;) { k = Math.min(1, ((now() - from) * 1000) / ms); const e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; await page.mouse.move(fx + (x - fx) * e, fy + (y - fy) * e); await wait(8); }
  at = [x, y];
}
const press = async (target, after = 450) => { await to(target); await wait(120); await page.mouse.down(); await wait(60); await page.mouse.up(); await wait(after); };
/** Goes to a page and cuts out the loading, so the film never waits for the network. */
async function open(url, ready) { const from = now(); await page.goto(url); await ready.first().waitFor(); await page.waitForLoadState("networkidle"); await wait(500); skips.push([from, now()]); }
const card = async (html, ms) => { const from = now(); await page.setContent(html); await page.evaluate(() => document.fonts.ready); await wait(250); skips.push([from, now()]); await wait(ms); };

// Title cards borrow the site's own stylesheet and logo.
await page.goto("/");
const css = await page.evaluate(() => [...document.querySelectorAll("link[rel=stylesheet]")].map((l) => l.href)), mark = await page.evaluate(() => document.querySelector("header svg")?.outerHTML ?? "");
const title = (h, sub) => `<!doctype html><html><head><base href="${base}/">${css.map((h) => `<link rel="stylesheet" href="${h}">`).join("")}</head><body><div class="cloth text-thread" style="position:fixed;inset:0;display:grid;place-content:center;text-align:center"><div style="display:grid;place-items:center;transform:scale(1.7);margin-bottom:36px">${mark}</div><h1 style="font-size:76px;color:#fff;font-weight:700;font-stretch:80%;letter-spacing:-.02em;line-height:1">${h}</h1><p style="font-size:26px;margin-top:20px">${sub}</p></div></body></html>`;
const cards = { start: title("VyaparFlow", "Billing, stock and khata for Indian shops"), end: title("Try it yourself", "Press Try Live Demo. No account needed.") };

await page.request.post("/api/v1/auth/demo", { data: { role: "owner" }, headers: { origin: base } });
const cdp = await context.newCDPSession(page);
cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
  const file = path.join(dir, `f${String(frames.length).padStart(5, "0")}.jpg`);
  writeFileSync(file, Buffer.from(data, "base64")); frames.push({ at: metadata.timestamp, file });
  void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
});
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: W * SCALE, maxHeight: H * SCALE, everyNthFrame: 1 });

const start = now();
say("One day in a dairy shop, in 40 seconds");
await card(cards.start, 2600);

say("Home: today's sales, profit, dues and what needs doing");
await open("/app", page.getByText("Operating profit"));
await to(page.getByText("Net sales").first()); await wait(1100);
await to(page.getByText("Operating profit").first()); await wait(1500);

say("Make a bill: tap what they are buying");
await open("/app/sales/new", page.getByRole("button", { name: /^Buffalo milk/ }));
const bill = page.getByLabel("Bill", { exact: true });
await press(page.getByRole("button", { name: /^Buffalo milk/ }));
await press(bill.getByRole("button", { name: "More Buffalo milk" }), 250); await press(bill.getByRole("button", { name: "More Buffalo milk" }), 500);
await press(page.getByRole("button", { name: /^Fresh curd/ }), 900);

say("They pay ₹100 now. The rest goes on their khata");
await press(bill.getByRole("button", { name: /Choose customer/ }), 700);
const who = page.locator("[cmdk-item]").first(), name = (await who.innerText()).split("\n")[0].trim();
await press(who, 700);
await press(bill.getByText("Part paid", { exact: true }), 600);
await press(bill.getByLabel("Paid now"), 200);
await page.keyboard.type("100", { delay: 130 }); await wait(700); const poster = now(); await wait(200);
await press(bill.getByRole("button", { name: /^Save .* to Khata/ }), 300);
await page.getByText(/billed$/).first().waitFor();
say("Saved. Print it, share the PDF or send it on WhatsApp");
await to(page.getByRole("link", { name: "WhatsApp" })); await wait(2000);

say("Their khata already shows what they owe");
await open(`/app/customers?q=${encodeURIComponent(name)}`, page.getByRole("link", { name }));
await press(page.getByRole("link", { name }).first(), 200);
await page.getByText("Owes you").first().waitFor(); await wait(900);
await to(page.getByText("Owes you").first()); await wait(2000);

say("Stock went down with the sale, and expiry dates are watched");
await open("/app/inventory?tab=expiry", page.getByRole("row").nth(1));
await to(page.getByRole("row").nth(2)); await wait(2600);

say("Profit after costs and expenses, for any period");
await open("/app/reports?report=profit", page.getByText("Operating profit"));
await to(page.getByText("Operating profit").first()); await wait(2600);

say("Staff can bill, but never see cost or profit");
await page.request.post("/api/v1/auth/demo", { data: { role: "staff" }, headers: { origin: base } });
await open("/app", page.getByText("Net sales"));
await to(page.getByText("Net sales").first()); await wait(2500);

say("The same shop in Hindi or Gujarati");
await page.evaluate(() => localStorage.setItem("vyapar.lang", "hi"));
await open("/app/sales/new", page.getByRole("button", { name: /^Buffalo milk/ }));
await press(page.getByRole("button", { name: /^Paneer ₹/ }), 1800);

say("Your turn");
await card(cards.end, 2800);
const end = now();
await cdp.send("Page.stopScreencast");

// Caption strips, drawn by the browser so they use the product's own typeface.
await page.goto("/"); await page.setViewportSize({ width: W, height: STRIP });
for (const [i, c] of captions.entries()) {
  await page.setContent(`<!doctype html><html><head><base href="${base}/">${css.map((h) => `<link rel="stylesheet" href="${h}">`).join("")}</head><body><div style="position:fixed;inset:0;background:#1c1a22;color:#fff;display:grid;place-content:center;font-size:30px;font-weight:600;font-stretch:92%">${c.text}</div></body></html>`);
  await page.evaluate(() => document.fonts.ready); await wait(120);
  c.file = path.join(dir, `c${i}.png`); await page.screenshot({ path: c.file });
}
await browser.close();

// Film time leaves out everything that was skipped.
const film = (t) => { let cut = 0; for (const [a, b] of skips) if (t >= b) cut += b - a; else if (t > a) return a - start - cut; return t - start - cut; };
const inside = (t) => skips.some(([a, b]) => t > a && t < b);
// The last picture taken while loading is the finished page, so it opens the next shot.
const shots = frames.filter((f) => f.at <= end).flatMap((f, i, all) => { const s = skips.find(([a, b]) => f.at > a && f.at < b); if (!s) return [{ at: film(f.at), file: f.file }]; const last = !all.slice(i + 1).some((g) => g.at < s[1]); return last ? [{ at: film(s[1]), file: f.file }] : []; }).sort((a, b) => a.at - b.at);
const plan = { width: W * SCALE, height: (H + STRIP) * SCALE, picture: H * SCALE, seconds: film(end), shots, captions: captions.map((c) => ({ at: Math.max(0, film(c.at)), file: c.file })), video: path.join(dir, "walkthrough.mp4"), poster: path.join(out, "poster.jpg"), posterAt: film(poster) };
writeFileSync(path.join(dir, "plan.json"), JSON.stringify(plan));
execFileSync("swift", [path.join(import.meta.dirname, "encode.swift"), path.join(dir, "plan.json")], { stdio: "inherit" });
copyFileSync(plan.video, path.join(out, "walkthrough.mp4"));
const stamp = (s) => `00:${String(Math.floor(s / 60)).padStart(2, "0")}:${(s % 60).toFixed(3).padStart(6, "0")}`;
writeFileSync(path.join(out, "captions.vtt"), `WEBVTT\n\n${captions.map((c, i) => `${stamp(plan.captions[i].at)} --> ${stamp(plan.captions[i + 1]?.at ?? plan.seconds)}\n${c.text}\n`).join("\n")}`);
rmSync(dir, { recursive: true, force: true });
console.log(`${shots.length} pictures, ${plan.seconds.toFixed(1)} seconds`);
