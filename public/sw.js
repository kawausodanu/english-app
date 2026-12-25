const cachePrefix = "visual-english-shell-";
const cacheName = `${cachePrefix}v1`;
const shellUrls = new Set([
  "./",
  "./style.css",
  "./app.js",
  "./speech.js",
  "./fonts/instrument-serif.woff2",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
].map((path) => new URL(path, self.registration.scope).href));

self.addEventListener("install", (event) => {
  const requests = [...shellUrls].map((url) => new Request(url, {
    cache: "reload",
    redirect: "error",
    credentials: "same-origin",
  }));
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(requests)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  // アプリ本体の静的URLだけが対象。API、サンプルデータ、外部画像を保存しない。
  if (request.method !== "GET" || !shellUrls.has(request.url)) return;
  event.respondWith((async () => {
    try {
      // 接続できるときはAccessのログイン画面や拒否もそのままブラウザに返す。
      return await fetch(request);
    } catch {
      const cached = await caches.match(request, { cacheName });
      return cached ?? Response.error();
    }
  })());
});
