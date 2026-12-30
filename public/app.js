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
const STORES = ['Mercadona', 'Carrefour', 'Lidl', 'Aldi', 'El Jamón', 'MAS']
const PHOTO_HOST = 'https://prod-mercadona.imgix.net/images/'
const OLD = 60 * 86400000
const norm = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
const euro = c => (c / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })
const day = t => new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })
const memo = { get: k => { try { return localStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, v) } catch { /* private mode */ } } }

let user = null, families = [], fam = null, S = null, view = 'person', store = memo.get('store') ?? 'Mercadona'
let catalog = { at: 0, rows: [], byId: new Map() }, polling = null, toastTimer = 0

async function api(method, path, body) {
  const raw = body instanceof Blob
  let r
  try {
    r = await fetch('/api/' + path, { method, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), headers: body === undefined ? {} : { 'content-type': raw ? body.type : 'application/json' } })
  } catch { throw new Error('No hay conexión. Prueba otra vez.') }
  if (r.status === 401 && user) { stop(); user = null; showLogin('Tu sesión ha terminado. Vuelve a entrar.') }
  if (r.status === 204) return null
  const d = await r.json().catch(() => ({}))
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

/* ---------- Sign-in ---------- */
let gsi
const loadGoogle = () => gsi ??= new Promise((ok, no) => document.head.append(h('script', { src: gsiUrl(), async: true, onload: ok, onerror: () => { gsi = undefined; no(new Error('No se ha podido cargar el acceso de Google. ¿Tienes un bloqueador?')) } })))
const policy = globalThis.trustedTypes?.createPolicy('app', { createScriptURL: u => { if (u !== 'https://accounts.google.com/gsi/client') throw new TypeError(u); return u } })
const gsiUrl = () => policy ? policy.createScriptURL('https://accounts.google.com/gsi/client') : 'https://accounts.google.com/gsi/client'

async function showLogin(message) {
  document.querySelectorAll('dialog[open]').forEach(d => d.close())
  const box = h('div', { id: 'google' })
  $('app').replaceChildren(h('main', { class: 'login' }, h('div', {},
    h('img', { src: '/icon.svg', alt: '' }),
    h('h1', {}, 'La compra de casa, sin reescribirla'),
    h('p', {}, message ?? (invite() ? 'Te han invitado a una lista. Entra con Google para verla.' : 'Apunta una vez y vuelve a añadirlo con un toque. Con foto, precio y el súper donde está.')),
    box, h('p', { class: 'muted' }, 'Solo guardamos tu nombre y lo que apuntas. ', h('a', { href: '/privacidad' }, 'Privacidad')))))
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
    google.accounts.id.renderButton(box, { type: 'standard', theme: 'filled_blue', size: 'large', text: 'continue_with', shape: 'pill', locale: 'es' })
  } catch (e) { box.replaceChildren(h('span', {}, e.message + ' '), h('button', { class: 'link', onclick: () => showLogin() }, 'Reintentar')) }
}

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
  const me = await api('GET', 'me')
  user = me.user; families = me.families
  fam = families.find(f => f.id === (open ?? memo.get('fam'))) ?? families[0] ?? null
  if (!fam) { stop(); S = null; showFirst() } else await openFamily(fam.id)
  loadCatalog()
  await askInvite()
}
async function openFamily(id) {
  stop(); fam = families.find(f => f.id === id); memo.set('fam', id); S = null
  await refresh(); start()
}
async function refresh() {
  if (!fam) return
  const id = fam.id, d = await api('GET', `f/${id}/state` + (S ? `?rev=${S.rev}` : ''))
  if (d.same || fam?.id !== id) return
  S = { ...d, product: new Map(d.products.map(p => [p.id, p])), prices: Map.groupBy ? Map.groupBy(d.prices, p => p.productId) : group(d.prices) }
  fam.name = d.name; fam.role = d.role
  render(); if ($('add').open) drawResults()
}
const group = list => { const m = new Map(); for (const p of list) m.set(p.productId, [...(m.get(p.productId) ?? []), p]); return m }
const start = () => { stop(); polling = setInterval(() => { if (!document.hidden) poll() }, 8000) }
const stop = () => clearInterval(polling)
async function poll() {
  try { await refresh() } catch (e) { if (e.status === 404) { toast('Ya no estás en ese grupo.'); await boot() } }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && user && fam) poll() })
async function loadCatalog() {
  try {
    const c = await api('GET', 'catalog'), byId = new Map()
    for (const r of c.rows) byId.set(r[0], r)
    catalog = { at: c.at, byId, rows: [...byId.values()].map(r => ({ r, key: norm(r[1] + ' ' + r[3]) })) }
    if (S) render(); if ($('add').open) drawResults()
  } catch { /* the list works without the catalogue */ }
}
const url = p => `f/${fam.id}/${p}`
async function change(method, path, body) { const r = await api(method, url(path), body); await refresh(); return r }

/** Prices of a product; Mercadona's comes from the live catalogue when the product is linked to it. */
function pricesOf(p) {
  const live = p.catalogId && catalog.byId.get(p.catalogId)
  return (S.prices.get(p.id) ?? []).map(x => live && x.store === 'Mercadona' ? { ...x, cents: live[2], at: catalog.at, live: true } : x)
}
const mine = productId => S.items.find(i => i.productId === productId && i.userId === user.id && !i.doneAt)

/* ---------- Pieces ---------- */
function picture(p) {
  const letter = () => h('span', { class: 'pic', 'aria-hidden': 'true' }, [...p.name][0].toUpperCase())
  const src = p.photoId ? `/api/${url('photos/' + p.photoId)}` : p.catalogPhoto ? `${PHOTO_HOST}${p.catalogPhoto}?fit=crop&h=300&w=300` : ''
  if (!src) return letter()
  const img = h('img', { class: 'pic', alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', src })
  img.addEventListener('error', () => img.replaceWith(letter()))
  return img
}
function tag(x) {
  const old = x.cents !== null && Date.now() - x.at > OLD
  return h('span', { class: 'tag' + (x.cents === null ? ' none' : old ? ' old' : ''), title: x.cents === null ? '' : `Precio del ${day(x.at)}` }, x.store, x.cents === null ? '' : ' ', x.cents === null ? '' : h('b', {}, euro(x.cents)))
}
function line(i, only) {
  const p = S.product.get(i.productId), all = pricesOf(p), prices = only ? all.filter(x => x.store === only) : all
  const place = only && prices[0]?.place
  return h('div', { class: 'item' + (i.doneAt ? ' done' : '') },
    h('button', { class: 'tick', id: 't' + i.id, 'aria-label': (i.doneAt ? 'Volver a poner ' : 'Comprado: ') + p.name, onclick: act(() => i.doneAt ? change('PATCH', `items/${i.id}`, { done: false }) : bought(i, p)) }),
    picture(p),
    h('button', { class: 'body', id: 'b' + i.id, onclick: () => openProduct(p.id, i.id) },
      h('b', {}, p.name, i.qty > 1 ? ` × ${i.qty}` : ''), p.detail && h('span', { class: 'muted' }, p.detail),
      place && h('span', { class: 'muted' }, 'Está en: ' + place), p.note && h('span', { class: 'muted' }, p.note),
      prices.length ? h('span', { class: 'tags' }, prices.map(tag)) : ''))
}
async function bought(i, p) {
  await change('PATCH', `items/${i.id}`, { done: true })
  toast(`${p.name}: comprado`, 'Deshacer', () => change('PATCH', `items/${i.id}`, { done: false }))
}
const byName = (a, b) => S.product.get(a.productId).name.localeCompare(S.product.get(b.productId).name, 'es')
const people = () => [...S.members].sort((a, b) => (b.id === user.id) - (a.id === user.id))
const block = (title, items, only) => items.length ? h('section', {}, h('h2', {}, title, h('span', {}, String(items.length))), items.sort(byName).map(i => line(i, only))) : ''

/* ---------- Main screen ---------- */
function render() {
  const focus = document.activeElement?.id
  const open = S.items.filter(i => !i.doneAt), done = S.items.filter(i => i.doneAt)
  const tab = (id, label) => h('button', { id: 'tab-' + id, 'aria-pressed': String(view === id), onclick: () => { view = id; render(); scrollTo(0, 0) } }, label)
  let body
  if (!open.length) body = h('div', { class: 'empty' }, h('h2', {}, 'No falta nada'), h('p', {}, S.products.length ? 'Toca «Añadir» y elige entre lo que ya habéis comprado otras veces.' : 'Añade lo primero. La próxima vez estará aquí para ponerlo con un toque.'))
  else if (view === 'person') body = people().map(m => block(m.id === user.id ? `${m.name} (tú)` : m.name, open.filter(i => i.userId === m.id)))
  else body = storeView(open)
  $('app').replaceChildren(
    h('header', { class: 'top' }, h('div', { class: 'col' },
      h('div', { class: 'bar' }, h('h1', {}, 'La compra'), h('button', { id: 'group', onclick: openGroup, 'aria-label': `Grupo ${fam.name}: personas y ajustes` }, fam.name)),
      h('nav', { class: 'tabs' }, tab('person', 'Por persona'), tab('store', 'Por súper')))),
    h('main', { class: 'list col' }, body, block('Comprado hace poco', done)),
    h('div', { class: 'fab' }, h('button', { class: 'btn', id: 'plus', onclick: openAdd }, 'Añadir')))
  if (focus && !document.querySelector('dialog[open]')) $(focus)?.focus({ preventScroll: true })
}
function storeView(open) {
  const at = i => pricesOf(S.product.get(i.productId)).map(x => x.store)
  const names = [...new Set([...STORES, ...S.prices.values()].flat().map(x => x.store ?? x))]
  const count = n => open.filter(i => at(i).includes(n)).length
  if (!names.includes(store)) store = names[0]
  const here = open.filter(i => at(i).includes(store))
  return [
    h('div', { class: 'chips', role: 'group', 'aria-label': '¿Dónde estás?' }, names.map((n, k) => h('button', { id: 'store' + k, 'aria-pressed': String(n === store), onclick: () => { store = n; memo.set('store', n); render() } }, count(n) ? `${n} (${count(n)})` : n))),
    here.length ? people().map(m => block(m.id === user.id ? 'Lo tuyo' : `De ${m.name}`, here.filter(i => i.userId === m.id), store)) : h('p', { class: 'muted' }, h('br'), `No hay nada apuntado para ${store}.`),
    block('Sin súper asignado', open.filter(i => !at(i).length)),
  ]
}

/* ---------- Add ---------- */
let query = ''
function openAdd() {
  query = ''
  const input = h('input', { type: 'search', placeholder: '¿Qué falta?', 'aria-label': 'Buscar o escribir un producto', maxLength: 80, autocomplete: 'off', enterKeyHint: 'search', oninput: () => { query = input.value; drawResults() } })
  openDialog('add', h('div', { class: 'search' }, input, h('button', { onclick: () => $('add').close() }, 'Listo')), h('div', { class: 'pad', id: 'results' }))
  drawResults()
  if (!S.products.length) input.focus(); else input.blur()
}
const matches = (key, words) => words.every(w => key.includes(w))
function card(p, sub, n, onclick) {
  return h('button', { class: 'card', onclick: act(onclick) }, picture(p), h('span', {}, p.name), sub && h('small', {}, sub), n ? h('span', { class: 'n', 'aria-label': `${n} en tu lista` }, String(n)) : '')
}
function drawResults() {
  const words = norm(query).split(/\s+/).filter(Boolean), out = []
  const known = S.products.filter(p => matches(norm(p.name + ' ' + p.detail), words)).slice(0, 60)
  const name = query.trim().replace(/\s+/g, ' ')
  if (words.length && !S.products.some(p => norm(p.name) === norm(name)))
    out.push(h('button', { class: 'btn wide', onclick: act(() => add({ name }, name, true)) }, `Añadir «${name}»`))
  if (known.length) out.push(h('h3', {}, words.length ? 'De vuestro historial' : 'Lo que más compráis'), h('div', { class: 'grid' }, known.map(p => card(p, p.detail, mine(p.id)?.qty, () => add({ productId: p.id }, p.name)))))
  if (words.length && query.trim().length > 1) {
    const have = new Set(S.products.map(p => p.catalogId).filter(Boolean))
    const found = catalog.rows.filter(c => !have.has(c.r[0]) && matches(c.key, words))
      .sort((a, b) => b.key.startsWith(words[0]) - a.key.startsWith(words[0]) || a.key.length - b.key.length).slice(0, 30)
    if (found.length) out.push(h('h3', {}, 'En Mercadona'), h('div', { class: 'grid' }, found.map(({ r }) => card({ name: r[1], catalogPhoto: r[4] }, `${r[3]} · ${euro(r[2])}`, 0,
      () => add({ name: r[1], detail: r[3], catalogId: r[0], catalogPhoto: r[4] }, r[1])))))
  }
  if (!out.length) out.push(h('p', { class: 'muted' }, 'Escribe lo que falta. Buscaremos en tu historial y en Mercadona.'))
  $('results').replaceChildren(...out)
}
async function add(body, name, fresh) {
  const { productId, id } = await change('POST', 'items', body)
  if (fresh) toast(`${name}: añadido`, 'Poner foto y precio', () => openProduct(productId, id))
  else toast(`${name}: ${mine(productId)?.qty > 1 ? 'ya van ' + mine(productId).qty : 'añadido'}`, 'Deshacer', () => {
    const q = S.items.find(i => i.id === id)?.qty ?? 1
    return q > 1 ? change('PATCH', `items/${id}`, { qty: q - 1 }) : change('DELETE', `items/${id}`)
  })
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
      h('button', { class: 'x', 'aria-label': `Quitar ${x.store}`, onclick: () => { el.remove(); rows.get(x.store).gone = true; el.dataset.gone = 1; pick() } }, '×'))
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
    h('div', { class: 'head' }, h('h2', {}, p.name), h('button', { onclick: () => $('sheet').close() }, 'Cerrar')), pic, file,
    item ? h('div', { class: 'row' }, h('span', {}, 'Cantidad'), h('div', { class: 'step' }, h('button', { 'aria-label': 'Uno menos', onclick: step(-1) }, '−'), out, h('button', { 'aria-label': 'Uno más', onclick: step(1) }, '+'))) : '',
    h('h3', {}, 'Dónde se encuentra'), list, other,
    h('h3', {}, 'Detalles'), h('label', {}, 'Nombre', name), h('br'), h('label', {}, 'Nota', note),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: act(save) }, 'Guardar')),
    h('div', { class: 'danger' },
      item ? h('button', { class: 'link', onclick: act(async () => { await change('DELETE', `items/${item.id}`); $('sheet').close() }) }, 'Quitar de la lista') : '',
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
  $('app').replaceChildren(h('main', { class: 'login' }, h('div', {}, h('img', { src: '/icon.svg', alt: '' }), h('h1', {}, `Hola, ${user.name}`),
    h('p', {}, 'Crea un grupo para tu casa e invita a los demás. Si ya te han invitado, abre el enlace que te mandaron.'),
    h('button', { class: 'btn wide', onclick: newGroup }, 'Crear mi grupo'),
    h('p', { class: 'muted' }, h('button', { class: 'link', onclick: act(() => leave('auth/logout')) }, 'Salir de la cuenta')))))
}
async function leave(path, body = {}, method = 'POST') {
  await api(method, path, method === 'POST' ? body : undefined)
  stop(); user = null; S = null; fam = null; globalThis.google?.accounts.id.disableAutoSelect(); await showLogin()
}
async function openGroup() {
  const admin = fam.role === 'admin', links = h('div', {})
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
    h('div', { class: 'head' }, h('h2', {}, fam.name), h('button', { onclick: () => $('sheet').close() }, 'Cerrar')),
    admin ? [h('button', { class: 'btn wide', onclick: act(share) }, 'Invitar a alguien'), h('p', { class: 'muted' }, 'Quien tenga el enlace podrá entrar durante 7 días.'), links] : h('p', { class: 'muted' }, 'Para invitar a más gente, pídeselo a quien administra el grupo.'),
    h('h3', {}, 'Personas'),
    S.members.map(m => h('div', { class: 'row' }, h('span', {}, m.name, m.id === user.id ? ' (tú)' : '', m.role === 'admin' ? h('span', { class: 'muted' }, ' administra') : ''),
      m.id === user.id ? h('button', { class: 'link', onclick: () => askText('¿Cómo quieres que te vean?', me.name, 30, 'Guardar', async name => { await api('PATCH', 'me', { name }); user.name = name; $('sheet').close(); await refresh() }) }, 'Cambiar nombre')
        : admin ? h('button', { class: 'link', onclick: () => confirmDo(`${m.name} dejará de ver la lista y se quitará lo que tenía apuntado.`, 'Quitar', async () => { await change('DELETE', `members/${m.id}`); $('sheet').close() }) }, 'Quitar') : '')),
    h('h3', {}, 'Tus grupos'),
    families.map(f => h('div', { class: 'row' }, h('span', {}, f.name), f.id === fam.id ? h('span', { class: 'muted' }, 'Abierto') : h('button', { class: 'link', onclick: act(async () => { await openFamily(f.id); $('sheet').close() }) }, 'Abrir'))),
    h('button', { class: 'link', onclick: newGroup }, 'Crear otro grupo'),
    h('div', { class: 'danger' },
      admin ? h('button', { class: 'link', onclick: () => askText('Nombre del grupo', fam.name, 40, 'Guardar', async name => { await api('PATCH', `f/${fam.id}`, { name }); $('sheet').close(); await refresh() }) }, 'Cambiar el nombre del grupo') : '',
      h('button', { class: 'link', onclick: act(() => leave('auth/logout')) }, 'Salir de la cuenta'),
      h('button', { class: 'link', onclick: () => confirmDo('Se cerrará tu sesión en todos los móviles y ordenadores.', 'Cerrar todas', () => leave('auth/logout', { all: true })) }, 'Cerrar sesión en todos los dispositivos'),
      h('a', { class: 'link', href: '/privacidad' }, 'Privacidad'),
      h('button', { class: 'link bad', onclick: () => confirmDo(S.members.length > 1 ? `Dejarás de ver «${fam.name}» y se quitará lo que tienes apuntado.` : `Eres la única persona. «${fam.name}» y su historial se borrarán para siempre.`, 'Salir del grupo', async () => { await api('DELETE', url('members/' + user.id)); $('sheet').close(); await boot() }) }, 'Salir de este grupo'),
      admin && S.members.length > 1 ? h('button', { class: 'link bad', onclick: () => confirmDo(`«${fam.name}», su lista y su historial se borrarán para todas las personas.`, 'Borrar grupo', async () => { await api('DELETE', `f/${fam.id}`); $('sheet').close(); await boot() }) }, 'Borrar el grupo') : '',
      h('button', { class: 'link bad', onclick: () => confirmDo('Se borrarán tu cuenta y lo que tienes apuntado. No se puede deshacer.', 'Borrar cuenta', () => leave('me', undefined, 'DELETE')) }, 'Borrar mi cuenta'))))
  if (admin) run(null, drawLinks)
}

takeInvite()
addEventListener('hashchange', () => { takeInvite(); if (user) askInvite() })
boot().catch(e => e.status === 401 ? showLogin() : ($('app').replaceChildren(h('p', { class: 'wait' }, e.message, h('br'), h('button', { class: 'link', onclick: () => location.reload() }, 'Reintentar')))))
