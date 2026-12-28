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
    "rev": "8a5558e22f167550"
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
    "rev": "b80d2a2008272651"
  },
  {
    "url": "firmware/slaprf-radio-link-backpack-c3.bin",
    "rev": "4e338bbd71d01b01"
  },
  {
    "url": "firmware/slaprf-radio-link-backpack-esp8285.bin",
    "rev": "4e96b7e9651c69cb"
  },
  {
    "url": "firmware/slaprf-s3-eth-poe-bridge.bin",
    "rev": "d319de37680b8fc6"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-mini-kit-ble.bin",
    "rev": "2a49959de249a2cc"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-mini-kit-usb.bin",
    "rev": "ea0f29aae0a23950"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-mini-kit-wifi.bin",
    "rev": "ef66fe208f83bc64"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-pico-ble.bin",
    "rev": "43a9765deb9e7e01"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-pico-usb.bin",
    "rev": "a5ef8c1d847546ac"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-pico-wifi.bin",
    "rev": "a5c5436392e0e1f8"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-wifi6-kit-ble.bin",
    "rev": "49d477fcd3db06e0"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-wifi6-kit-usb.bin",
    "rev": "175d188e3ba031de"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-wifi6-kit-wifi.bin",
    "rev": "66021d979761d941"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-zero-ble.bin",
    "rev": "031586e6905ab022"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-zero-usb.bin",
    "rev": "3219bf7260971f97"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-zero-wifi.bin",
    "rev": "c31aa8650e42a50c"
  },
  {
    "url": "firmware/slaprf-waveshare-p4-nano-wifi6-db-ble.bin",
    "rev": "173c8a9531a33dc1"
  },
  {
    "url": "firmware/slaprf-waveshare-p4-nano-wifi6-db-usb.bin",
    "rev": "a8020491cba8eef6"
  },
  {
    "url": "firmware/slaprf-waveshare-p4-nano-wifi6-db-wifi.bin",
    "rev": "0d79703ee363fc40"
  },
  {
    "url": "firmware/slaprf-xiao-c5-ble.bin",
    "rev": "9fbbdd9e02024fa0"
  },
  {
    "url": "firmware/slaprf-xiao-c5-wifi.bin",
    "rev": "cc7a975f2c00f051"
  },
  {
    "url": "firmware/slaprf-xiao-c5.bin",
    "rev": "1c4636823b214307"
  },
  {
    "url": "i18n/de.json",
    "rev": "954c6e539f777abb"
  },
  {
    "url": "i18n/en.json",
    "rev": "0796caf3229def89"
  },
  {
    "url": "i18n/es.json",
    "rev": "f83f3ef48e4bbcdb"
  },
  {
    "url": "i18n/fr.json",
    "rev": "c983d945a0840669"
  },
  {
    "url": "icons/icon.svg",
    "rev": "b243a6953786714e"
  },
  {
    "url": "index.html",
    "rev": "7dced66f84aa6538"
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
    "rev": "1b59fb21a7481d52"
  },
  {
    "url": "styles/gatecam.css",
    "rev": "e574f125c34ebd0b"
  },
  {
    "url": "styles/layout.css",
    "rev": "7f668a46dced720f"
  },
  {
    "url": "styles/tokens.css",
    "rev": "388f70b38603a9ea"
  },
  {
    "url": "styles/views.css",
    "rev": "da0cbada901ba8b0"
  },
  {
    "url": "wasm/slaprf.wasm",
    "rev": "c96d30340c4648f3"
  },
  {
    "url": "wasm/wasm_exec.js",
    "rev": "0c949f4996f9a896"
  }
];
const VERSION = "a23ca184ee91c703";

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
