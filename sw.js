/* ネットワークファースト：つながれば最新版、だめならキャッシュ */
const PREFIX = "molkky-";
const CACHE = PREFIX + "v1";
const ASSETS = ["./", "index.html", "style.css", "app.js", "manifest.webmanifest", "image/icon.png"];
const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];
const TIMEOUT = 4000;

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  if (req.method !== "GET" || (!same && !FONT_HOSTS.includes(url.hostname))) return;

  const network = fetch(req, same ? { cache: "no-cache" } : undefined);
  const saved = network.then((res) => {
    if (!res.ok && res.type !== "opaque") return;
    const copy = res.clone();
    return caches.open(CACHE).then((c) => c.put(req, copy));
  }).catch(() => {});
  e.waitUntil(saved);
  e.respondWith(networkFirst(req, network));
});

async function networkFirst(req, network) {
  const cache = await caches.open(CACHE);
  const fallback = async () =>
    (await cache.match(req, { ignoreSearch: req.mode === "navigate" })) ||
    (req.mode === "navigate" ? cache.match("index.html") : undefined);
  let timer;
  const slow = new Promise((resolve) => { timer = setTimeout(resolve, TIMEOUT); })
    .then(async () => (await fallback()) || network);
  try {
    return await Promise.race([network, slow]);
  } catch (err) {
    return (await fallback()) || Response.error();
  } finally {
    clearTimeout(timer);
  }
}
