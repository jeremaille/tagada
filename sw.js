/* Tagada – service worker du site : l'application s'ouvre même sans réseau. */
const VERSION = 'tagada-site-v5';
const FICHIERS = [
  './',
  'app.css',
  'app.js',
  'fonts/archivo-latin-600-normal.woff2',
  'fonts/archivo-latin-800-normal.woff2',
  'fonts/inter-latin-400-normal.woff2',
  'fonts/inter-latin-600-normal.woff2',
  'fonts/rye-latin-400-normal.woff2',
  'icones/apple-touch-icon.png',
  'icones/icone-192.png',
  'icones/icone-512.png',
  'icones/icone-masque-512.png',
  'img/cheval-entete.jpg',
  'img/cheval.mp4',
  'img/entete-carnet.jpg',
  'img/entete-forum.jpg',
  'img/entete-parcours.jpg',
  'img/fer.jpg',
  'img/tuile-balade.jpg',
  'img/tuile-parcours.jpg',
  'img/tuile-soins.jpg',
  'index.html',
  'lib/firebase.js',
  'lib/images/layers-2x.png',
  'lib/images/layers.png',
  'lib/images/marker-icon-2x.png',
  'lib/images/marker-icon.png',
  'lib/images/marker-shadow.png',
  'lib/leaflet.css',
  'lib/leaflet.js',
  'manifest.webmanifest',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('tagada-site-') && n !== VERSION).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;   // cartes et Firebase : gérés ailleurs
  // Réseau d'abord, en redemandant toujours au serveur s'il y a du nouveau (« no-cache »),
  // pour que les mises à jour arrivent tout de suite ; sinon la copie gardée.
  e.respondWith(fetch(r.mode === 'navigate' ? r.url : r, { cache: 'no-cache' }).then(rep => { if (rep.ok) { const c = rep.clone(); caches.open(VERSION).then(x => x.put(r, c)); } return rep; })
    .catch(() => caches.match(r, { ignoreSearch: true }).then(m => m || caches.match('./index.html'))));
});
