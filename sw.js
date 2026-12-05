/* ARCANUM offline app shell. No runtime caching; no forced takeover. */
'use strict';
importScripts('./precache-manifest.js');
const release = self.ARCANUM_PRECACHE;
const base = new URL(self.registration.scope);
const prefix = 'arcanum-static:' + base.href + ':';
const cacheName = prefix + release.version + ':' + release.id;
const assets = new Map(release.assets.map(a => [new URL(a.path, base).href, a.sha]));
const shell = new URL('arcanum_tarot_browsergame_codex.html', base).href;

async function contentHash(response) {
  const body = new Uint8Array(await response.arrayBuffer());
  const header = new TextEncoder().encode('blob ' + body.length + '\0');
  const bytes = new Uint8Array(header.length + body.length);
  bytes.set(header); bytes.set(body, header.length);
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');
}
async function complete(cache) {
  for (const [url, sha] of assets) {
    const found = await cache.match(url);
    if (!found || await contentHash(found) !== sha) return false;
  }
  return true;
}
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // ID includes manifest content: never overwrite the cache of a different release.
    const exists = (await caches.keys()).includes(cacheName);
    if (exists && await complete(await caches.open(cacheName))) return;
    // Stage verified responses in memory. A failed download never creates a
    // partial persistent cache, even when a corrected deployment has the same ID.
    const verified = [];
    for (const [url, sha] of assets) {
      const response = await fetch(url, { cache: 'no-store', credentials: 'same-origin', redirect: 'error' });
      if (!response.ok || response.type === 'opaque' || await contentHash(response.clone()) !== sha)
        throw new Error('Unvollständiges Release: ' + new URL(url).pathname);
      verified.push([url, response]);
    }
    const cache = await caches.open(cacheName);
    try {
      for (const [url,response] of verified) await cache.put(url,response);
      if (!await complete(cache)) throw new Error('Release-Cache unvollständig');
    } catch (error) {
      if (!exists) await caches.delete(cacheName);
      throw error;
    }
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    if (!await complete(cache)) throw new Error('Release-Cache beschädigt');
    // By default activation waits for all old controlled clients to close.
    // No skipWaiting() or clients.claim(): no mixed releases or interrupted matches.
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== base.origin || url.search || url.username || url.password) return;
  const key = request.mode === 'navigate' && url.href === base.href ? shell : url.href;
  if (!assets.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    // Fail closed rather than mixing an old HTML/JS bundle with new network assets.
    return await cache.match(key) || new Response('ARCANUM: Offline-Release unvollständig. Website-Daten prüfen und online neu installieren.', {
      status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  })());
});
