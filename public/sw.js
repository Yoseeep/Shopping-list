// Lets the app open without coverage. It keeps the files of the app and nothing else: no photos, no answers of the server.
const CACHE = 'app'
const FILES = ['/', '/app.js', '/offline.js', '/draw.js', '/aisles.js', '/style.css', '/inter.woff2']
const PATIENCE = 3000 // inside a shop the network often neither works nor fails
let badUntil = 0

/** All or nothing, so that files of two versions are never mixed. */
const keep = async () => {
  const c = await caches.open(CACHE)
  await c.addAll(FILES)
  for (const r of await c.keys()) if (!FILES.includes(new URL(r.url).pathname)) await c.delete(r) // files that the app no longer has
}
addEventListener('install', e => e.waitUntil(keep().then(() => skipWaiting())))
addEventListener('activate', e => e.waitUntil(clients.claim()))
addEventListener('fetch', e => {
  const { origin, pathname } = new URL(e.request.url)
  if (e.request.method === 'GET' && origin === location.origin && FILES.includes(pathname)) e.respondWith(answer(e, pathname))
})
/** The network first, so that a new version shows at once; the kept copy when it fails or takes too long. */
async function answer(e, path) {
  const kept = await (await caches.open(CACHE)).match(path)
  if (kept && Date.now() < badUntil) return kept
  const net = fetch(e.request)
  if (!kept) return net
  net.catch(() => {})
  const r = await Promise.race([net, new Promise(ok => setTimeout(ok, PATIENCE))]).catch(() => null)
  if (!r || r.status >= 500) { badUntil = Date.now() + 10000; return kept }
  if (e.request.mode === 'navigate') e.waitUntil(keep().catch(() => {}))
  return r
}
