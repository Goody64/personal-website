// Keeps the page's own files, so it opens without a connection. Entries are not its business: see src/copy.ts.
// The build fills in the three values below. Another build is another version, which replaces this one.
const PAGE = '__PAGE__'; // not fetched, since the server may already have one for other files
const FILES = '__FILES__';
const CACHE = 'log-page-__BUILD__';
const KEPT = { cacheName: CACHE, ignoreVary: true }; // a kept file fits whatever headers the page asks with

self.addEventListener('install', (event) => {
  const requests = FILES.map((file) => new Request(file, { cache: 'reload' }));
  const keepAll = async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(requests);
    await cache.put('./', new Response(PAGE, { headers: { 'Content-Type': 'text/html' } }));
  };
  event.waitUntil(keepAll().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  const isOlder = (name) => name.startsWith('log-page-') && name !== CACHE;
  const removeOlder = async () => Promise.all((await caches.keys()).filter(isOlder).map((name) => caches.delete(name)));
  event.waitUntil(removeOlder());
});

/** The newest page, or the kept one if the server fails or takes long. */
async function pageFor(request) {
  try {
    const response = await fetch(request, { cache: 'no-cache', signal: AbortSignal.timeout(3000) });
    if (response.ok) await response.clone().blob(); // all of it, not only the start
    if (response.status < 500) return response;
  } catch {
    // No connection, so the kept page is next.
  }
  return (await caches.match('./', KEPT)) ?? fetch(request);
}

/** Names of these files change with their content, so a kept one is never old. */
const fileFor = async (request) => (await caches.match(request, KEPT)) ?? fetch(request);

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.mode === 'navigate') event.respondWith(pageFor(request));
  else if (request.method === 'GET' && new URL(request.url).origin === self.location.origin) {
    event.respondWith(fileFor(request));
  }
});
