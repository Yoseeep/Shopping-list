import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { person, start, upstream } from './helpers.mjs'
const { mf, db } = await start()
const seeded = await db.prepare("SELECT (SELECT rows FROM catalog WHERE category = 'index') tree, (SELECT COUNT(*) FROM catalog WHERE category <> 'index' AND rows <> '') files").first()
await db.prepare("DELETE FROM catalog WHERE category <> 'index'").run()
after(() => mf.dispose())
const a = await person(mf, 'a', 'Marta'), x = await person(mf, 'x', 'Ajeno')
const f = (await a.call('POST', 'families', { name: 'Casa' })).data.id, g = (await x.call('POST', 'families', { name: 'Otra' })).data.id
const st = async (c = a, id = f) => (await c.call('GET', `f/${id}/state`)).data
const add = (body, c = a, id = f) => c.call('POST', `f/${id}/items`, body)

test('same name in other letters reuses the product and adds up', async () => {
  const r = await add({ name: '  Café   molido ' }); await add({ name: 'CAFE MOLIDO', qty: 2 }); await add({ productId: r.data.productId })
  const s = await st()
  assert.equal(s.products.length, 1); assert.equal(s.products[0].name, 'Café molido'); assert.equal(s.products[0].times, 3)
  assert.equal(s.items.length, 1); assert.equal(s.items[0].qty, 4)
})
test('unchanged revision answers short', async () => {
  const s = await st(); assert.deepEqual((await a.call('GET', `f/${f}/state?rev=${s.rev}`)).data, { rev: s.rev, same: true })
})
test('bought twice at once is fine; undo merges with a re-added line', async () => {
  const r = (await add({ name: 'Pan', qty: 2 })).data
  const two = await Promise.all([1, 2].map(() => a.call('PATCH', `f/${f}/items/${r.id}`, { done: true })))
  assert.deepEqual(two.map(t => t.status), [200, 200])
  await add({ productId: r.productId, qty: 3 })
  assert.equal((await a.call('PATCH', `f/${f}/items/${r.id}`, { done: false })).status, 200)
  const l = (await st()).items.filter(i => i.productId === r.productId)
  assert.equal(l.length, 1); assert.equal(l[0].qty, 5); assert.equal(l[0].doneAt, null)
})
test('plain undo reopens; undo of an open line changes nothing', async () => {
  const r = (await add({ name: 'Sal', qty: 2 })).data
  for (const done of [true, false, false]) await a.call('PATCH', `f/${f}/items/${r.id}`, { done })
  const i = (await st()).items.find(i => i.id === r.id); assert.equal(i.qty, 2); assert.equal(i.doneAt, null)
})
test('ids of another family never work inside mine', async () => {
  const r = (await add({ name: 'Secreto' })).data
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 1]), ph = (await a.call('POST', `f/${f}/photos`, jpg)).data.id
  const mine = (await add({ name: 'Mio' }, x, g)).data, before = JSON.stringify(await st())
  for (const [m, p, body] of [['POST', 'items', { productId: r.productId }], ['PATCH', `items/${r.id}`, { done: true }], ['DELETE', `items/${r.id}`], ['PATCH', `products/${r.productId}`, { name: 'hack' }],
    ['DELETE', `products/${r.productId}`], ['PUT', `products/${r.productId}/prices`, { store: 'Lidl', cents: 1 }], ['GET', `photos/${ph}`], ['PATCH', `products/${mine.productId}`, { photoId: ph }]])
    assert.equal((await x.call(m, `f/${g}/${p}`, body)).status, 404, m + p)
  assert.equal(JSON.stringify(await st()), before)
})
test('price date moves only with the price', async () => {
  const p = (await add({ name: 'Arroz' })).data.productId, put = b => a.call('PUT', `f/${f}/products/${p}/prices`, { store: 'Lidl', ...b })
  await put({ cents: 120 }); await db.prepare('UPDATE prices SET updated_at = 5 WHERE product_id = ?').bind(p).run()
  await put({ cents: 120, place: 'Pasillo 3' }); let q = (await st()).prices.find(z => z.productId === p)
  assert.deepEqual([q.at, q.place], [5, 'Pasillo 3'])
  await put({ cents: 130, place: '' }); q = (await st()).prices.find(z => z.productId === p); assert.ok(q.at > 5)
  await put({ remove: true }); assert.ok(!(await st()).prices.some(z => z.productId === p))
  for (const cents of [-1, 1.5, '3', 1e9, NaN]) assert.equal((await put({ cents })).status, cents !== cents ? 200 : 400)
})
test('hostile and oversized text', async () => {
  assert.equal((await add({ name: '   ' })).status, 400); assert.equal((await add({ name: 'x'.repeat(81) })).status, 400)
  assert.equal((await add({ name: ['x'] })).status, 400); assert.equal((await add({ name: 'x', qty: 0 })).status, 400)
  const s = "<script>alert(1)</script>'; DROP TABLE items;--"
  assert.equal((await add({ name: s })).status, 201); assert.ok((await st()).products.some(p => p.name === s))
  assert.equal((await add({ name: 'abc\u202Edef\u0000' })).status, 201); assert.ok((await st()).products.some(p => p.name === 'abcdef'))
  assert.equal((await add({ name: 'x', note: 'y'.repeat(20000) })).status, 413)
  assert.equal((await add({ name: 'x', catalogId: '1', catalogPhoto: 'https://evil.test/a.png' })).status, 400)
})
test('photos: only real images, size limit, safe headers, replaced one is deleted', async () => {
  const up = b => a.call('POST', `f/${f}/photos`, b), jpg = new Uint8Array([0xff, 0xd8, 0xff, 9])
  assert.equal((await up(new TextEncoder().encode('<svg onload=alert(1)>'))).status, 415)
  assert.equal((await up(new Uint8Array(200_001).fill(255))).status, 413)
  const p1 = (await up(jpg)).data.id, p2 = (await up(jpg)).data.id, pr = (await add({ name: 'Foto' })).data.productId
  await a.call('PATCH', `f/${f}/products/${pr}`, { photoId: p1 }); await a.call('PATCH', `f/${f}/products/${pr}`, { photoId: p1 })
  const r = await a.call('GET', `f/${f}/photos/${p1}`)
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.match(r.headers.get('content-security-policy'), /sandbox/)
  assert.equal((await a.call('PATCH', `f/${f}/products/${pr}`, { photoId: p2 })).status, 200)
  assert.equal((await a.call('GET', `f/${f}/photos/${p1}`)).status, 404)
  assert.equal((await a.call('PATCH', `f/${f}/products/${pr}`, { photoId: null })).status, 200)
})
test('renaming onto an existing name is refused', async () => {
  const p = (await add({ name: 'Uno' })).data.productId; await add({ name: 'Dos' })
  assert.equal((await a.call('PATCH', `f/${f}/products/${p}`, { name: 'DOS' })).status, 409)
  assert.equal((await a.call('PATCH', `f/${f}/products/${p}`, { name: 'UNO' })).status, 200)
})
test('a new database knows the name of every catalogue file', () => {
  assert.equal(JSON.parse(seeded.tree).flatMap(r => r[1]).length, seeded.files); assert.ok(seeded.files > 100)
})
test('catalogue refresh: index, one file per run, broken file keeps the old data', async () => {
  const w = await mf.getWorker(), run = () => w.scheduled({ cron: '* * * * *' })
  const prod = { id: '10', display_name: 'Leche', packaging: 'Brik', thumbnail: 'https://prod-mercadona.imgix.net/images/ba0a4a3958ff462e8b171ef08f6dce66.jpeg?h=300', price_instructions: { unit_price: '0.95', unit_size: 1, size_format: 'l' } }
  upstream['categories.json'] = JSON.stringify({ results: [{ id: 2, name: 'Otra', categories: [{ id: 'x', name: 'Mala' }] }, { id: 1, name: "L'aceite", categories: [{ id: 112, name: 'Aceite' }] }] })
  upstream['categories/112.json'] = JSON.stringify({ categories: [{ products: [prod, { id: '11' }] }] })
  await run(); await run()
  const get = async () => (await a.call('GET', 'catalog')).data.rows
  assert.deepEqual(await get(), [['10', 'Leche', 95, 'Brik 1 L', 'ba0a4a3958ff462e8b171ef08f6dce66.jpeg']])
  const c = (await a.call('GET', 'catalog')).data; assert.deepEqual([c.tree, c.counts], [[["L'aceite", [['112', 'Aceite']]]], [['112', 1]]])
  upstream['categories/112.json'] = '{}'; await db.prepare("UPDATE catalog SET checked_at = 0 WHERE category = '112'").run(); await run()
  assert.equal((await get()).length, 1)
  const e = (await a.call('GET', 'catalog')).headers.get('etag'); assert.equal((await a.call('GET', 'catalog', undefined, { 'if-none-match': e })).status, 304)
})
test('other shops: every file is well formed, and a product keeps the shop it came from', async () => {
  for (const [letter, store] of [['a', 'Aldi'], ['j', 'El Jamón'], ['l', 'Lidl'], ['c', 'Carrefour'], ['m', 'MAS'], ['f', 'Cash Fresh']]) {
    const { status, data, headers } = await a.call('GET', 'catalog?shop=' + letter)
    assert.equal(status, 200); assert.equal(data.shop, store)
    assert.equal(data.rows.length, data.counts.reduce((n, c) => n + c[1], 0))
    assert.deepEqual(data.tree.flatMap(s => s[1].map(c => c[0])).sort(), data.counts.map(c => c[0]).sort())
    assert.equal(new Set(data.rows.map(r => r[0])).size, data.rows.length)
    for (const [id, name, cents, format] of data.rows) assert.ok(new RegExp(`^${letter}:\\d{1,14}$`).test(id) && name.length > 0 && name.length <= 80 && format.length <= 60 && (cents === null || (Number.isInteger(cents) && cents > 0)), id)
    assert.equal((await a.call('GET', 'catalog?shop=' + letter, undefined, { 'if-none-match': headers.get('etag') })).status, 304)
    const [id, name, , detail] = data.rows[0], added = await add({ name, detail, catalogId: id })
    assert.equal(added.status, 201)
    assert.equal((await db.prepare('SELECT store FROM prices WHERE product_id = ?').bind(added.data.productId).first()).store, store)
  }
  for (const bad of ['x', '', 'constructor']) assert.equal((await a.call('GET', 'catalog?shop=' + bad)).status, 404)
  assert.equal((await add({ name: 'x', catalogId: 'z:1' })).status, 400)
})
