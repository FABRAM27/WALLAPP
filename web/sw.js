// The builder hashes every file in this release, including its version and date.
const assets = __WALLAPP_ASSETS__;
const id = __WALLAPP_CACHE_ID__;
const scope = self.registration.scope;
const prefix = 'wallapp:' + scope + ':';
const cacheName = prefix + id;

async function download(name) {
  const response = await fetch(scope + name + '?build=' + id, {
    cache: 'no-store', credentials: 'omit', mode: 'same-origin', redirect: 'error'
  });
  if (response.status !== 200) throw Error(name + ': HTTP ' + response.status);
  const bytes = await response.arrayBuffer();
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
  if (hex !== assets[name]) throw Error(name + ': release checksum mismatch');
  return new Response(bytes, {headers: {'Content-Type': response.headers.get('Content-Type')}});
}

async function install() {
  // Finish verification before writing. A rejected install leaves the current worker in place.
  const files = await Promise.all(Object.keys(assets).map(async name => [name, await download(name)]));
  const cache = await caches.open(cacheName);
  for (const [name, response] of files) await cache.put(scope + name, response);
}

self.addEventListener('install', event => event.waitUntil(install()));

// Use the normal waiting lifecycle. Never switch a tab that is using the prior worker.
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
  }
  await self.clients.claim();
})()));

async function serve(name) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(scope + name);
  if (cached) return cached;
  // If storage was evicted, never combine the running app with bytes from a newer release.
  try {
    const response = await download(name);
    await cache.put(scope + name, response.clone()).catch(() => {});
    return response;
  } catch {
    return new Response('Wallapp could not recover this release. Reconnect, close all Wallapp tabs and reopen. Keep your site data.', {
      status: 503, headers: {'Content-Type': 'text/plain; charset=utf-8'}
    });
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const name = request.url.slice(scope.length).split('?')[0] || 'index.html';
  if (Object.hasOwn(assets, name)) event.respondWith(serve(name));
});
