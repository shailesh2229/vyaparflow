/*
  Makes the app open quickly and explains itself when the connection drops.
  It never stores a shop's data: anything under /api, and every signed-in page, always comes from the network.
*/
const CACHE = "vyaparflow-v1", OFFLINE = "/offline.html";
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE, "/icons/icon-192.png"])).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const { request } = e, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") { e.respondWith(fetch(request).catch(() => caches.match(OFFLINE))); return; }
  // Built files carry a hash in their name, so a stored copy can never be out of date.
  if (url.pathname.startsWith("/_next/static/")) e.respondWith(caches.open(CACHE).then(async (c) => { const hit = await c.match(request); if (hit) return hit; const res = await fetch(request); if (res.ok) { await c.put(request, res.clone()); const old = (await c.keys()).filter((k) => k.url.includes("/_next/")); for (const k of old.slice(0, Math.max(0, old.length - 250))) await c.delete(k); } return res; }));
});
