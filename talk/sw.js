/**
 * 💬 업무 메신저 서비스 워커 — 알림을 띄우고, 인터넷이 잠깐 끊겨도 화면은 열리게 한다.
 * 업무 내용(/api/*)은 절대 저장하지 않는다. 범위는 /talk/ 뿐이라 work 의 다른 화면은 건드리지 않는다.
 */
const SHELL = 'nstalk-shell';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// 늘 새 화면을 먼저 받고, 받지 못할 때만 저장해 둔 화면을 쓴다 (옛 화면이 남아 있는 일이 없게)
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith('/talk/')) return;
  e.respondWith((async () => {
    const box = await caches.open(SHELL), key = e.request.mode === 'navigate' && u.pathname === '/talk/' ? '/talk/' : e.request;
    try { const r = await fetch(e.request); if (r.ok && !r.redirected) e.waitUntil(box.put(key, r.clone())); return r; } catch (err) { const hit = await box.match(key); if (hit) return hit; throw err; }
  })());
});

// 아이폰은 알림 신호를 받고 화면에 띄우지 않으면 등록을 취소한다 → 내용이 이상해도 반드시 띄운다
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch (_) {}
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || '업무 메신저', { body: d.body || '새 글이 있어요', tag: d.tag || 'talk', renotify: true, icon: '/talk/icon-192.png', badge: '/talk/badge.png', data: { url: d.url || '/talk/' } }),
    self.navigator.setAppBadge ? self.navigator.setAppBadge().catch(() => {}) : null,
    self.clients.matchAll({ type: 'window' }).then((l) => l.forEach((c) => c.postMessage({ type: 'new' }))),
  ]));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const u = new URL((e.notification.data && e.notification.data.url) || '/talk/', location.origin), to = u.origin === location.origin && u.pathname === '/talk/' ? u : new URL('/talk/', location.origin);
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (l) => {
    const c = l.find((x) => new URL(x.url).pathname.startsWith('/talk/'));
    if (!c) return self.clients.openWindow(to.href);
    c.postMessage({ type: 'go', hash: decodeURIComponent(to.hash.slice(1)) }); return c.focus();
  }));
});
