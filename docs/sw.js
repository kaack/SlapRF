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
    "rev": "eb4853e096d65576"
  },
  {
    "url": "firmware/slaprf-edgetx-lua.json",
    "rev": "95541556a92e4ec6"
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
    "rev": "155c816f5d3a9251"
  },
  {
    "url": "firmware/slaprf-p4-poe-bridge.bin",
    "rev": "4c6af7dbf7270074"
  },
  {
    "url": "firmware/slaprf-radio-link-backpack-c3.bin",
    "rev": "4e91023a4a77bc5d"
  },
  {
    "url": "firmware/slaprf-radio-link-backpack-esp8285.bin",
    "rev": "5a277e32c70153d6"
  },
  {
    "url": "firmware/slaprf-s3-eth-poe-bridge.bin",
    "rev": "a3753c99dcba9f0c"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-mini-kit-ble.bin",
    "rev": "a237b6c2ef491f68"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-mini-kit-usb.bin",
    "rev": "e6d8df8de6567361"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-mini-kit-wifi.bin",
    "rev": "bd9c20a1e16cfff4"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-pico-ble.bin",
    "rev": "e05d4e7fd20669d1"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-pico-usb.bin",
    "rev": "026cfb94297a3fcd"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-pico-wifi.bin",
    "rev": "2804c56c54e472b5"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-wifi6-kit-ble.bin",
    "rev": "5f7b37c683e06693"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-wifi6-kit-usb.bin",
    "rev": "77364be76dd81f00"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-wifi6-kit-wifi.bin",
    "rev": "ae856ce606fd6765"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-zero-ble.bin",
    "rev": "15a19a09910651ca"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-zero-usb.bin",
    "rev": "d39af4454e5a1924"
  },
  {
    "url": "firmware/slaprf-waveshare-c5-zero-wifi.bin",
    "rev": "8bf6d8f7e688e432"
  },
  {
    "url": "firmware/slaprf-waveshare-p4-nano-wifi6-db-ble.bin",
    "rev": "f97a127928527a57"
  },
  {
    "url": "firmware/slaprf-waveshare-p4-nano-wifi6-db-usb.bin",
    "rev": "1f204d395cde2423"
  },
  {
    "url": "firmware/slaprf-waveshare-p4-nano-wifi6-db-wifi.bin",
    "rev": "6b9e59afb21bac14"
  },
  {
    "url": "firmware/slaprf-xiao-c5-ble.bin",
    "rev": "1575c5f4fab21b78"
  },
  {
    "url": "firmware/slaprf-xiao-c5-wifi.bin",
    "rev": "261da52c74823533"
  },
  {
    "url": "firmware/slaprf-xiao-c5.bin",
    "rev": "736b4e950caa6c49"
  },
  {
    "url": "i18n/de.json",
    "rev": "1bc8cc4dff6927cc"
  },
  {
    "url": "i18n/en.json",
    "rev": "ee3b260a48f851ce"
  },
  {
    "url": "i18n/es.json",
    "rev": "cd7ac2422adbda9e"
  },
  {
    "url": "i18n/fr.json",
    "rev": "7263f5e7254bc12b"
  },
  {
    "url": "icons/icon.svg",
    "rev": "b243a6953786714e"
  },
  {
    "url": "index.html",
    "rev": "c85792f1bd720f3d"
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
    "rev": "4262e9c6cadb8637"
  },
  {
    "url": "styles/fly.css",
    "rev": "d3033f26c6985d9f"
  },
  {
    "url": "styles/gatecam.css",
    "rev": "de5b1f536249a828"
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
    "rev": "5550bb041cb32ce7"
  },
  {
    "url": "wasm/slaprf.wasm",
    "rev": "59768765727031b5"
  },
  {
    "url": "wasm/wasm_exec.js",
    "rev": "0c949f4996f9a896"
  }
];
const VERSION = "82bf34d4ab27b672";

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
  if (url.pathname === "/fly" || url.pathname.startsWith("/fly/")) return;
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
