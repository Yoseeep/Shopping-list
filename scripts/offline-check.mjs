// Uses the list with the network cut, hanging and back again. A small relay in front of the local server plays the coverage.
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import http from 'node:http'
import puppeteer from 'puppeteer-core'
const REAL = 'http://localhost:8799', U = 'http://localhost:8798', wait = ms => new Promise(r => setTimeout(r, ms))
let mode = 'ok', failed = 0
const relay = http.createServer((q, s) => {
  if (mode === 'cut') return q.socket.destroy()
  if (mode === 'hang') return
  const o = http.request(REAL + q.url, { method: q.method, headers: { ...q.headers, host: 'localhost:8799', ...(q.headers.origin ? { origin: REAL } : {}) } }, r => { s.writeHead(r.statusCode, r.headers); r.pipe(s) })
  o.on('error', () => s.destroy()); q.pipe(o)
}).listen(8798)
const ok = (name, good, extra = '') => { if (!good) failed++; console.log(good ? 'bien ' : 'MAL  ', name, extra) }
const sql = (q, v = []) => fetch(REAL + '/api/__sql', { method: 'POST', body: JSON.stringify([q, v]) }).then(r => r.json())
mkdirSync('tmp', { recursive: true })
const P = [['Jose', 'u1'], ['Ana', 'u2']].map(([name, id]) => ({ name, id: id.padEnd(36, '0'), t: randomBytes(32).toString('base64url') }))
const srv = spawn('npx', ['wrangler', 'dev', 'test/entry.ts', '--port', '8799', '--var', 'GOOGLE_CLIENT_ID:test'], { stdio: 'pipe', detached: true })
for (let i = 0; i < 80; i++) { try { await fetch(REAL); break } catch { await wait(500) } }
await sql('DELETE FROM families; DELETE FROM users; ' + P.map(p => `INSERT INTO users VALUES('${p.id}','g${p.id}','${p.name}',1); INSERT INTO sessions VALUES('${createHash('sha256').update(p.t).digest('hex')}','${p.id}',${Date.now() + 9e8});`).join(' '))
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }), errors = []
const open = async p => {
  const c = await b.createBrowserContext(), g = await c.newPage()
  await g.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  g.on('console', m => process.env.DEBUG && console.log('   ', m.text()))
  g.on('pageerror', e => errors.push(e.message))
  await c.setCookie({ name: '__Host-sid', value: p.t, domain: 'localhost', path: '/', secure: true, httpOnly: true, sameSite: 'Strict' })
  return g
}
const call = (g, m, p, body) => g.evaluate(async (m, p, body) => { const r = await fetch('/api/' + p, { method: m, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); return r.status === 204 ? null : r.json() }, m, p, body)
const see = g => g.evaluate(() => ({ open: [...document.querySelectorAll('.item:not(.done) .name')].map(x => x.textContent), done: [...document.querySelectorAll('.item.done .name')].map(x => x.textContent), band: document.querySelector('#offline')?.textContent ?? '', toast: document.querySelector('#toast.on')?.textContent ?? '', text: document.querySelector('#app').textContent }))
const tick = (g, name) => g.evaluate(n => [...document.querySelectorAll('.item')].find(x => x.querySelector('.name').textContent.startsWith(n)).querySelector('.tick').click(), name)
const until = async (g, fn, ms = 12000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(200)) if (fn(await see(g).catch(() => ({ open: [], done: [], band: '', toast: '', text: '' })))) return true; return false }
const back = async () => { mode = 'ok'; await Promise.all((await b.pages()).map(g => g.evaluate(() => dispatchEvent(new Event('online'))).catch(() => {}))) } // what a phone says when the coverage returns
const isDone = async id => (await sql('SELECT done_at FROM items WHERE id = ?', [id]))[0]?.done_at > 0
try {
  const a = await open(P[0]); await a.goto(U); await wait(500)
  const { id: f } = await call(a, 'POST', 'families', { name: 'Casa' }), cat = await call(a, 'GET', 'catalog?v=2'), jam = await call(a, 'GET', 'catalog?shop=j')
  const add = (r, qty = 1) => call(a, 'POST', `f/${f}/items`, { name: r[1], detail: r[3], catalogId: r[0], catalogPhoto: r[0][1] === ':' ? '' : r[4], qty })
  const find = (c, s) => c.rows.find(r => r[1].startsWith(s) && r[2]), milk = find(cat, 'Leche entera'), oil = find(jam, 'Aceite')
  const M = await add(milk, 2), O = await add(oil), bread = await call(a, 'POST', `f/${f}/items`, { name: 'Pan de la esquina' }), salt = await call(a, 'POST', `f/${f}/items`, { name: 'Sal' }), old = await call(a, 'POST', `f/${f}/items`, { name: 'Vinagre viejo' })
  await call(a, 'PATCH', `f/${f}/items/${old.id}`, { done: true })
  await a.reload(); await until(a, s => s.open.length === 4); await wait(2000)
  ok('la lista se ve con cobertura', (await see(a)).open.length === 4, (await see(a)).text.slice(0, 200)); if (failed) throw Error('sin lista no se puede seguir')
  const online = await a.evaluate(() => [...document.querySelectorAll('.item:not(.done) .price')].map(x => x.textContent).join('|'))

  const order = (await see(a)).open.join('|')

  mode = 'cut'; await a.reload().catch(() => {}); ok('abre sin cobertura', await until(a, s => s.open.length === 4)); let s = await see(a)
  ok('avisa de que no hay cobertura', s.band.includes('Sin cobertura'), s.band); ok('no guarda lo ya comprado', !s.done.length)
  ok('mismos precios que con cobertura', await a.evaluate(() => [...document.querySelectorAll('.item:not(.done) .price')].map(x => x.textContent).join('|')) === online, online)
  ok('mismo orden que con cobertura', s.open.join('|') === order, order)
  await a.screenshot({ path: 'tmp/off-1.png' })
  await a.click('#plus'); await wait(200); s = await see(a); ok('añadir avisa', s.toast.includes('cobertura') && !await a.$('dialog[open]'), s.toast); await a.screenshot({ path: 'tmp/off-2.png' })
  await a.click('.item .body'); await wait(200); ok('la ficha avisa', !await a.$('dialog[open]')); await a.click('#group'); await wait(200); ok('el grupo avisa', !await a.$('dialog[open]'))
  await tick(a, 'Leche'); await tick(a, 'Pan'); await tick(a, 'Sal'); await wait(300); s = await see(a); ok('marca sin cobertura', s.done.length === 3 && s.open.length === 1, s.band)
  await tick(a, 'Sal'); await wait(300); s = await see(a); ok('desmarca sin cobertura', s.done.length === 2 && s.open.length === 2); await a.screenshot({ path: 'tmp/off-3.png' })
  await a.reload().catch(() => {}); await until(a, s => s.open.length === 2); s = await see(a); ok('lo marcado sigue tras cerrar y abrir', s.done.length === 2, s.band)
  ok('el servidor aún no lo sabe', !await isDone(M.id))
  await sql("UPDATE families SET rev = rev + 1"); await sql('DELETE FROM items WHERE id = ?', [bread.id]) // someone at home took the bread off meanwhile

  mode = 'ok'; ok('al volver se quita el aviso', await until(a, s => !s.band)); await wait(500); s = await see(a)
  ok('al volver se guarda solo', await isDone(M.id) && !await isDone(salt.id) && !await isDone(O.id)); ok('respeta lo que quitó otra persona', !s.open.concat(s.done).some(x => x.startsWith('Pan')), JSON.stringify([s.open, s.done]))
  ok('no queda nada por enviar', await a.evaluate(() => JSON.parse(localStorage.getItem('pending') ?? 'null')?.list?.length ?? 0) === 0)
  await a.click('#plus'); ok('el catálogo vuelve a cargar', await a.waitForSelector('.aisle', { timeout: 8000 }).then(() => true, () => false)); await a.evaluate(() => document.querySelector('#add').close())

  mode = 'cut'; await tick(a, 'Sal'); ok('se corta con la app abierta', await until(a, s => s.band && s.done.some(x => x === 'Sal'))); await back(); await until(a, s => !s.band); await wait(300); ok('y se guarda después', await isDone(salt.id))

  mode = 'hang'; let t = Date.now(); await tick(a, 'Aceite'); ok('la red no responde: marca enseguida', await until(a, s => s.done.some(x => x.startsWith('Aceite')), 2500), `${Date.now() - t} ms`)
  t = Date.now(); a.reload().catch(() => {}); await wait(500); ok('y abre aunque no responda', await until(a, s => s.band && s.done.some(x => x.startsWith('Aceite')), 12000), `${((Date.now() - t) / 1000).toFixed(1)} s`)
  await back(); ok('y se guarda después', await until(a, s => !s.band, 20000) && (await wait(500), await isDone(O.id)))

  const size = await a.evaluate(async () => { let n = 0; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).matchAll()) n += (await r.blob()).size; return [n, localStorage.getItem('list').length] })
  ok('ocupa poco', size[0] < 300000 && size[1] < 20000, `app ${Math.round(size[0] / 1024)} KB, lista ${size[1]} letras`)
  await call(a, 'POST', `f/${f}/items`, { name: 'Secreto' }); await a.reload(); await until(a, s => s.open.length === 1)
  await a.click('#group'); await wait(500); await a.evaluate(() => [...document.querySelectorAll('.menu button')].find(x => x.textContent === 'Salir de la cuenta').click()); await wait(1500)
  ok('al salir no queda la lista en el móvil', await a.evaluate(() => localStorage.getItem('list') === null && localStorage.getItem('pending') === null))
  mode = 'cut'; await a.reload().catch(() => {}); await wait(1500); s = await see(a); ok('sin sesión no enseña nada', !s.text.includes('Secreto') && s.text.includes('cobertura'), s.text)
  // The session ends from another device while this one has no coverage.
  mode = 'ok'; const n = await open(P[1]); await n.goto(U); await wait(500); const { id: g2 } = await call(n, 'POST', 'families', { name: 'Ana' }); await call(n, 'POST', `f/${g2}/items`, { name: 'Privado' }); await n.reload(); await until(n, s => s.open.length === 1); await wait(2500)
  mode = 'cut'; await n.reload().catch(() => {}); ok('segunda persona, abre sin cobertura', await until(n, s => s.open.length === 1)); await sql('DELETE FROM sessions'); await back()
  ok('sesión cerrada desde otro móvil: pide entrar', await until(n, s => s.text.includes('Tu sesión ha terminado'))); ok('y borra la lista guardada', await n.evaluate(() => localStorage.getItem('list') === null))
} catch (e) { failed++; console.log('FALLO', e) } finally {
  console.log('errores de la página:', errors, '| fallos:', failed); await b.close(); relay.close(); relay.closeAllConnections(); process.kill(-srv.pid); process.exitCode = failed || errors.length ? 1 : 0
}
