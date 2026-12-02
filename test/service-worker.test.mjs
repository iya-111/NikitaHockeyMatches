import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

test("Service worker precaches the Pages subpath and serves the start page offline", async () => {
  const scope = "https://example.test/NikitaHockeyMatches/";
  const worker = await readFile(new URL("../dist/service-worker.js", import.meta.url), "utf8");
  const listeners = new Map();
  const cached = new Map();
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
  assert.equal(await (await navigation).text(), `${scope}index.html`);
});
