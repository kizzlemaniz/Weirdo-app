/* V8: network-first app code means Home Screen installs update more reliably.
 * Offline fallback is preserved. No personal database contents are cached here. */
const CACHE_NAME = 'number-bank-v8-20261217';
const APP_FILES = [
  './','./index.html','./styles.css','./app.js','./manifest.webmanifest',
  './video-lab.js','./historical.js','./research-model.js',
  './prediction-tracker.js','./video-lab.css','./research.js','./research.css',
  './draw-order-seed.js','./icon-192.png','./icon-512.png','./icon-180.png'
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME)
    .then(cache => cache.addAll(APP_FILES))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('number-bank-') && key !== CACHE_NAME)
      .map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request=event.request;
  if(request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const url=new URL(request.url);
  if (url.pathname.endsWith('.json') && !url.pathname.endsWith('manifest.webmanifest')) return;
  const isCode = request.mode === 'navigate' || /\.(?:js|css|html)$/.test(url.pathname) || url.pathname.endsWith('/');
  if(isCode){
    event.respondWith(fetch(request).then(response=>{
      if(response.ok){ const copy=response.clone(); caches.open(CACHE_NAME).then(c=>c.put(request,copy)).catch(()=>{}); }
      return response;
    }).catch(()=>caches.match(request).then(cached=>cached||Response.error())));
    return;
  }
  event.respondWith(caches.match(request).then(cached=>cached||fetch(request)));
});
