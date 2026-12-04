import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

test("Service worker precaches the Pages subpath and serves the start page offline", async () => {
  const scope = "https://example.test/NikitaHockeyMatches/";
  const worker = await readFile(new URL("../dist/service-worker.js", import.meta.url), "utf8");
  const release = await readFile(new URL("../dist/release.js", import.meta.url), "utf8");
  const listeners = new Map();
  const cached = new Map();
  let activationRequested = false;
  const caches = {
    async open() {
      return {
        async addAll(requests) {
          for (const { url } of requests) {
            assert.ok(url.startsWith(scope));
            await access(new URL(`../dist/${url.slice(scope.length)}`, import.meta.url));
            cached.set(url, new Response(url));
          }
        },
        async match(url) {
          return cached.get(url);
        },
      };
    },
  };
  runInNewContext(worker, {
    URL, Request, caches,
    registration: { scope },
    async skipWaiting() { activationRequested = true; },
    addEventListener: (name, listener) => listeners.set(name, listener),
    fetch: () => { throw new Error("Offline"); },
  });

  let installation;
  listeners.get("install")({ waitUntil: (promise) => { installation = promise; } });
  await installation;

  let navigation;
  listeners.get("fetch")({
    request: { url: `${scope}?offline=1`, method: "GET", mode: "navigate" },
    respondWith: (response) => { navigation = response; },
  });

  assert.ok(cached.has(`${scope}vendor/sql-wasm.wasm`));
  assert.ok(cached.has(`${scope}icons/apple-touch-icon.png`));
  assert.ok(cached.has(`${scope}icons/edit-match.webp`));
  assert.ok(cached.has(`${scope}database-menu.js`));
  for (const module of ["view", "model", "ekids", "arctic", "next-match", "ranking", "placements", "statistics"]) {
    assert.ok(cached.has(`${scope}tournaments/${module}.js`));
  }
  assert.equal(await (await navigation).text(), `${scope}index.html`);

  let version;
  listeners.get("message")({
    data: "get-version",
    ports: [{ postMessage: (value) => { version = value; } }],
  });
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.ok(release.includes(`const appVersion = "${version}";`));
  assert.equal(activationRequested, false);

  let activation;
  listeners.get("message")({
    data: "apply-update",
    waitUntil: (promise) => { activation = promise; },
  });
  await activation;
  assert.equal(activationRequested, true);
});
