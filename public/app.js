import { draw, known as drawable } from './draw.js'
import * as kept from './offline.js'
import { sorter } from './aisles.js'
// Every piece of user text reaches the page through h(), which only ever creates text nodes.
const $ = id => document.getElementById(id)
function h(tag, props, ...kids) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
    else if (k === 'class' || k.includes('-') || k === 'for') e.setAttribute(k === 'for' ? 'for' : k, v)
    else e[k] = v
  }
  e.append(...kids.flat(Infinity).filter(x => x !== null && x !== undefined && x !== false))
  return e
}
const ICONS = {
  person: 'M9 11.5a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2ZM2.5 19.5c.5-3.6 3-5.6 6.5-5.6s6 2 6.5 5.6ZM16 11.3a3 3 0 1 0-.8-5.9M17.600 14.3c2.2.5 3.5 2.2 3.9 5.2h-2.600', store: 'M4 9.5h16l-1.6 9a2 2 0 0 1-2 1.700H7.600a2 2 0 0 1-2-1.700ZM8 9.5l3-5.5M16 9.5l-3-5.5',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', x: 'M6 6l12 12M18 6 6 18', check: 'm5 12.5 4.5 4.5L19 7.5', find: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16.5 16.5 21 21', bin: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5', next: 'm9 6 6 6-6 6', prev: 'm15 6-6 6 6 6', more: 'm7 10 5 5 5-5', share: 'M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2', dots: 'M5 12h.01M12 12h.01M19 12h.01', menu: 'M12 5h.01M12 12h.01M12 19h.01' }
function icon(name) {
  const make = (tag, props) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(props)) e.setAttribute(k, v); return e }
  const svg = make('svg', { class: 'ico', viewBox: '0 0 24 24', 'aria-hidden': 'true' })
  svg.append(make('path', { d: ICONS[name] }))
  return svg
}
const STORES = ['Mercadona', 'Carrefour', 'Lidl', 'Aldi', 'El Jamón', 'MAS', 'Cash Fresh']
const PHOTO_HOST = 'https://prod-mercadona.imgix.net/images/'
/** Address of a photo of Open Food Facts, written in the catalogue as «front_es.9» or «front_es.9@barcode». */
function openPhoto(id, photo) {
  const [file, code = id.slice(2)] = photo.split('@')
  return `https://images.openfoodfacts.org/images/products/${code.padStart(13, '0').replace(/^(...)(...)(...)/, '$1/$2/$3/')}/${file}.200.jpg`
}
const OLD = 60 * 86400000
const norm = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
const euro = c => (c / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })
const day = t => new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })
const memo = { get: k => { try { return localStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, v) } catch { /* private mode */ } }, del: k => { try { localStorage.removeItem(k) } catch { /* private mode */ } } }

// Text size, kept on this device only: each person chooses it on their own phone.
let textSize = memo.get('text') ?? ''
const setText = v => { textSize = v; memo.set('text', v); document.documentElement.dataset.text = v }
setText(textSize)
// Order of the list, also kept on this device only. Empty is the usual one: as things are found in the shop.
let order = memo.get('order') ?? ''
const setOrder = v => { order = v; memo.set('order', v) }

let user = null, families = [], fam = null, S = null, view = 'person', store = memo.get('store') ?? 'Mercadona'
const SHOPS = [['', 'Mercadona'], ['a', 'Aldi'], ['j', 'El Jamón'], ['l', 'Lidl'], ['c', 'Carrefour'], ['m', 'MAS'], ['f', 'Cash Fresh']] // the letter starts the ids of its products
const shopOf = id => (SHOPS.find(s => s[0] && id.startsWith(s[0] + ':')) ?? SHOPS[0])[1]
let catalogs = new Map(), byId = new Map(), sectionOf = new Map(), shop = memo.get('shop') ?? 'Mercadona', polling = null, toastTimer = 0
const dates = new Map() // when the prices of each shop were read

/* ---------- Without coverage ---------- */
const read = k => { try { return JSON.parse(memo.get(k)) } catch { return null } }
let offline = false, borrowed = false // whether the last request failed, and whether what shows came from the phone and not from the server
let pending = read('pending') ?? { user: '', list: [] } // ticks the server does not know yet
const NO_NET = 'No hay cobertura. Prueba otra vez cuando\u00a0vuelva.'
const keepPending = list => { pending = { user: user.id, list }; list.length ? memo.set('pending', JSON.stringify(pending)) : memo.del('pending') }
const keepList = () => { if (S && user) memo.set('list', JSON.stringify(kept.pack({ ...S, prices: [...S.prices.values()].flat() }, user, fam, { byId, sectionOf, dates }, pending.list))) }
const forget = () => { memo.del('list'); memo.del('pending'); pending = { user: '', list: [] } }
function setOffline(v) {
  if (offline === v) return
  offline = v
  if (S && user) render()
  if (!v && user) catchUp().catch(() => {})
}
/** Loads what could not be loaded while there was no coverage. */
async function catchUp() {
  loadCatalog()
  if (!borrowed) return
  borrowed = false
  try { const me = await api('GET', 'me'); user = me.user; families = me.families; fam = families.find(f => f.id === fam?.id) ?? fam } catch (e) { borrowed = true; throw e }
  await askInvite()
}
/** Opens the list kept in the phone. False when there is none. */
function openKept() {
  const k = kept.unpack(read('list'))
  if (!k) return false
  user = k.user; fam = k.fam; families = [fam]; borrowed = offline = true
  useRows(k); S = shape(k.state); render(); start()
  return true
}
function useRows(k) {
  for (const r of k.rows) if (!byId.has(r[0])) byId.set(r[0], r)
  for (const [id, name] of k.sections) if (!sectionOf.has(id)) sectionOf.set(id, name)
  for (const [name, at] of k.dates) if (!dates.has(name)) dates.set(name, at)
}
/** For what cannot be done without coverage: says so instead of opening something that would not work. */
const online = fn => () => offline ? toast('No hay cobertura. Puedes ver la lista y marcar lo\u00a0comprado.') : fn()
const offlineNotice = () => {
  const n = pending.list.filter(p => p.f === fam.id).length
  return offline ? h('div', { class: 'col' }, h('p', { class: 'offline', id: 'offline', role: 'status' }, h('b', {}, 'Sin cobertura'),
    h('span', {}, n ? `${n === 1 ? 'Un cambio se guardará' : `${n} cambios se guardarán`} al\u00a0volver.` : 'Puedes ver la lista y marcar lo\u00a0comprado.'))) : ''
}
/** Sends the ticks made without coverage. One that the server refuses (someone took it off the list) is dropped. */
async function sendPending() {
  for (const p of [...pending.list]) {
    try { await api('PATCH', `f/${p.f}/items/${p.id}`, { done: p.done }) } catch (e) {
      if (e.offline || e.status === 401) throw e
      if (e.status === 429 || e.status >= 500) return
      if (S) S.rev = 0 // what shows is wrong: ask for everything again
    }
    keepPending(pending.list.filter(q => q !== p))
  }
}
/** Ticks something or undoes it. It shows and is kept at once, and reaches the server now or when the coverage is back. */
async function setDone(i, done) {
  keepPending(kept.mark(pending.list, fam.id, i.id, done, Date.now()))
  S.items = kept.overlay(S.items, pending.list, fam.id); keepList()
  const sent = refresh().catch(e => { if (!e.offline) throw e })
  sent.catch(() => {}) // it may still fail after nobody waits for it
  if (!offline) await Promise.race([sent, new Promise(ok => setTimeout(ok, 1000))]) // a network that hangs is not waited for
  if (S && user) render()
}

/** Without an answer in this time, it counts as no coverage: inside a shop, requests often just hang. */
const patience = () => !S ? (memo.get('list') ? 3000 : 15000) : offline || borrowed ? 5000 : 10000
async function api(method, path, body) {
  const raw = body instanceof Blob, big = raw || path.startsWith('catalog')
  let r, d
  const lost = () => { setOffline(true); return Object.assign(new Error(NO_NET), { offline: true }) }
  try {
    r = await fetch('/api/' + path, { method, signal: big ? undefined : AbortSignal.timeout(patience()), body: body === undefined ? undefined : raw ? body : JSON.stringify(body), headers: body === undefined ? {} : { 'content-type': raw ? body.type : 'application/json' } })
    if (r.status !== 204) d = await r.json().catch(e => { if (r.ok || e.name !== 'SyntaxError') throw e; return {} })
  } catch { throw lost() }
  setOffline(false)
  if (r.status === 401) memo.del('list')
  if (r.status === 401 && user) { stop(); user = null; S = null; showLogin('Tu sesión ha terminado. Vuelve a entrar.') }
  if (r.status === 204) return null
  if (!r.ok) throw Object.assign(new Error(d.error ?? 'Algo ha fallado. Prueba otra vez.'), { status: r.status })
  return d
}
/** Runs an action from a button: blocks double taps and shows any error. */
async function run(button, fn) {
  if (button) button.disabled = true
  try { return await fn() } catch (e) { toast(e.message) } finally { if (button) button.disabled = false }
}
const act = fn => ev => run(ev.currentTarget, () => fn(ev))

function toast(message, label, fn) {
  const t = $('toast'), open = [...document.querySelectorAll('dialog[open]')].pop()
  ;(open ?? document.body).append(t) // a modal dialog hides whatever sits outside it
  t.replaceChildren(h('span', {}, message), label ? h('button', { onclick: act(async () => { t.className = ''; await fn() }) }, label) : '')
  t.className = 'on'
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = '' }, 6000)
}
function openDialog(id, ...kids) {
  const d = $(id)
  if (d.contains($('toast'))) document.body.append($('toast'))
  d.replaceChildren(...kids)
  if (!d.open) d.showModal()
  d.scrollTop = 0
}
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('click', e => { if (e.target === d) d.close() })
  d.addEventListener('close', () => { document.body.append($('toast')); if (d.id !== 'ask') d.replaceChildren() })
}
function confirmDo(message, label, fn) {
  openDialog('ask', h('p', {}, message), h('div', { class: 'actions' },
    h('button', { class: 'btn plain', onclick: () => $('ask').close() }, 'Cancelar'),
    h('button', { class: 'btn', onclick: act(async () => { await fn(); $('ask').close() }) }, label)))
}

const demo = () => h('div', { class: 'rows demo', 'aria-hidden': 'true' }, [['🥛', 'Leche', '0,96 €', true], ['🍌', 'Plátanos', '2,52 €'], ['☕', 'Café', '3,50 €']].map(([pic, name, price, on]) =>
  h('div', { class: on ? 'on' : '' }, h('i', {}, icon('check')), h('span', {}, pic), h('b', {}, name), h('small', {}, price))))
const closeButton = id => h('button', { class: 'round', 'aria-label': 'Cerrar', onclick: () => $(id).close() }, icon('x'))

/* ---------- Sign-in ---------- */
let gsi
const loadGoogle = () => gsi ??= new Promise((ok, no) => document.head.append(h('script', { src: scriptUrl(SCRIPTS[0]), async: true, onload: ok, onerror: () => { gsi = undefined; no(new Error('No se ha podido cargar el acceso de Google. ¿Tienes un bloqueador?')) } })))
const SCRIPTS = ['https://accounts.google.com/gsi/client', '/sw.js']
const policy = globalThis.trustedTypes?.createPolicy('app', { createScriptURL: u => { if (!SCRIPTS.includes(u)) throw new TypeError(u); return u } })
const scriptUrl = u => policy ? policy.createScriptURL(u) : u
/** Keeps the files of the app in the phone, so that it opens without coverage. */
const keepApp = () => navigator.serviceWorker?.register(scriptUrl('/sw.js')).catch(() => { /* it still works with coverage */ })

async function showLogin(message) {
  document.querySelectorAll('dialog[open]').forEach(d => d.close())
  const box = h('div', { id: 'google' })
  $('app').replaceChildren(h('main', { class: 'login' }, h('div', {},
    demo(),
    h('h1', {}, 'La compra de casa, sin reescribirla'),
    h('p', {}, message ?? (invite() ? 'Te han invitado a una lista. Entra con Google para verla.' : 'Apunta una vez y vuelve a añadirlo con un toque. Con foto, precio y el súper donde está.')),
    box, h('p', { class: 'muted' }, 'Solo guardamos lo que apuntas, tu nombre y tu foto, si la\u00a0pones. ', h('a', { href: '/privacidad' }, 'Privacidad')))))
  try {
    const { nonce, clientId } = await api('POST', 'auth/start', {})
    if (!clientId) return box.replaceChildren('El acceso con Google todavía no está configurado.')
    await loadGoogle()
    google.accounts.id.initialize({
      client_id: clientId, nonce, ux_mode: 'popup',
      callback: async ({ credential }) => {
        try { await api('POST', 'auth/google', { credential }); await boot() } catch (e) { await showLogin(e.message) }
      },
    })
    google.accounts.id.renderButton(box, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', locale: 'es' })
  } catch (e) { box.replaceChildren(h('span', {}, e.message + ' '), h('button', { class: 'link', onclick: () => showLogin() }, 'Reintentar')) }
}

/* ---------- Install on the phone ---------- */
const IPHONE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) // an iPad says it is a Mac
const ANDROID = /Android/.test(navigator.userAgent)
const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches
let installer = null // Android's own install window, when the browser offers it
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e })
addEventListener('appinstalled', () => { hideInstall(); toast('Instalada. La tienes con tus otras apps.') })
const hideInstall = () => { memo.set('install', 'no'); if (S) render() }
async function install() {
  if (!installer) return showInstall()
  const e = installer
  installer = null // it only works once; after that, the steps
  await e.prompt()
}
function showInstall() {
  const iphone = ['En un iPhone', [
    ['Toca ', h('b', {}, 'Compartir'), ' ', icon('share'), '. Si no lo ves, está dentro de los tres puntos ', icon('dots'), '.'],
    ['Baja y elige ', h('b', {}, 'Añadir a pantalla de inicio'), '.'],
    ['Si aparece ', h('b', {}, 'Abrir como app web'), ', déjalo activado. Toca ', h('b', {}, 'Añadir'), '.'],
  ], 'Si no te sale la opción, abre esta página en Safari. La primera vez puede que tengas que volver a entrar con Google.']
  const android = ['En un Android', [
    ['Toca el menú del navegador ', icon('menu'), '. En Chrome está arriba a la derecha.'],
    ['Elige ', h('b', {}, 'Añadir a pantalla de inicio'), ' o ', h('b', {}, 'Instalar aplicación'), '.'],
    ['Confirma con ', h('b', {}, 'Instalar'), '.'],
  ], 'Si no te sale la opción, abre esta página en Chrome.']
  const one = IPHONE ? iphone : ANDROID ? android : null
  openDialog('sheet', h('div', { class: 'pad' },
    h('div', { class: 'head' }, h('h2', {}, 'Instalar la app'), closeButton('sheet')),
    h('p', {}, one ? 'Se abrirá a pantalla completa, con su propio icono. No hace falta ninguna tienda.' : `Abre ${location.host} en el móvil y sigue estos pasos.`),
    (one ? [one] : [iphone, android]).map(([title, steps, help]) => [one ? '' : h('h3', {}, title), h('ol', { class: 'steps' }, steps.map(s => h('li', {}, h('span', {}, s)))), h('p', { class: 'muted' }, help)])))
}
/** Only shown inside, once signed in: an iPhone hands the session over to the app when it is installed. */
const installNotice = () => (IPHONE || ANDROID) && !installed() && memo.get('install') !== 'no' ? h('div', { class: 'col' }, h('aside', { class: 'install', 'aria-label': 'Instalar la app' },
  h('img', { src: '/icon-192.png', alt: '', width: 44, height: 44 }), h('p', {}, h('b', {}, 'Ponla en tu móvil'), h('span', {}, 'Como una app más')),
  h('button', { class: 'go', id: 'install', onclick: act(install) }, 'Instalar'), h('button', { class: 'x', id: 'no-install', 'aria-label': 'No mostrar más este aviso', onclick: hideInstall }, icon('x')))) : ''

/* ---------- Invitations ---------- */
const invite = () => { try { return sessionStorage.getItem('invite') } catch { return null } }
const setInvite = v => { try { v ? sessionStorage.setItem('invite', v) : sessionStorage.removeItem('invite') } catch { /* private mode */ } }
function takeInvite() {
  const m = /^#invitar=([\w-]{43})$/.exec(location.hash)
  if (!m) return
  setInvite(m[1]); history.replaceState(null, '', '/') // keep the token out of the history
}
async function askInvite() {
  const token = invite()
  if (!token) return
  try {
    const i = await api('POST', 'invites/look', { token })
    confirmDo(`${i.by} te invita al grupo «${i.name}». Veréis la misma lista.`, 'Unirme', async () => {
      const { id } = await api('POST', 'invites/accept', { token }); setInvite(null); await boot(id)
    })
  } catch (e) { toast(e.message) } finally { setInvite(null) }
}

/* ---------- Data ---------- */
async function boot(open) {
  let me
  try { me = await api('GET', 'me') } catch (e) { if ((e.offline || e.status >= 500) && !S && openKept()) return; throw e }
  user = me.user; families = me.families; borrowed = false
  if (pending.user !== user.id) keepPending([])
  const k = kept.unpack(read('list'))
  if (k?.user.id === user.id) useRows(k); else memo.del('list')
  fam = families.find(f => f.id === (open ?? memo.get('fam'))) ?? families[0] ?? null
  if (!fam) { stop(); S = null; showFirst() } else try { await openFamily(fam.id) } catch (e) { if ((e.offline || e.status >= 500) && k?.fam.id === fam.id && openKept()) return; throw e }
  loadCatalog()
  await askInvite()
}
async function openFamily(id) {
  const before = [fam, S]
  stop(); fam = families.find(f => f.id === id); S = null
  try { await refresh() } catch (e) { if (before[1]) { [fam, S] = before; if (user) { render(); start() } } throw e }
  memo.set('fam', id); start()
}
async function refresh() {
  if (!fam) return
  await sendPending()
  if (!fam) return
  const id = fam.id, d = await api('GET', `f/${id}/state` + (S ? `?rev=${S.rev}` : ''))
  if (d.same || fam?.id !== id || (S && d.rev < S.rev)) return // an older answer may arrive late
  S = shape(d)
  fam.name = d.name; fam.role = d.role
  keepList(); render(); if ($('add').open) drawResults()
}
/** The state as the screens use it, with the ticks not sent yet already applied. */
const shape = d => ({ ...d, items: kept.overlay(d.items, pending.list, fam.id), product: new Map(d.products.map(p => [p.id, p])), prices: Map.groupBy ? Map.groupBy(d.prices, p => p.productId) : group(d.prices) })
const group = list => { const m = new Map(); for (const p of list) m.set(p.productId, [...(m.get(p.productId) ?? []), p]); return m }
const start = () => { stop(); polling = setInterval(() => { if (!document.hidden) poll() }, 8000) }
const stop = () => clearInterval(polling)
async function poll() {
  try { await refresh() } catch (e) { if (e.status === 404) { toast('Ya no estás en ese grupo.'); await boot() } }
}
const look = () => { if (!document.hidden && user && fam) poll() }
document.addEventListener('visibilitychange', look); addEventListener('online', look); addEventListener('offline', look)
let loading = null
const loadCatalog = () => loading ??= loadShops().finally(() => { loading = null; keepList() })
async function loadShops() {
  await Promise.all(SHOPS.filter(([, name]) => !catalogs.has(name)).map(async ([letter, name]) => {
    try {
      const c = await api('GET', letter ? `catalog?shop=${letter}` : 'catalog?v=2'), files = new Map()
      let at = 0
      for (const [id, n] of c.counts) files.set(id, c.rows.slice(at, at += n))
      const sections = c.tree.map(([name, parts]) => ({ name, parts: parts.filter(([id]) => files.has(id)).map(([id, label]) => ({ name: label, rows: files.get(id) })) })).filter(s => s.parts.length)
      for (const s of sections) for (const p of s.parts) for (const r of p.rows) sectionOf.set(r[0], `${p.name} ${s.name}`)
      const rows = new Map(c.rows.map(r => [r[0], r]))
      for (const [id, r] of rows) byId.set(id, r)
      dates.set(name, c.at)
      catalogs.set(name, { sections, rows: [...rows.values()].map(r => ({ r, key: norm(r[1] + ' ' + r[3]) })) })
      if (S) render(); if ($('add').open && (query || name === shop)) drawResults()
    } catch { /* the list works without the catalogue */ }
  }))
}
const url = p => `f/${fam.id}/${p}`
async function change(method, path, body) { const r = await api(method, url(path), body); await refresh(); return r }

/** Prices of a product. When it comes from a shop's catalogue and that shop publishes a price, that one counts. */
function pricesOf(p) {
  const row = p.catalogId && byId.get(p.catalogId), from = row && shopOf(p.catalogId)
  return (S.prices.get(p.id) ?? []).map(x => row && row[2] !== null && x.store === from ? { ...x, cents: row[2], at: dates.get(from), live: true } : x)
}
const mine = productId => S.items.find(i => i.productId === productId && i.userId === user.id && !i.doneAt)

/* ---------- Pieces ---------- */
function picture(p) {
  const section = p.catalogId ? sectionOf.get(p.catalogId) : p.section
  const letter = () => h('span', { class: 'pic', 'aria-hidden': 'true' }, p.catalogId || p.section || drawable(p.name) ? draw(p.name, p.detail, section, p.sample ? '' : byId.get(p.catalogId)?.[5]) : [...p.name][0].toUpperCase())
  // Photos of the other shops are not kept in the list: taken out of data/, they disappear everywhere.
  const other = p.catalogId?.[1] === ':' && byId.get(p.catalogId)?.[4]
  const src = p.photoId ? `/api/${url('photos/' + p.photoId)}` : other ? openPhoto(p.catalogId, other) : p.catalogPhoto ? `${PHOTO_HOST}${p.catalogPhoto}?fit=crop&h=300&w=300` : ''
  if (!src) return letter()
  const img = h('img', { class: 'pic', alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', src })
  img.addEventListener('error', () => img.replaceWith(letter()))
  return img
}
/** What to pay for `qty`, as the right-hand column of a row. With several shops it shows the cheapest. */
function priceOf(prices, qty) {
  const known = prices.filter(x => x.cents !== null).sort((a, b) => a.cents - b.cents), x = known[0], units = qty > 1 ? h('small', {}, `${qty} uds.`) : ''
  if (!x) return h('span', { class: 'price' }, units)
  return h('span', { class: 'price' + (Date.now() - x.at > OLD ? ' old' : ''), title: `Precio del ${day(x.at)}` }, euro(x.cents * qty), units)
}
/** A name whose last two words stay together, so that no word is left alone on the last line. */
function tidy(text) {
  const m = /^(.+ )?(\S+ \S+)$/.exec(text)
  return m ? [m[1], h('span', { class: 'pair' }, m[2])] : text
}
/** "Pack 6 × 1 L" may only break before the amount. */
function amount(text) {
  const m = /^(\D+) (\d.*)$/.exec(text)
  return m ? [m[1] + ' ', h('span', { class: 'pair' }, m[2])] : text
}
/** Where two long words do not fit side by side, that name gets slightly smaller letters instead of leaving one alone. */
function fitNames() {
  const names = [...document.querySelectorAll('.name:has(>.pair)')]
  if (!names.length) return
  document.documentElement.classList.add('measuring')
  const sizes = names.map(n => [n.getBoundingClientRect().width, n.querySelector('.pair').getBoundingClientRect().width / (parseFloat(n.style.getPropertyValue('--fit')) || 1)])
  document.documentElement.classList.remove('measuring')
  names.forEach((n, k) => { const [room, need] = sizes[k]; if (room && need > room - 1) n.style.setProperty('--fit', String(Math.max(0.75, Math.floor(room / need * 97) / 100))) })
}
const refit = () => { document.querySelectorAll('.name').forEach(n => n.style.removeProperty('--fit')); fitNames() }
new MutationObserver(fitNames).observe(document.body, { childList: true, subtree: true })
addEventListener('resize', refit); document.fonts?.addEventListener('loadingdone', refit)
let editing = false // your own rows show − and + instead of the price
function line(i, only) {
  const p = S.product.get(i.productId), all = pricesOf(p), prices = only ? all.filter(x => x.store === only) : all
  const place = only && prices[0]?.place, edit = editing && view === 'person' && i.userId === user.id && !i.doneAt
  const shops = only ? '' : all.length > 1 ? all.map(x => x.cents === null ? x.store : `${x.store} ${euro(x.cents)}`).map(t => t.replaceAll(' ', '\u00a0')).join(', ') : all[0]?.store
  return h('div', { class: 'item' + (i.doneAt ? ' done' : '') + (edit ? ' edit' : '') },
    h('button', { class: 'tick', id: 't' + i.id, 'aria-label': (i.doneAt ? 'Volver a poner ' : 'Comprado: ') + p.name, onclick: act(() => i.doneAt ? setDone(i, false) : bought(i, p)) }, icon('check')),
    picture(p),
    h('button', { class: 'body', id: 'b' + i.id, onclick: online(() => openProduct(p.id, i.id)) },
      h('span', { class: 'name' }, tidy(p.name)),
      h('span', { class: 'under' }, h('span', {}, [shops, p.detail, place && 'Está en: ' + place, p.note].filter(Boolean).map(t => h('i', {}, amount(t)))), edit ? '' : priceOf(prices, i.qty))),
    edit ? stepper(p, 'l', { productId: p.id }) : '')
}
async function bought(i, p) {
  const row = $('t' + i.id)?.closest('.item')
  row?.classList.add('going') // shows the tick at once, before the server answers
  try { await setDone(i, true) } catch (e) { row?.classList.remove('going'); throw e }
  toast(`${p.name}: comprado`, 'Deshacer', () => setDone(i, false))
}
function arranged(items) {
  const by = sorter(order), of = i => { const p = S.product.get(i.productId); return { i, name: p.name, section: sectionOf.get(p.catalogId), at: i.addedAt } }
  return items.map(of).sort(by).map(x => x.i)
}
const people = () => [...S.members].sort((a, b) => (b.id === user.id) - (a.id === user.id))
/** How someone looks in this group: their photo, their emoji or the initial of their name. */
function face(m, size = '') {
  const sign = () => h('span', { class: `who ${size}${m.emoji ? ' emoji' : ''}`, 'aria-hidden': 'true' }, m.emoji || [...m.name][0].toUpperCase())
  if (!m.photoId && !m.src) return sign()
  const img = h('img', { class: `who ${size}`, alt: '', src: m.src ?? `/api/${url('faces/' + m.photoId)}` })
  img.addEventListener('error', () => img.replaceWith(sign())) // without coverage there are no photos
  return img
}
const block = (title, items, only, extra) => items.length ? h('section', {}, h('div', { class: 'head2' }, h('h2', {}, title), extra ?? ''), h('div', { class: 'rows' }, arranged(items).map(i => line(i, only)))) : ''

/** Puts one more or one less of a product in your own list. At one, "less" takes it off the list. */
function stepper(p, where, body) {
  const q = mine(p.id)?.qty ?? 0
  return h('div', { class: 'stepper' + (q ? '' : ' off') },
    q ? h('button', { id: `${where}-less-${p.id}`, 'aria-label': q > 1 ? `Uno menos de ${p.name}` : `Quitar ${p.name}`, onclick: act(() => less(p)) }, icon(q > 1 ? 'minus' : 'bin')) : '',
    q ? h('span', { 'aria-label': `${q} en tu lista` }, String(q)) : '',
    h('button', { id: `${where}-more-${p.id ?? body.catalogId}`, 'aria-label': `${q ? 'Uno más de' : 'Añadir'} ${p.name}`, onclick: act(() => add(body, p.name)) }, icon('plus')))
}
const created = new Set() // products that did not exist until you added them in this visit
async function less(p) {
  const i = mine(p.id)
  if (!i) return
  if (i.qty > 1) return change('PATCH', `items/${i.id}`, { qty: i.qty - 1 })
  // A product added by mistake leaves no trace in the history, unless someone has already used or completed it.
  const mistake = created.has(p.id) && !p.photoId && !p.note && !S.items.some(x => x.productId === p.id && x.id !== i.id) && !(S.prices.get(p.id) ?? []).some(x => x.cents !== null || x.place)
  await change('DELETE', mistake ? `products/${p.id}` : `items/${i.id}`)
  toast(`${p.name}: quitado`, 'Deshacer', () => add(mistake ? { name: p.name, ...(p.catalogId ? { detail: p.detail, catalogId: p.catalogId, catalogPhoto: p.catalogPhoto } : {}) } : { productId: p.id }, p.name))
}

/* ---------- Main screen ---------- */
function render() {
  const focus = document.activeElement?.id
  const open = S.items.filter(i => !i.doneAt), done = S.items.filter(i => i.doneAt)
  const tab = (id, label) => h('button', { id: 'tab-' + id, 'aria-pressed': String(view === id), onclick: () => { view = id; render(); scrollTo(0, 0) } }, icon(id), h('span', {}, label))
  let body
  if (!open.length) body = h('div', { class: 'empty' }, h('div', { class: 'badge' }, icon('check')), h('h2', {}, 'No falta nada'), h('p', {}, S.products.length ? 'Toca «Añadir» y elige entre lo que ya habéis comprado otras veces.' : 'Añade lo primero. La próxima vez estará aquí para ponerlo con un toque.'))
  else if (view === 'person') body = people().map(m => block(m.id === user.id ? `${m.name}\u00a0(tú)` : m.name, open.filter(i => i.userId === m.id), undefined,
    m.id === user.id && h('button', { class: 'link', id: 'edit', 'aria-pressed': String(editing), onclick: () => { if (!editing && offline) return online()(); editing = !editing; render() } }, editing ? 'Hecho' : 'Editar')))
  else body = storeView(open)
  $('app').replaceChildren(
    h('header', { class: 'top col' }, h('div', { class: 'bar' }, h('div', {}, h('h1', {}, fam.name), open.length ? h('p', {}, open.length === 1 ? 'Falta 1 cosa' : `Faltan ${open.length} cosas`) : ''),
      h('button', { id: 'group', onclick: online(openGroup), 'aria-label': `Grupo ${fam.name}: personas y ajustes` }, people().slice(0, 4).map(face), S.members.length > 1 ? '' : h('span', { class: 'link' }, 'Invitar'), icon('more')))),
    offlineNotice() || installNotice(),
    h('main', { class: 'list col' }, body, block('Comprado hace poco', done)),
    h('div', { class: 'dock' }, h('div', { class: 'col' },
      h('nav', { class: 'tabs glass', 'aria-label': 'Ver la lista' }, tab('person', 'Personas'), tab('store', 'Súper')), h('button', { id: 'plus', onclick: online(openAdd) }, icon('plus'), h('span', {}, 'Añadir')))))
  if (focus && !document.querySelector('dialog[open]')) $(focus)?.focus({ preventScroll: true })
}
function storeView(open) {
  const at = i => pricesOf(S.product.get(i.productId)).map(x => x.store)
  const names = [...new Set([...STORES, ...S.prices.values()].flat().map(x => x.store ?? x))]
  const count = n => open.filter(i => at(i).includes(n)).length
  if (!names.includes(store)) store = names[0]
  const here = open.filter(i => at(i).includes(store))
  return [
    h('div', { class: 'chips', role: 'group', 'aria-label': '¿Dónde estás?' }, names.map((n, k) => h('button', { id: 'store' + k, 'aria-pressed': String(n === store), onclick: () => { store = n; memo.set('store', n); render() } }, n, count(n) ? h('span', {}, String(count(n))) : ''))),
    here.length ? people().map(m => block(m.id === user.id ? 'Lo tuyo' : `De ${m.name}`, here.filter(i => i.userId === m.id), store)) : h('p', { class: 'muted' }, `No hay nada apuntado para ${store}.`),
    block('Sin súper asignado', open.filter(i => !at(i).length)),
  ]
}

/* ---------- Add ---------- */
let query = '', shown = new Set() // products already in the history when these results were drawn, so that cards stay in place
const NOTES = {
  'El Jamón': 'Precios de su web para Sevilla.', Aldi: 'Precios de su web para la península.', Lidl: 'Lidl solo publica el precio de algunos productos.',
  Carrefour: 'Sin precio: Carrefour no deja consultarlo. Productos de Open Food Facts, una base abierta que rellenan sus usuarios.',
  MAS: 'Sin precio: MAS no deja consultarlo. Son sobre todo productos de la marca Eliges, y puede que alguno no esté en tu tienda.',
  'Cash Fresh': ['Sin precio: Cash Fresh no tiene tienda en internet. Son sobre todo productos de la marca Eliges, y puede que alguno no esté en tu tienda. Las ofertas del mes están en ', h('a', { href: 'https://www.cashfresh.es/folleto-general-del-mes/', target: '_blank', rel: 'noopener' }, 'su folleto'), '.'],
}
const PEEK = 5 // how much of the history shows before the catalogue
let aisle = null, part = 0, whole = false // which section of the shop is open, which category in it, and whether the whole history shows
const go = (section, category = 0) => { aisle = section; part = category; shown = new Set(S.products.map(p => p.id)); drawResults(); $('add').scrollTop = 0 }
const search = q => { query = q; aisle = null; shown = new Set(S.products.map(p => p.id)); drawResults() }
function openAdd() {
  const input = h('input', { type: 'search', placeholder: '¿Qué falta?', 'aria-label': 'Buscar o escribir un producto', maxLength: 80, autocomplete: 'off', enterKeyHint: 'search', oninput: () => search(input.value) })
  openDialog('add', h('div', { class: 'search' }, h('div', { class: 'box' }, icon('find'), input), h('button', { onclick: () => $('add').close() }, 'Listo')), h('div', { class: 'pad', id: 'results' }))
  whole = false; search(''); input.blur() // no keyboard at first: it would cover the products
}
const matches = (key, words) => words.every(w => key.includes(w))
function card(p, body, cents) {
  const x = pricesIn(p), sub = [p.detail && amount(p.detail), cents !== undefined ? euro(cents) : x && euro(x.cents)].filter(Boolean)
  return h('div', { class: 'cell' + (p.id && mine(p.id) ? ' in' : '') }, h('button', { class: 'card', 'aria-label': `Añadir ${p.name}`, onclick: act(() => add(body, p.name)) }, picture(p),
    h('span', {}, h('span', { class: 'name' }, tidy(p.name)), h('span', { class: 'under' }, h('span', {}, sub.map(t => h('i', {}, t)))))), stepper(p, 's', body))
}
const pricesIn = p => p.id ? pricesOf(p).filter(x => x.cents !== null).sort((a, b) => a.cents - b.cents)[0] : undefined
/** What stands for a section: a photo of its first product, or a drawing of the first one that has a clear one. */
function sample(s) {
  const all = s.parts.flatMap(p => p.rows), r = all[0][4] ? all[0] : all.find(r => drawable(r[1])) ?? all[0]
  return { name: r[1], catalogId: r[0], catalogPhoto: r[0][1] === ':' ? '' : r[4], sample: true }
}
function drawResults() {
  const focus = document.activeElement?.id
  const words = norm(query).split(/\s+/).filter(Boolean), out = []
  const known = S.products.filter(p => (shown.has(p.id) || !p.catalogId) && matches(norm(p.name + ' ' + p.detail), words)).slice(0, 60)
  const linked = new Map(S.products.filter(p => p.catalogId).map(p => [p.catalogId, p]))
  const cardOf = r => card(linked.get(r[0]) ?? { name: r[1], detail: r[3], catalogId: r[0], catalogPhoto: r[0][1] === ':' ? '' : r[4] }, { name: r[1], detail: r[3], catalogId: r[0], catalogPhoto: r[0][1] === ':' ? '' : r[4] }, r[2] ?? undefined)
  if (aisle) return drawAisle(cardOf, focus)
  const name = query.trim().replace(/\s+/g, ' ')
  if (words.length && !S.products.some(p => norm(p.name) === norm(name)))
    out.push(h('button', { class: 'btn wide', onclick: act(() => add({ name }, name, true)) }, `Añadir «${name}»`))
  const peek = words.length || whole || known.length <= PEEK + 1 ? known : known.slice(0, PEEK)
  if (known.length) out.push(h('h3', {}, words.length ? 'De vuestro historial' : 'Lo que más compráis'), h('div', { class: 'rows' }, peek.map(p => card(p, { productId: p.id })),
    peek.length < known.length && h('button', { class: 'more', onclick: () => { whole = true; drawResults() } }, 'Ver todo vuestro historial')))
  out.push(h('div', { class: 'chips', role: 'group', 'aria-label': 'Súper' }, SHOPS.map(([, n], k) => h('button', { id: 'shop' + k, 'aria-pressed': String(n === shop), onclick: () => { shop = n; memo.set('shop', n); drawResults() } }, n))))
  const here = catalogs.get(shop)
  if (!words.length) out.push(here ? h('div', { class: 'rows' }, here.sections.map((s, k) =>
    h('button', { class: 'aisle', id: 'aisle' + k, onclick: () => go(s) }, picture(sample(s)), h('span', { class: 'name' }, tidy(s.name)), icon('next')))) : h('p', { class: 'muted' }, 'Cargando productos…'),
    NOTES[shop] ? h('p', { class: 'muted' }, ...[NOTES[shop]].flat(), ' Fotos de ', h('a', { href: 'https://es.openfoodfacts.org', target: '_blank', rel: 'noopener' }, 'Open Food Facts'), ' (', h('a', { href: 'https://creativecommons.org/licenses/by-sa/3.0/deed.es', target: '_blank', rel: 'noopener' }, 'CC BY-SA'), ').') : '')
  else if (query.trim().length > 1) for (const n of [shop, ...SHOPS.map(s => s[1]).filter(n => n !== shop)]) {
    const found = (catalogs.get(n)?.rows ?? []).filter(c => !shown.has(linked.get(c.r[0])?.id) && matches(c.key, words))
      .sort((a, b) => b.key.startsWith(words[0]) - a.key.startsWith(words[0]) || a.key.length - b.key.length)
    if (found.length) out.push(h('h3', {}, 'En ' + n), h('div', { class: 'rows' }, found.slice(0, n === shop ? 30 : 5).map(c => cardOf(c.r)),
      n !== shop && found.length > 5 && h('button', { class: 'more', onclick: () => { shop = n; memo.set('shop', n); drawResults(); $('add').scrollTop = 0 } }, `Ver más en ${n}`)))
    else if (n === shop && catalogs.has(n)) out.push(h('p', { class: 'muted' }, `Nada parecido en ${n}.`))
  }
  if (!out.length) out.push(h('p', { class: 'muted' }, 'Escribe lo que falta.'))
  $('results').replaceChildren(...out)
  if (focus && document.activeElement === document.body) $(focus)?.focus({ preventScroll: true })
}
/** One section of the shop: its categories as tabs, and everything in the chosen one. */
function drawAisle(cardOf, focus) {
  const left = $('results').querySelector('.chips')?.scrollLeft ?? 0, now = aisle.parts[part]
  $('results').replaceChildren(
    h('button', { class: 'back link', id: 'back', onclick: () => { const k = catalogs.get(shop).sections.indexOf(aisle); go(null); $('aisle' + k)?.scrollIntoView({ block: 'center' }) } }, icon('prev'), 'Todos los productos'),
    h('h2', { class: 'where' }, aisle.name), h('p', { class: 'muted' }, shop),
    aisle.parts.length > 1 ? h('div', { class: 'chips', role: 'group', 'aria-label': 'Categorías' }, aisle.parts.map((x, k) => h('button', { id: 'part' + k, 'aria-pressed': String(k === part), onclick: () => go(aisle, k) }, x.name))) : '',
    h('div', { class: 'rows' }, now.rows.map(cardOf)))
  const chips = $('results').querySelector('.chips'); if (chips) { chips.scrollLeft = left; $('part' + part).scrollIntoView({ block: 'nearest', inline: 'nearest' }) }
  if (focus && document.activeElement === document.body) $(focus)?.focus({ preventScroll: true })
}
async function add(body, name, fresh) {
  const had = new Set(S.products.map(p => p.id)), { productId, id } = await change('POST', 'items', body)
  if (!had.has(productId)) created.add(productId)
  if (fresh) toast(`${name}: añadido`, 'Poner foto y precio', () => openProduct(productId, id))
}

/* ---------- Product ---------- */
async function shrink(file) {
  // Redrawing the photo also drops its hidden data, such as where it was taken.
  let img
  try { img = await createImageBitmap(file) } catch { throw new Error('No se ha podido leer esa foto. Prueba con otra.') }
  const k = Math.min(1, 480 / Math.max(img.width, img.height)), c = h('canvas', { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) })
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height)
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('No se ha podido guardar la foto.')), 'image/jpeg', 0.8))
}
const parsePrice = s => {
  s = s.trim().replace('€', '').trim()
  if (!s) return null
  if (!/^\d{1,4}([.,]\d{1,2})?$/.test(s)) throw new Error(`«${s}» no es un precio. Escríbelo así: 1,25`)
  return Math.round(parseFloat(s.replace(',', '.')) * 100)
}
function openProduct(id, itemId) {
  const p = S.product.get(id), item = S.items.find(i => i.id === itemId && !i.doneAt)
  if (!p) return toast('Ese producto ya no está.')
  let qty = item?.qty
  const name = h('input', { value: p.name, maxLength: 80 }), note = h('input', { value: p.note, maxLength: 200, placeholder: 'Marca, tamaño, cuál no comprar…' })
  const rows = new Map(), list = h('div', {})
  const addStore = x => {
    if (rows.has(x.store)) return
    const price = h('input', { value: x.cents === null ? '' : (x.cents / 100).toFixed(2).replace('.', ','), inputMode: 'decimal', disabled: x.live, 'aria-label': `Precio en ${x.store}`, placeholder: '€' })
    const place = h('input', { value: x.place, maxLength: 60, 'aria-label': `Dónde está en ${x.store}`, placeholder: 'Dónde está (pasillo…)' })
    const el = h('div', { class: 'store' }, h('b', {}, x.store, ' ', x.cents !== null && x.at ? h('span', { class: 'muted' }, (x.live ? 'precio de su web, ' : 'precio del ') + day(x.at)) : ''), place, price,
      h('button', { class: 'x', 'aria-label': `Quitar ${x.store}`, onclick: () => { el.remove(); rows.get(x.store).gone = true; el.dataset.gone = 1; pick() } }, icon('x')))
    rows.set(x.store, { x, price, place, el }); list.append(el)
  }
  const other = h('div', { class: 'chips' })
  const pick = () => {
    const names = [...new Set([...STORES, ...S.prices.values()].flat().map(x => x.store ?? x))].filter(n => !rows.has(n) || rows.get(n).gone)
    other.replaceChildren(...names.map(n => h('button', { onclick: () => { rows.delete(n); addStore({ store: n, cents: null, place: '', at: 0 }); pick(); rows.get(n).price.focus() } }, '+ ' + n)),
      h('button', { onclick: () => askStore(n => { if (rows.get(n)?.gone) rows.delete(n); addStore({ store: n, cents: null, place: '', at: 0 }); pick() }) }, '+ Otro'))
  }
  pricesOf(p).forEach(addStore); pick()
  const pic = h('div', { class: 'big' })
  const drawPic = q => pic.replaceChildren(picture(q), h('div', {}, q.detail && h('span', { class: 'muted' }, q.detail),
    h('button', { class: 'link', onclick: () => file.click() }, q.photoId ? 'Cambiar la foto' : 'Poner una foto mía'),
    q.photoId ? h('button', { class: 'link', onclick: act(async () => { await change('PATCH', `products/${id}`, { photoId: null }); drawPic(S.product.get(id)) }) }, 'Quitar mi foto') : ''))
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => run(null, async () => {
    if (!file.files[0]) return
    const { id: photoId } = await api('POST', url('photos'), await shrink(file.files[0]))
    await change('PATCH', `products/${id}`, { photoId }); drawPic(S.product.get(id)); file.value = ''
  }) })
  drawPic(p)
  const out = h('output', {}, String(qty)), step = d => () => { qty = Math.min(99, Math.max(1, qty + d)); out.value = String(qty) }
  const save = async () => {
    const jobs = []
    for (const [s, r] of rows) {
      const had = r.x.at > 0 || r.x.live
      if (r.gone) { if (had) jobs.push(['PUT', `products/${id}/prices`, { store: s, remove: true }]); continue }
      const cents = r.x.live ? null : parsePrice(r.price.value), place = r.place.value.trim()
      if (!had || place !== r.x.place || (!r.x.live && cents !== r.x.cents)) jobs.push(['PUT', `products/${id}/prices`, { store: s, cents, place }])
    }
    const edit = {}
    if (name.value.trim() !== p.name) edit.name = name.value
    if (note.value.trim() !== p.note) edit.note = note.value
    if (Object.keys(edit).length) jobs.unshift(['PATCH', `products/${id}`, edit])
    if (item && qty !== item.qty) jobs.push(['PATCH', `items/${item.id}`, { qty }])
    for (const [m, u, b] of jobs) await api(m, url(u), b)
    $('sheet').close(); await refresh()
  }
  openDialog('sheet', h('div', { class: 'pad' },
    h('div', { class: 'head' }, h('h2', { class: 'name' }, tidy(p.name)), closeButton('sheet')), pic, file,
    item ? h('div', { class: 'amount' }, h('span', {}, 'Cantidad'), h('div', { class: 'step' }, h('button', { 'aria-label': 'Uno menos', onclick: step(-1) }, icon('minus')), out, h('button', { 'aria-label': 'Uno más', onclick: step(1) }, icon('plus')))) : '',
    item ? h('button', { class: 'btn plain wide', onclick: act(async () => { await change('DELETE', `items/${item.id}`); $('sheet').close() }) }, icon('bin'), 'Quitar de la lista') : '',
    h('h3', {}, 'Dónde se encuentra'), list, other,
    h('h3', {}, 'Detalles'), h('label', {}, 'Nombre', name), h('br'), h('label', {}, 'Nota', note),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: act(save) }, 'Guardar')),
    h('div', { class: 'menu' },
      h('button', { class: 'link bad', onclick: () => confirmDo(`«${p.name}» desaparecerá de la lista y del historial de todo el grupo, con sus precios y su foto.`, 'Borrar', async () => { await change('DELETE', `products/${id}`); $('sheet').close() }) }, 'Borrar del historial'))))
}
function askStore(fn) { askText('¿Qué súper o tienda es?', '', 30, 'Añadir', async n => fn(n)) }
function askText(label, value, max, button, fn) {
  const input = h('input', { value, maxLength: max }), go = h('button', { class: 'btn', onclick: act(async () => {
    const v = input.value.trim().replace(/\s+/g, ' ')
    if (!v) return input.focus()
    await fn(v); $('ask').close()
  }) }, button)
  input.addEventListener('keydown', e => { if (e.key === 'Enter') go.click() })
  openDialog('ask', h('label', {}, label, input), h('div', { class: 'actions' }, h('button', { class: 'btn plain', onclick: () => $('ask').close() }, 'Cancelar'), go))
  input.focus()
}

/* ---------- Groups ---------- */
const newGroup = () => askText('¿Cómo se llama el grupo?', '', 40, 'Crear', async name => { const { id } = await api('POST', 'families', { name }); $('sheet').close(); await boot(id) })
function showFirst() {
  $('app').replaceChildren(h('main', { class: 'login' }, h('div', {}, demo(), h('h1', {}, `Hola, ${user.name}`),
    h('p', {}, 'Crea un grupo para tu casa e invita a los demás. Si ya te han invitado, abre el enlace que te mandaron.'),
    h('button', { class: 'btn wide', onclick: newGroup }, 'Crear mi grupo'),
    h('p', { class: 'muted' }, h('button', { class: 'link', onclick: act(() => leave('auth/logout')) }, 'Salir de la cuenta')))))
}
async function leave(path, body = {}, method = 'POST') {
  await api(method, path, method === 'POST' ? body : undefined)
  forget(); keepApp()
  setText(textSize); setOrder(order) // signing out clears what the browser kept
  stop(); user = null; S = null; fam = null; globalThis.google?.accounts.id.disableAutoSelect(); await showLogin()
}
/** A setting with a few choices side by side; it applies at once. */
function picker(title, choices, now, set) {
  const box = h('div', { class: 'size' + (choices.length === 4 ? ' four' : ''), role: 'group', 'aria-label': title })
  const draw = () => box.replaceChildren(...choices.map(([v, label]) =>
    h('button', { 'aria-pressed': String(now() === v), onclick: () => { set(v); draw(); box.querySelector('[aria-pressed=true]').focus() } }, label)))
  draw()
  return [h('h3', {}, title), box]
}
const EMOJIS = ['😀', '😎', '🤓', '🥳', '🤠', '👻', '👑', '🐶', '🐱', '🐰', '🦊', '🐻', '🐼', '🦁', '🐸', '🐷', '🐵', '🦄', '🐝', '🐢', '🐙', '🦉', '🦋', '🌻', '🌵', '🍓', '🥑', '🍕', '🍩', '⚽', '🎸', '🚀', '🌈', '⭐', '🔥']
const FACE_SIZE = 256
/** Lets you move and enlarge a photo inside the circle. Redrawing it also drops its hidden data, such as where it was taken. */
async function cropPhoto(file, fn) {
  let img
  try { img = await createImageBitmap(file) } catch { throw new Error('No se ha podido leer esa foto. Prueba con otra.') }
  const { width: w, height: ht } = img, c = h('canvas', { class: 'crop', width: FACE_SIZE, height: FACE_SIZE, tabIndex: 0, role: 'img', 'aria-label': 'Tu foto. Muévela con el dedo o con las flechas.' }), g = c.getContext('2d')
  const zoom = h('input', { type: 'range', min: 1, max: 4, step: 0.01, value: 1, oninput: () => draw() })
  let x = w / 2, y = ht > w ? w / 2 + (ht - w) * 0.3 : ht / 2 // in a tall photo the face is usually above the middle
  const side = () => Math.min(w, ht) / zoom.value, keep = (v, max) => Math.min(max - side() / 2, Math.max(side() / 2, v))
  const draw = () => {
    x = keep(x, w); y = keep(y, ht)
    g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, FACE_SIZE, FACE_SIZE)
    g.drawImage(img, x - side() / 2, y - side() / 2, side(), side(), 0, 0, FACE_SIZE, FACE_SIZE)
  }
  const move = (dx, dy) => { const k = side() / c.clientWidth; x -= dx * k; y -= dy * k; draw() }
  let last = null
  c.addEventListener('pointerdown', e => { if (last) return; last = e; c.setPointerCapture(e.pointerId) })
  c.addEventListener('pointermove', e => { if (last?.pointerId !== e.pointerId) return; move(e.clientX - last.clientX, e.clientY - last.clientY); last = e })
  for (const end of ['pointerup', 'pointercancel']) c.addEventListener(end, e => { if (last?.pointerId === e.pointerId) last = null })
  c.addEventListener('keydown', e => { const d = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key]; if (d) { e.preventDefault(); move(...d) } })
  openDialog('ask', h('p', {}, 'Mueve la foto para encuadrarla'), c, h('label', {}, 'Ampliar', zoom), h('div', { class: 'actions' },
    h('button', { class: 'btn plain', onclick: () => $('ask').close() }, 'Cancelar'),
    h('button', { class: 'btn', onclick: act(async () => {
      const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.85))
      if (!blob) throw new Error('No se ha podido guardar la foto.')
      fn(blob); $('ask').close()
    }) }, 'Usar foto')))
  draw()
}
/** The window to choose a name and a face. `save` gets the name and, only if it changed, the new face: { emoji } or { photo }. */
function editLook({ title, note, now, photo, save, extra }) {
  const name = h('input', { value: now.name, maxLength: 30, autocomplete: 'off', oninput: () => { if (!look.emoji && !look.photoId && !look.src) draw() } })
  let look = { emoji: now.emoji, photoId: now.photoId }, picked = null
  const top = h('div', { class: 'look' }), grid = h('div', { class: 'faces', role: 'group', 'aria-label': 'Dibujo o inicial' })
  const choose = (next, what) => { if (look.src) URL.revokeObjectURL(look.src); look = next; picked = what; draw() }
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => run(null, async () => {
    const f = file.files[0]; file.value = ''
    if (f) await cropPhoto(f, blob => choose({ src: URL.createObjectURL(blob) }, { photo: blob }))
  }) })
  const draw = () => {
    const focus = document.activeElement?.id, bare = !look.photoId && !look.src, initial = [...name.value.trim() || now.name][0].toUpperCase()
    top.replaceChildren(face({ ...look, name: initial }, 'lg'), photo ? h('button', { class: 'btn plain', id: 'pick-photo', onclick: () => file.click() }, bare ? 'Poner una foto' : 'Cambiar la foto') : '')
    grid.replaceChildren(...['', ...EMOJIS].map((e, k) => h('button', { id: 'face' + k, 'aria-pressed': String(bare && look.emoji === e), 'aria-label': e ? undefined : `La inicial, ${initial}`, onclick: () => choose({ emoji: e }, { emoji: e }) }, e || initial)))
    if (focus) $(focus)?.focus({ preventScroll: true })
  }
  draw()
  openDialog('sheet', h('div', { class: 'pad' }, h('div', { class: 'head' }, h('h2', {}, title), closeButton('sheet')), note.map(t => h('p', { class: 'muted' }, t)), top, file,
    h('label', {}, 'Nombre o apodo', name), h('h3', {}, photo ? 'O elige un dibujo' : 'Dibujo o inicial'), grid,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: act(async () => {
      const v = name.value.trim().replace(/\s+/g, ' ')
      if (!v) { name.focus(); throw new Error('Escribe un nombre o un apodo.') }
      await save(v, picked); $('sheet').close(); await refresh()
    }) }, 'Guardar')), extra ?? ''))
}
function editMe() {
  const me = S.members.find(m => m.id === user.id), changed = me.setName !== null || me.setFace !== null
  editLook({ title: 'Tu perfil', now: me.own, photo: true,
    note: [`Así te ven en «${fam.name}». En cada grupo puedes ponerte otro apodo y otra\u00a0foto.`,
      changed && (fam.role === 'admin' ? 'Quien administraba el grupo cambió cómo te ven aquí.' : `Quien administra el grupo ha cambiado cómo te ven aquí${me.setName !== null ? `: «${me.name}»` : ''}. Lo que pongas ahora no se verá hasta que lo\u00a0quite.`)].filter(Boolean),
    save: async (name, picked) => {
      const edit = { ...(name !== me.own.name ? { name } : {}), ...(picked?.emoji !== undefined ? { emoji: picked.emoji } : {}) }
      if (Object.keys(edit).length) await api('PATCH', url('profile'), edit)
      if (picked?.photo) await api('PUT', url('profile/photo'), picked.photo)
      if (changed && fam.role === 'admin') await api('PUT', url('members/' + me.id), { name: null, face: null })
    } })
}
/** The admin changes how someone looks in this group. What is not touched stays as that person chose it. */
function editMember(m) {
  const put = (name, face) => api('PUT', url('members/' + m.id), { name, face })
  editLook({ title: m.name, now: m, photo: false,
    note: [`Lo que cambies se verá solo en «${fam.name}», y ${m.name} no podrá\u00a0deshacerlo.`],
    save: (name, picked) => name !== m.name || picked ? put(name !== m.name ? name : m.setName, picked ? picked.emoji : m.setFace) : null,
    extra: h('div', { class: 'menu' },
      m.setName !== null || m.setFace !== null ? h('button', { class: 'link', onclick: act(async () => { await put(null, null); $('sheet').close(); await refresh() }) }, 'Volver a lo que eligió') : '',
      h('button', { class: 'link bad', onclick: () => confirmDo(`${m.name} dejará de ver la lista y se quitará lo que tenía apuntado.`, 'Quitar', async () => { await change('DELETE', `members/${m.id}`); $('sheet').close() }) }, 'Quitar del grupo')) })
}
async function openGroup() {
  const admin = fam.role === 'admin', links = h('div', { class: 'rows links' })
  const drawLinks = async () => {
    const { invites } = await api('GET', url('invites'))
    links.replaceChildren(...invites.map(i => h('div', { class: 'row' }, h('span', { class: 'muted' }, `Enlace hasta el ${day(i.expiresAt)}, usado ${i.uses} ${i.uses === 1 ? 'vez' : 'veces'}`),
      h('button', { class: 'link', onclick: act(async () => { await api('DELETE', url('invites/' + i.id)); await drawLinks() }) }, 'Anular'))))
  }
  const share = async () => {
    const { token } = await api('POST', url('invites')), link = `${location.origin}/#invitar=${token}`, text = `Únete a nuestra lista de la compra «${fam.name}»:`
    drawLinks()
    if (navigator.share) try { return await navigator.share({ text, url: link }) } catch (e) { if (e.name === 'AbortError') return }
    try { await navigator.clipboard.writeText(link); toast('Enlace copiado. Mándaselo solo a quien quieras en el grupo.') } catch { askText('Copia este enlace y mándalo', link, 200, 'Listo', async () => {}) }
  }
  const me = S.members.find(m => m.id === user.id)
  openDialog('sheet', h('div', { class: 'pad' },
    h('div', { class: 'head' }, h('h2', {}, fam.name), closeButton('sheet')),
    h('div', { class: 'rows mine' }, h('button', { class: 'row', id: 'me', onclick: editMe }, face(me, 'md'), h('span', {}, me.name, h('span', { class: 'muted' }, 'Tu apodo y tu foto')), icon('next'))),
    admin ? [h('button', { class: 'btn wide', onclick: act(share) }, 'Invitar a alguien'), h('p', { class: 'muted' }, 'Quien tenga el enlace podrá entrar durante 7 días.'), links] : h('p', { class: 'muted' }, 'Para invitar a más gente, pídeselo a quien administra el grupo.'),
    h('h3', {}, 'Personas'),
    h('div', { class: 'rows' }, S.members.map(m => h('div', { class: 'row' }, face(m), h('span', {}, m.name, m.id === user.id ? '\u00a0(tú)' : '', m.role === 'admin' ? h('span', { class: 'muted' }, 'Administra') : ''),
      admin && m.id !== user.id ? h('button', { class: 'link', 'aria-label': `Editar a ${m.name}`, onclick: () => editMember(m) }, 'Editar') : ''))),
    h('h3', {}, 'Tus grupos'),
    h('div', { class: 'rows' }, families.map(f => h('div', { class: 'row' }, h('span', {}, f.name), f.id === fam.id ? h('span', { class: 'muted' }, 'Abierto') : h('button', { class: 'link', onclick: act(async () => { await openFamily(f.id); $('sheet').close() }) }, 'Abrir'))),
      h('div', { class: 'row' }, h('button', { class: 'link', onclick: newGroup }, 'Crear otro grupo'))),
    picker('Orden de la lista', [['', 'Como en la tienda'], ['new', 'Lo último, arriba'], ['old', 'Lo último, abajo'], ['name', 'Alfabético']], () => order, v => { setOrder(v); render() }),
    picker('Tamaño de la letra', [['', 'Normal'], ['l', 'Grande'], ['xl', 'Muy grande']], () => textSize, v => { setText(v); refit() }),
    h('div', { class: 'menu' },
      installed() ? '' : h('button', { class: 'link', onclick: act(install) }, 'Instalar la app en el móvil'),
      admin ? h('button', { class: 'link', onclick: () => askText('Nombre del grupo', fam.name, 40, 'Guardar', async name => { await api('PATCH', `f/${fam.id}`, { name }); $('sheet').close(); await refresh() }) }, 'Cambiar el nombre del grupo') : '',
      h('button', { class: 'link', onclick: act(() => leave('auth/logout')) }, 'Salir de la cuenta'),
      h('button', { class: 'link', onclick: () => confirmDo('Se cerrará tu sesión en todos los móviles y ordenadores.', 'Cerrar todas', () => leave('auth/logout', { all: true })) }, 'Cerrar sesión en todos los dispositivos'),
      h('a', { class: 'link', href: '/privacidad' }, 'Privacidad'),
      h('button', { class: 'link bad', onclick: () => confirmDo(S.members.length > 1 ? `Dejarás de ver «${fam.name}» y se quitará lo que tienes apuntado.` : `Eres la única persona. «${fam.name}» y su historial se borrarán para siempre.`, 'Salir del grupo', async () => { await api('DELETE', url('members/' + user.id)); $('sheet').close(); await boot() }) }, 'Salir de este grupo'),
      admin && S.members.length > 1 ? h('button', { class: 'link bad', onclick: () => confirmDo(`«${fam.name}», su lista y su historial se borrarán para todas las personas.`, 'Borrar grupo', async () => { await api('DELETE', `f/${fam.id}`); $('sheet').close(); await boot() }) }, 'Borrar el grupo') : '',
      h('button', { class: 'link bad', onclick: () => confirmDo('Se borrarán tu cuenta y lo que tienes apuntado. No se puede deshacer.', 'Borrar cuenta', () => leave('me', undefined, 'DELETE')) }, 'Borrar mi cuenta'))))
  if (admin) run(null, drawLinks)
}

keepApp()
takeInvite()
addEventListener('hashchange', () => { takeInvite(); if (user) askInvite() })
boot().catch(e => e.status === 401 ? showLogin() : ($('app').replaceChildren(h('p', { class: 'wait' }, e.message, h('br'), h('button', { class: 'link', onclick: () => location.reload() }, 'Reintentar')))))
