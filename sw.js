// Service Worker: macht die App offline nutzbar.
// Bei Änderungen an den App-Dateien VERSION erhöhen, damit Handys die neue Version laden.
const VERSION = "v60";
const CACHE = `kalorienzaehler-${VERSION}`;
const ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./foods.js",
  "./scanner.js",
  "./weight.js",
  "./water.js",
  "./smart.js",
  "./online.js",
  "./chat.js",
  "./favorites.js",
  "./micro.js", "./daydetail.js",
  "./data/bls-micro.json",
  "./recipes.js",
  "./bls.js",
  "./camera.js",
  "./actions.js",
  "./data/bls.json",
  "./ai.js",
  "./fonts/plus-jakarta-sans-latin-wght-normal.woff2",
  "./fonts/plus-jakarta-sans-latin-ext-wght-normal.woff2",
  "./vendor/zxing.min.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png",
];

self.addEventListener("install", (event) => {
  // cache: "reload" → frisch vom Server, nicht aus dem HTTP-Cache (sonst evtl. alte index.html mit neuem JS gemischt)
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: "reload" })))));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith("kalorienzaehler-") && k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Stale-while-revalidate: sofort aus dem Cache antworten, im Hintergrund aktualisieren.
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const key = req.mode === "navigate" ? "./index.html" : req;
      const cached = await cache.match(key, { ignoreSearch: true });
      const network = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(key, res.clone());
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
