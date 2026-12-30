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
test('every catalogue product can be drawn', () => {
  for (const l of 'acjlm') for (const [id, name, , format] of JSON.parse(readFileSync(new URL(`../data/${l}.txt`, import.meta.url))).rows) assert.ok(drawing(name, format, '').length, id)
})
