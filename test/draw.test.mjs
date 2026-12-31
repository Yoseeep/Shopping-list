import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const { drawing, known, pieces } = await import('data:text/javascript;base64,' + readFileSync(new URL('../public/draw.js', import.meta.url)).toString('base64'))
test('the drawing follows what the product is', () => {
  const is = (name, detail = '', section = '') => { const p = pieces(name, detail, section); return [p.pack, p.what && /(?:[^|(]*\()?([a-z]+)[|)][^(]*$/.exec(p.what[0].source.split('(?:').pop())?.[1]] }
  assert.deepEqual(is('Leche entera'), ['brik', 'yogur'])
  assert.deepEqual(is('Yogur con fresas'), ['vaso', 'fresa'])
  assert.deepEqual(is('Pollo relleno con arándanos', '', 'Carne fresca'), ['bandeja', 'pollo'])
  assert.deepEqual(is('Pizza de jamón y queso'), ['caja', 'pizza'])
  assert.deepEqual(is('Plátano', 'precio por kg'), ['suelto', 'platano'])
  assert.ok(known('Café de la tienda')); assert.ok(!known('Xyz'))
})
test('the brand is written on the drawing', () => {
  const d = drawing('Leche entera Puleva', '1 l', '', 'Puleva')
  assert.equal(d.at(-1)[0], 'text'); assert.equal(d.at(-1)[2], 'Puleva'); assert.ok(d.at(-1)[1]['font-size'] > 10)
  assert.ok(!drawing('Plátano').some(x => x[0] === 'text'))
})
test('photos of the other shops are ids of Open Food Facts, never addresses', () => {
  for (const l of 'acfjlm') for (const r of JSON.parse(readFileSync(new URL(`../data/${l}.txt`, import.meta.url))).rows) assert.match(r[4], /^(front_[a-z]{2}\.\d+(@\d{1,14})?)?$/, r[0])
})
test('every catalogue product can be drawn', () => {
  for (const l of 'acfjlm') for (const [id, name, , format] of JSON.parse(readFileSync(new URL(`../data/${l}.txt`, import.meta.url))).rows) assert.ok(drawing(name, format, '').length, id)
})
