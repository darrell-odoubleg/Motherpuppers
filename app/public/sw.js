// 2026-12-17: the staff app now just opens The Pack (see index.html), so it no longer keeps
// anything offline. This version removes the old cached tab-bar app and switches itself off.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) await caches.delete(k);
    await self.registration.unregister();
    for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate('https://thepack.motherpuppers.net/').catch(() => {});
  })());
});
