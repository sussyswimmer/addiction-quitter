// Drop service worker: offline shell with all-or-nothing updates.
//
// The app is a set of ES modules that only work together. If files were
// refreshed one by one, a half-finished refresh could leave new app.js next to
// an old dependency, and the app would not boot offline. So a release is always
// cached as a whole:
//
//   1. The running app is served only from the "current" shell cache.
//   2. On each launch the whole shell is re-fetched in the background into a
//      fresh cache. Only if EVERY file arrives, and something actually changed,
//      does that cache become "pending".
//   3. The next launch switches to the pending cache before anything is served.
//
// Result: a deploy shows up the second time the app is opened, and a launch
// never mixes files from two releases.
//
// Bump CACHE to throw away every cache on every device (rarely needed).
const CACHE = 'drop-v2';
const META = CACHE + '-meta'; // holds the names of the current and pending shell caches
const SHELL_PREFIX = CACHE + '-shell-';

// Every file the app needs. All URLs are relative to this file so the app works
// under a GitHub Pages subpath (https://<user>.github.io/<repo>/).
const SHELL = [
  './',
  './index.html',
  './css/styles.css',
  './js/app.js',
  './js/store.js',
  './js/data.js',
  './js/tree.js',
  './js/fx.js',
  './js/ui/ctx.js',
  './js/ui/dom.js',
  './js/ui/strings.js',
  './js/ui/picker.js',
  './js/ui/home.js',
  './js/ui/flows.js',
  './js/ui/stats.js',
  './js/ui/journey.js',
  './js/ui/settings.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

const abs = (url) => new URL(url, self.location.href).href;
const SHELL_URLS = SHELL.map(abs);
const pointerUrl = (which) => abs('./__drop-meta/' + which);

async function getPointer(which) {
  const meta = await caches.open(META);
  const hit = await meta.match(pointerUrl(which));
  if (!hit) return null;
  const name = await hit.text();
  // A pointer to a cache the browser has evicted is no pointer at all.
  return name && (await caches.has(name)) ? name : null;
}

async function setPointer(which, name) {
  const meta = await caches.open(META);
  if (name) await meta.put(pointerUrl(which), new Response(name));
  else await meta.delete(pointerUrl(which));
}

/**
 * Download the whole shell. Resolves with [{url, response, bytes}] for every
 * file, or rejects if any single file is missing or unreachable.
 */
function downloadShell(mode) {
  return Promise.all(
    SHELL_URLS.map(async (url) => {
      const response = await fetch(url, { cache: mode, credentials: 'same-origin' });
      if (!response.ok || response.type !== 'basic') throw new Error('shell file unavailable: ' + url);
      const bytes = await response.clone().arrayBuffer();
      return { url, response, bytes };
    })
  );
}

function sameBytes(a, b) {
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

async function differsFrom(cacheName, files) {
  if (!cacheName) return true;
  const cache = await caches.open(cacheName);
  for (const file of files) {
    const hit = await cache.match(file.url);
    if (!hit || !sameBytes(await hit.arrayBuffer(), file.bytes)) return true;
  }
  return false;
}

/** Write a complete shell into a brand-new cache and return its name. */
async function storeShell(files) {
  const name = SHELL_PREFIX + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const cache = await caches.open(name);
  try {
    await Promise.all(files.map((file) => cache.put(file.url, file.response)));
  } catch (error) {
    await caches.delete(name);
    throw error;
  }
  return name;
}

/** Delete every cache that is neither current, pending, nor the meta cache. */
async function sweep() {
  const keep = new Set([META, await getPointer('current'), await getPointer('pending')]);
  const names = await caches.keys();
  await Promise.all(names.filter((name) => !keep.has(name)).map((name) => caches.delete(name)));
}

let refreshing = null;
/**
 * Fetch the whole shell and, if it differs from what is being served, stage it
 * as "pending". Does nothing on any failure: the current shell stays intact.
 */
function refresh(mode = 'no-cache') {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const files = await downloadShell(mode);
      const current = await getPointer('current');
      const pending = await getPointer('pending');
      if (!(await differsFrom(pending || current, files))) return;
      const name = await storeShell(files);
      if (current) {
        await setPointer('pending', name);
      } else {
        // Nothing is being served from a cache yet, so there is nothing to mix with.
        await setPointer('current', name);
        await setPointer('pending', null);
      }
      await sweep();
    } catch {
      /* offline, or a file failed: keep serving what we have */
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      // All or nothing: if any file fails, the install fails and is retried on a
      // later visit, rather than leaving an incomplete offline copy.
      const files = await downloadShell('reload');
      const name = await storeShell(files);
      const current = await getPointer('current');
      await setPointer(current ? 'pending' : 'current', name);
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await sweep(); // also removes caches from older versions of this worker
      await self.clients.claim();
    })()
  );
});

/** A launch: adopt a fully downloaded newer shell before serving anything from it. */
async function promote() {
  const pending = await getPointer('pending');
  if (!pending) return;
  await setPointer('current', pending);
  await setPointer('pending', null);
  await sweep();
}

async function handle(event) {
  const request = event.request;
  const isNavigation = request.mode === 'navigate';
  if (isNavigation) {
    try {
      await promote();
    } catch {
      /* keep the current shell */
    }
  }

  let cached = null;
  try {
    const current = await getPointer('current');
    if (current) {
      const cache = await caches.open(current);
      cached = await cache.match(request.url);
      if (!cached) cached = await cache.match(request, { ignoreSearch: true });
    }
  } catch {
    cached = null;
  }

  // Check for a newer release once per launch, in the background.
  if (isNavigation) event.waitUntil(refresh());

  if (cached) return cached;
  // Not part of the shell (or no shell cached yet): straight from the network.
  return fetch(request);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.headers.has('range')) return;
  event.respondWith(handle(event));
});
