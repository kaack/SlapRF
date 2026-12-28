/* SlapRF service worker - offline app shell cache (standalone PWA install is disabled).
 *
 * This file is a TEMPLATE. `go run ./cmd/build-web` writes the deployable copy to `_site/sw.js`,
 * substituting the two placeholders below with the content-hashed precache manifest and a version
 * derived from those hashes. A deploy whose files are byte-identical produces a byte-identical
 * sw.js, so browsers see no update; any changed asset changes the version and triggers the
 * in-app "Update available" prompt (web/src/services/offline.ts).
 *
 * When served un-built (e.g. straight from web/ by the local Go server) the placeholders are left
 * intact and the worker is inert: it never intercepts fetches and removes any SlapRF caches, so
 * the dev workflow (on-the-fly rebuilt dist/app.js + wasm) is never cache-broken. It is also inert
 * on localhost / 127.0.0.1 even when built. offline.ts additionally refuses to register there.
 *
 * Strategy:
 *   - install:  precache every manifest entry into `slaprf-precache-<version>`. Entries whose
 *               content hash is unchanged are copied from the previous cache instead of being
 *               re-downloaded (the wasm + firmware image are ~9 MB).
 *   - activate: delete every other `slaprf-precache-*` cache, claim clients.
 *   - fetch:    non-GET or cross-origin → not intercepted.
 *               navigations → network-first (with timeout), falling back to cached index.html
 *               (this also serves SPA deep links offline).
 *               precached same-origin GETs → cache-first (query string such as `?v=228` ignored).
 *               anything else (e.g. /v1/*) -> not intercepted.
 */
"use strict";

/** @type {{url: string, rev: string}[] | null} */
const PRECACHE = [
  {
    "url": "dist/app.js",
    "rev": "727fd633375b5aaf"
  },
  {
    "url": "firmware/slaprf-edgetx-lua.json",
    "rev": "924a40055c098359"
  },
  {
    "url": "firmware/slaprf-elrs-tx-3.6.4-esp32-2400.bin",
    "rev": "0070a509f7a2f61f"
  },
  {
    "url": "firmware/slaprf-elrs-tx-3.6.4-esp32-lr1121.bin",
    "rev": "4dcf57fc0d6c692b"
  },
  {
    "url": "firmware/slaprf-elrs-tx-3.6.4-esp32s3-2400.bin",
    "rev": "8cb5c58dd6f2a7d0"
  },
  {
    "url": "firmware/slaprf-elrs-tx-4.1.0-esp32-2400.bin",
    "rev": "de3b486e22387b14"
  },
  {
    "url": "firmware/slaprf-elrs-tx-4.1.0-esp32-lr1121.bin",
    "rev": "80039d872590d808"
  },
  {
    "url": "firmware/slaprf-elrs-tx-4.1.0-esp32s3-2400.bin",
    "rev": "5406fde36ec48377"
  },
  {
    "url": "firmware/slaprf-elrs-tx-targets.json",
    "rev": "35eadf87d71ac720"
  },
  {
    "url": "firmware/slaprf-p4-poe-bridge.bin",
    "rev": "7fccc962a512a20f"
  },
  {
    "url": "firmware/slaprf-radio-link-backpack-c3.bin",
    "rev": "79e5f1ffb3e674a0"
  },
  {
    "url": "firmware/slaprf-radio-link-backpack-esp8285.bin",
    "rev": "8f88e4d31a605579"
  },
  {
    "url": "firmware/slaprf-s3-eth-poe-bridge.bin",
    "rev": "03b53e3cafeccb64"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-mini-kit-ble.bin",
    "rev": "6518e1682f9ed47e"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-mini-kit-usb.bin",
    "rev": "2244b9ce340165cd"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-mini-kit-wifi.bin",
    "rev": "8eaa5a06bbafc96e"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-pico-ble.bin",
    "rev": "dd1677f0b1d639ce"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-pico-usb.bin",
    "rev": "c380f359f89e232f"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-pico-wifi.bin",
    "rev": "e24f5aed6a22f91e"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-wifi6-kit-ble.bin",
    "rev": "ed856875c7e2adc0"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-wifi6-kit-usb.bin",
    "rev": "ef5f17088b4cec04"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-wifi6-kit-wifi.bin",
    "rev": "c6d3a927d4993c5a"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-zero-ble.bin",
    "rev": "ab19245d6eaecb08"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-zero-usb.bin",
    "rev": "dd3b067a3e34c98d"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-zero-wifi.bin",
    "rev": "48fcf659f8a51588"
  },
  {
    "url": "firmware/slaprf-waveshare-p4-nano-wifi6-db-ble.bin",
    "rev": "6f59e51ab8d66d69"
  },
  {
    "url": "firmware/slaprf-waveshare-p4-nano-wifi6-db-usb.bin",
    "rev": "d1846238cc28cb5e"
  },
  {
    "url": "firmware/slaprf-waveshare-p4-nano-wifi6-db-wifi.bin",
    "rev": "96d7575025d2552b"
  },
  {
    "url": "firmware/slaprf-xiao-c5-ble.bin",
    "rev": "d96ee253cc22e9a4"
  },
  {
    "url": "firmware/slaprf-xiao-c5-wifi.bin",
    "rev": "70320e827149f9ad"
  },
  {
    "url": "firmware/slaprf-xiao-c5.bin",
    "rev": "01577c70a92c866c"
  },
  {
    "url": "icons/icon.svg",
    "rev": "b243a6953786714e"
  },
  {
    "url": "index.html",
    "rev": "b99781703c00b899"
  },
  {
    "url": "manifest.webmanifest",
    "rev": "630aa77bc6c3b0f6"
  },
  {
    "url": "sitemap.xml",
    "rev": "f9a4727f1d3e1e33"
  },
  {
    "url": "sounds/airhorn.wav",
    "rev": "3c4d971a93590ae5"
  },
  {
    "url": "styles/base.css",
    "rev": "1f5f6ebd00efa6b2"
  },
  {
    "url": "styles/components.css",
    "rev": "2e2cbda9a7a0092d"
  },
  {
    "url": "styles/gatecam.css",
    "rev": "e574f125c34ebd0b"
  },
  {
    "url": "styles/layout.css",
    "rev": "2ee194c1e0a966ed"
  },
  {
    "url": "styles/tokens.css",
    "rev": "388f70b38603a9ea"
  },
  {
    "url": "styles/views.css",
    "rev": "f5db820705213d25"
  },
  {
    "url": "wasm/slaprf.wasm",
    "rev": "2a6ed23cf0a160a6"
  },
  {
    "url": "wasm/wasm_exec.js",
    "rev": "0c949f4996f9a896"
  }
];
const VERSION = "e38c2db299210871";

const CACHE_PREFIX = "slaprf-precache-";
const CACHE_NAME = CACHE_PREFIX + VERSION;
const NAV_TIMEOUT_MS = 4000;

const host = self.location.hostname;
const IS_DEV_HOST = host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1" || host.endsWith(".localhost");
const ENABLED = Array.isArray(PRECACHE) && !VERSION.startsWith("__") && !IS_DEV_HOST;

/** pathname (absolute, no query) → cache key (absolute URL with revision). */
const keyByPath = new Map();
let indexKey = "";
if (ENABLED) {
  for (const entry of PRECACHE) {
    const u = new URL(entry.url, self.location.href);
    const key = `${u.origin}${u.pathname}?__rev=${entry.rev}`;
    keyByPath.set(u.pathname, key);
    if (entry.url === "index.html") {
      indexKey = key;
      // The app root ("/" relative to the SW scope) is the same document as index.html.
      keyByPath.set(new URL("./", self.location.href).pathname, key);
    }
  }
}

async function findInOldCaches(key) {
  const names = await caches.keys();
  for (const name of names) {
    if (!name.startsWith(CACHE_PREFIX) || name === CACHE_NAME) continue;
    const cache = await caches.open(name);
    const hit = await cache.match(key);
    if (hit) return hit;
  }
  return undefined;
}

async function precache() {
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(
    PRECACHE.map(async (entry) => {
      const url = new URL(entry.url, self.location.href);
      const key = `${url.origin}${url.pathname}?__rev=${entry.rev}`;
      if (await cache.match(key)) return;
      const reused = await findInOldCaches(key);
      if (reused) {
        await cache.put(key, reused);
        return;
      }
      // cache: "reload" bypasses the HTTP cache (GitHub Pages sends max-age=600), so we never
      // store a stale asset under a new revision.
      const res = await fetch(new Request(url.href, { cache: "reload", credentials: "same-origin" }));
      if (!res.ok) throw new Error(`precache ${entry.url}: HTTP ${res.status}`);
      await cache.put(key, res);
    }),
  );
}

self.addEventListener("install", (event) => {
  if (!ENABLED) {
    self.skipWaiting();
    return;
  }
  event.waitUntil(
    (async () => {
      await precache();
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((n) => n.startsWith(CACHE_PREFIX) && (!ENABLED || n !== CACHE_NAME)).map((n) => caches.delete(n)),
      );
      if (ENABLED) await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (data && data.type === "SKIP_WAITING") self.skipWaiting();
  if (data && data.type === "GET_VERSION" && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: VERSION, enabled: ENABLED });
  }
});

async function cachedIndex() {
  if (!indexKey) return undefined;
  const cache = await caches.open(CACHE_NAME);
  return cache.match(indexKey);
}

async function handleNavigation(request) {
  const timeout = new Promise((resolve) => setTimeout(() => resolve(undefined), NAV_TIMEOUT_MS));
  try {
    const network = fetch(request);
    network.catch(() => undefined); // avoid an unhandled rejection if the cached shell wins the race
    const res = await Promise.race([network, timeout]);
    if (res && res.ok) return res;
    // Slow network (flaky field Wi-Fi) or an error status from a host without SPA fallback / an
    // outage: serve the cached shell if we have it, else keep waiting / return the network result.
    const cached = await cachedIndex();
    if (cached) return cached;
    return res || (await network);
  } catch (err) {
    const cached = await cachedIndex();
    if (cached) return cached;
    throw err;
  }
}

async function handlePrecached(request, key) {
  const cache = await caches.open(CACHE_NAME);
  const hit = await cache.match(key);
  if (hit) return hit;
  // Cache miss (e.g. evicted): go to network and repopulate.
  const res = await fetch(request);
  if (res.ok && res.type === "basic") await cache.put(key, res.clone());
  return res;
}

self.addEventListener("fetch", (event) => {
  if (!ENABLED) return;
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/robots.txt") return;
  if (url.pathname === "/docs" || url.pathname.startsWith("/docs/")) return;
  if (url.pathname === "/link" || url.pathname.startsWith("/link/")) return;
  if (url.pathname === "/preview" || url.pathname.startsWith("/preview/")) return;
  if (url.pathname === "/voices" || url.pathname.startsWith("/voices/")) return;
  if (url.pathname === "/v1" || url.pathname.startsWith("/v1/")) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }
  const key = keyByPath.get(url.pathname) || keyBySuffix(url.pathname);
  if (key) event.respondWith(handlePrecached(request, key));
});

/**
 * index.html loads assets with relative `./` URLs, so a nested path deep link (e.g. /a/b, served
 * the shell via the navigation fallback) requests /a/styles/x.css. Those paths don't exist on the
 * server; map them to the precached asset whose site path is a suffix so the shell still works.
 */
function keyBySuffix(pathname) {
  for (const [path, key] of keyByPath) {
    if (path.length > 1 && pathname.endsWith(path)) return key;
  }
  return undefined;
}
