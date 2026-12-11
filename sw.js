// Voicepad service worker: works offline and receives files and links shared from other apps.
const VERSION = "36f7122238";
const SHELL = "voicepad-shell-" + VERSION;
const RUNTIME = "voicepad-runtime";
const FILES = ["./", "index.html", "app.css", "app.js", "manifest.webmanifest", "vendor/Readability.js", "icons/32.png", "icons/180.png", "icons/192.png", "icons/512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("voicepad-shell-") && k !== SHELL).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function receiveShare(request) {
  const form = await request.formData();
  const cache = await caches.open("voicepad-share");
  const fields = { title: form.get("title") || "", text: form.get("text") || "", url: form.get("url") || "" };
  await cache.put("share/fields", new Response(JSON.stringify(fields), { headers: { "content-type": "application/json" } }));
  let i = 0;
  for (const f of form.getAll("files")) {
    if (typeof f === "string") continue;
    await cache.put("share/file-" + i++, new Response(f, { headers: { "content-type": f.type || "application/octet-stream", "x-name": encodeURIComponent(f.name || "shared") } }));
  }
  return Response.redirect("./?share=1", 303);
}

self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method === "POST" && url.origin === location.origin && url.pathname.endsWith("/share-target")) {
    e.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== "GET") return;
  const sameOrigin = url.origin === location.origin;
  const library = /^(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|fonts\.(googleapis|gstatic)\.com)$/.test(url.hostname);
  if (!sameOrigin && !library) return;
  // Pages: network first so updates show up; everything else: cache first, refreshed in the background.
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(SHELL).then(c => c.put("index.html", copy)); return r; })
      .catch(() => caches.match(req).then(r => r || caches.match("index.html"))));
    return;
  }
  e.respondWith(caches.match(req).then(hit => {
    const net = fetch(req).then(r => {
      if (r.ok || r.type === "opaque") { const copy = r.clone(); caches.open(sameOrigin ? SHELL : RUNTIME).then(c => c.put(req, copy)); }
      return r;
    }).catch(() => hit);
    return hit || net;
  }));
});
