const worker = globalThis as unknown as ServiceWorkerGlobalScope;
const scope = worker.registration.scope;
const cachePrefix = `nikita-hockey-matches:${scope}:`;
const cacheName = `${cachePrefix}__BUILD_REVISION__`;
const version = "__APP_VERSION__";
const assetPaths = ["__BUILD_ASSETS__"];
const assets = new Set(assetPaths.map((path) => new URL(path, scope).href));
const index = new URL("index.html", scope).href;

worker.addEventListener("install", (event) => {
  const requests = [...assets].map((url) => new Request(url, { cache: "reload" }));
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(requests)));
});

worker.addEventListener("message", (event) => {
  if (event.data === "get-version") {
    event.ports[0]?.postMessage(version);
  } else if (event.data === "apply-update") {
    event.waitUntil(worker.skipWaiting());
  }
});

worker.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
      .map((name) => caches.delete(name)));
    await worker.clients.claim();
  })());
});

worker.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  url.search = "";
  const asset = event.request.mode === "navigate" && url.href === scope ? index : url.href;
  if (!assets.has(asset)) return;

  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(asset) ?? fetch(event.request);
  })());
});
