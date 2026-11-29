/* Web version only (iPhone and browsers): keeps a copy of the app's own files so it opens without a connection.
   The network is always tried first, so an update to the published files arrives by itself. */
'use strict';
const CACHE = 'jobcompass-app-1';
const FILES = ['index.html', 'app.css', 'manifest.webmanifest', 'js/core.js', 'js/sources.js', 'js/store.js', 'js/refresh.js',
  'js/mail.js', 'js/people.js', 'js/app.js', 'js/web.js', 'data/countries.json', 'data/skills.json', 'data/sources.json',
  'data/sectors.json', 'data/config.json', 'icons/icon-180.png', 'icons/icon-192.png'];

self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));

self.addEventListener('fetch', event => {
  const request = event.request;
  // only the app's own files: job data and everything else goes straight to the network
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith(fetch(request.url, { cache: 'no-cache' })
    .then(response => {
      if (response.ok) { const copy = response.clone(); caches.open(CACHE).then(c => c.put(request.url, copy)); }
      return response;
    })
    .catch(() => caches.match(request.url, { ignoreSearch: true }).then(hit => hit || caches.match('index.html'))));
});
