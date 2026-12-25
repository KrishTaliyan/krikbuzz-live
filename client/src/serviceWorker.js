// Service worker: lets the app open with no connection and show the last scorecard this device saw.
// Not bundled with the app: at build time vite.config.js fills in VERSION and PRECACHE (the files of
// that build) and writes the result to /sw.js. Each deploy therefore installs a new copy, which
// downloads the new files and deletes the previous build's.

const VERSION = '__VERSION__';
const PRECACHE = self.__PRECACHE__;
const APP_CACHE = `krikbuzz-app-${VERSION}`;
const DATA_CACHE = 'krikbuzz-data';
// Set on a response served from DATA_CACHE, so the app can say it is showing a saved copy, and when.
const SAVED_AT_HEADER = 'X-Krikbuzz-Saved-At';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('krikbuzz-app-') && key !== APP_CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Only the public match data the offline scorecard needs (the match list and one match with its
// scoreboard). Anything sent with a login token is never stored.
function isMatchData(request, url) {
  return !request.headers.has('Authorization') && (url.pathname === '/api/matches' || /^\/api\/matches\/[^/]+$/.test(url.pathname));
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (isMatchData(request, url)) {
    event.respondWith(fromNetworkElseSaved(event, request));
  } else if (request.mode === 'navigate') {
    event.respondWith(pageElseAppShell(request));
  } else if (url.origin === self.location.origin && !url.pathname.startsWith('/api/')) {
    event.respondWith(fromCacheElseNetwork(request, url));
  }
  // Everything else (other API calls, the WebSocket) goes straight to the network.
});

// Live data comes from the network whenever it can; the saved copy is only a fallback.
async function fromNetworkElseSaved(event, request) {
  try {
    const response = await fetch(request);
    if (response.ok) event.waitUntil(saveCopy(request, response.clone()));
    return response;
  } catch (error) {
    const saved = await caches.match(request.url, { cacheName: DATA_CACHE });
    if (saved) return saved;
    throw error;
  }
}

async function saveCopy(request, response) {
  const body = await response.arrayBuffer();
  const headers = new Headers({
    'Content-Type': response.headers.get('Content-Type') ?? 'application/json',
    [SAVED_AT_HEADER]: new Date().toISOString(),
  });
  const cache = await caches.open(DATA_CACHE);
  await cache.put(request.url, new Response(body, { status: 200, headers }));
}

// Pages are single-page-app routes: with no connection, any of them is served by the cached app.
async function pageElseAppShell(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const shell = await caches.match('/', { cacheName: APP_CACHE });
    if (shell) return shell;
    throw error;
  }
}

// Wicket alerts (Web Push): the server sends { title, body, url, tag }. A newer alert replaces an
// older one still on screen (same tag), so a fan never sees a pile of them.
self.addEventListener('push', (event) => {
  let alert;
  try {
    alert = event.data.json();
  } catch {
    return;
  }
  event.waitUntil(
    self.registration.showNotification(alert.title, {
      body: alert.body,
      tag: alert.tag,
      renotify: true,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: alert.url ?? '/' },
    }),
  );
});

// Tapping an alert opens the match, in an open Krikbuzz tab if there is one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (open) return open.navigate(url).then((client) => (client ?? open).focus());
      return self.clients.openWindow(url);
    }),
  );
});

// Built files have a content hash in their name, so a cached copy never goes stale.
async function fromCacheElseNetwork(request, url) {
  const cached = await caches.match(request, { cacheName: APP_CACHE });
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && url.pathname.startsWith('/assets/')) {
    const cache = await caches.open(APP_CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}
