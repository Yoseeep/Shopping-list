import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { mark, overlay, pack, unpack } from '../public/offline.js'

const state = () => ({
  rev: 7, name: 'Casa', role: 'admin', members: [{ id: 'u1', name: 'Marta', role: 'admin' }],
  products: ['p1', 'p2', 'p3'].map((id, k) => ({ id, name: 'Producto ' + id, detail: '', note: 'nota', catalogId: k ? '' : 'j:5', times: 1 })),
  prices: [{ productId: 'p1', store: 'El Jamón', cents: null, place: '', at: 1 }, { productId: 'p3', store: 'Lidl', cents: 90, place: '', at: 1 }],
  items: [{ id: 'i1', productId: 'p1', userId: 'u1', qty: 2, doneAt: null }, { id: 'i2', productId: 'p2', userId: 'u1', qty: 1, doneAt: 50 }],
})
const catalog = { byId: new Map([['j:5', ['j:5', 'Leche', 95, '1 L']], ['j:6', ['j:6', 'Pan', 80, '']]]), sectionOf: new Map([['j:5', 'Leche Lácteos'], ['j:6', 'Pan Horno']]), dates: new Map([['El Jamón', 123]]) }
const packed = (pending = []) => JSON.parse(JSON.stringify(pack(state(), { id: 'u1', name: 'Marta' }, { id: 'f1' }, catalog, pending)))

test('the phone keeps only what is left to buy, not the history nor the catalogue', () => {
  const k = packed()
  assert.deepEqual(k.state.items.map(i => i.id), ['i1']); assert.deepEqual(k.state.products.map(p => p.id), ['p1'])
  assert.deepEqual(k.state.prices.map(p => p.productId), ['p1']); assert.deepEqual(k.rows.map(r => r[0]), ['j:5']); assert.deepEqual(k.sections, [['j:5', 'Leche Lácteos']])
})
test('what was ticked without coverage is kept until it is sent, so that it can still be undone', () => {
  const k = packed([{ f: 'f1', id: 'i2', done: true, at: 50 }])
  assert.deepEqual(k.state.items.map(i => i.id), ['i1', 'i2']); assert.deepEqual(k.state.products.map(p => p.id), ['p1', 'p2'])
})
test('the kept list opens with everything the screen needs, and never counts as up to date', () => {
  const u = unpack(packed())
  assert.equal(u.user.id, 'u1'); assert.deepEqual(u.fam, { id: 'f1', name: 'Casa', role: 'admin' })
  assert.equal(u.state.rev, 0); assert.deepEqual(u.dates, [['El Jamón', 123]])
})
test('a damaged or older copy is ignored', () => {
  for (const bad of [null, undefined, {}, { v: 0 }, 'x', { v: 1, user: {} }]) assert.equal(unpack(bad), null)
})
test('only the last tick of each thing is sent', () => {
  let p = mark([], 'f1', 'i1', true, 10); p = mark(p, 'f1', 'i2', true, 11); p = mark(p, 'f1', 'i1', false, 12)
  assert.deepEqual(p, [{ f: 'f1', id: 'i2', done: true, at: 11 }, { f: 'f1', id: 'i1', done: false, at: 12 }])
})
test('pending ticks show over what the server says, only in their group', () => {
  const items = state().items
  const seen = overlay(items, [{ f: 'f1', id: 'i1', done: true, at: 99 }, { f: 'f1', id: 'i2', done: false, at: 99 }, { f: 'f1', id: 'gone', done: true, at: 1 }], 'f1')
  assert.deepEqual(seen.map(i => i.doneAt), [99, null]); assert.equal(items[0].doneAt, null)
  assert.deepEqual(overlay(items, [{ f: 'other', id: 'i1', done: true, at: 99 }], 'f1').map(i => i.doneAt), [null, 50])
})
test('every file kept to open without coverage exists, and every script the app imports is kept', () => {
  const pub = p => new URL('../public' + p, import.meta.url), sw = readFileSync(pub('/sw.js'), 'utf8')
  const files = /const FILES = (\[[^\]]+\])/.exec(sw)[1].match(/'([^']+)'/g).map(s => s.slice(1, -1))
  for (const f of files) assert.ok(existsSync(pub(f === '/' ? '/index.html' : f)), f)
  for (const [, f] of readFileSync(pub('/app.js'), 'utf8').matchAll(/from '\.(\/[^']+)'/g)) assert.ok(files.includes(f), f)
  for (const [, f] of readFileSync(pub('/index.html'), 'utf8').matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css))"/g)) assert.ok(files.includes(f), f)
})
