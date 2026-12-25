/* 离线缓存 Service Worker：页面导航走网络优先，静态资源缓存优先，数据/图标跨域走缓存兜底 */
const VERSION = 'pba-2026-12-25-2'
const RUNTIME = VERSION + '-runtime'

// 预缓存应用外壳：index.html + 带哈希的主 JS/CSS + 图标，首次打开后断网也能启动
async function precacheShell() {
  const cache = await caches.open(RUNTIME)
  try {
    const res = await fetch('/index.html', { cache: 'reload' })
    if (!res.ok) return
    await cache.put('/index.html', res.clone())
    const html = await res.text()
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1])
    await Promise.all(assets.map((u) => cache.add(u).catch(() => {})))
  } catch (e) {}
  await Promise.all(['/manifest.json', '/static/pwa/apple-touch-icon-180.png', '/static/pwa/icon-192.png']
    .map((u) => cache.add(u).catch(() => {})))
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheShell().then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== RUNTIME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

function put(key, res) {
  if (!res || res.status !== 200) return
  const copy = res.clone()
  caches.open(RUNTIME).then((c) => c.put(key, copy)).catch(() => {})
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)

  // 页面导航：联网优先，失败（离线）回退到缓存的 index.html
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => { put('/index.html', res); return res })
        .catch(() => caches.match('/index.html').then((hit) => hit || Response.error()))
    )
    return
  }

  // 同源资源（/assets 带哈希、/static 静态文件与 OCR 模型）：缓存优先
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => { put(req, res); return res }))
    )
    return
  }

  // 跨域使用率数据（pokechamdb 快照）：联网优先，失败回退缓存
  if (url.hostname.endsWith('pokechamdb.com') && url.pathname.includes('/snapshots/')) {
    event.respondWith(
      fetch(req)
        .then((res) => { put(req, res); return res })
        .catch(() => caches.match(req).then((hit) => hit || Response.error()))
    )
    return
  }

  // 跨域图标：缓存优先
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => { put(req, res); return res }))
  )
})
