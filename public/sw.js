const CACHE_NAME = 'twidy-pwa-v2';
const PRECACHE_URLS = ['/logo.png', '/favicon.png'];

self.addEventListener('install', event => {
    // Jangan menahan aktivasi versi baru karena tab lama masih terbuka.
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache => cache.addAll(PRECACHE_URLS))
    );
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.filter(key => key.startsWith('twidy-pwa-') && key !== CACHE_NAME).map(key => caches.delete(key)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);

    // API, request non-GET, dan request lintas-origin tidak boleh masuk cache PWA.
    if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

    if (request.mode === 'navigate') {
        // Selalu ambil HTML terbaru dari server. Cache hanya menjadi fallback saat offline.
        event.respondWith((async () => {
            try {
                const response = await fetch(request, { cache: 'no-store' });
                if (response && response.ok) {
                    const cache = await caches.open(CACHE_NAME);
                    await cache.put('/', response.clone());
                }
                return response;
            } catch (error) {
                return (await caches.match('/')) || Response.error();
            }
        })());
        return;
    }

    // Aset statis: utamakan jaringan agar file yang diperbarui segera terambil.
    event.respondWith((async () => {
        try {
            const response = await fetch(request);
            if (response && response.ok) {
                const cache = await caches.open(CACHE_NAME);
                cache.put(request, response.clone()).catch(() => {});
            }
            return response;
        } catch (error) {
            return (await caches.match(request)) || Response.error();
        }
    })());
});
