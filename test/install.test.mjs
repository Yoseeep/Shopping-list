import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
const file = p => readFileSync(new URL('../public' + p, import.meta.url))
/** Size and colour type written in the header of a PNG. Types 4 and 6 have transparency. */
const png = p => { const b = file(p); assert.equal(b.toString('latin1', 1, 4), 'PNG', p); return { size: `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, clear: [4, 6].includes(b[25]) } }

test('Android finds icons of the sizes the manifest promises', () => {
  const { icons } = JSON.parse(file('/manifest.webmanifest')), pngs = icons.filter(i => i.type === 'image/png')
  for (const i of pngs) assert.equal(png(i.src).size, i.sizes, i.src)
  for (const [size, purpose] of [['192x192', 'any'], ['512x512', 'any'], ['512x512', 'maskable']]) assert.ok(pngs.some(i => i.sizes === size && i.purpose === purpose), `${size} ${purpose}`)
})
test('iPhone finds its own icon, without transparency: it paints that black', () => {
  const href = /<link rel="apple-touch-icon" href="([^"]+)">/.exec(file('/index.html'))?.[1]
  assert.ok(href); assert.deepEqual(png(href), { size: '180x180', clear: false })
})
test('Android colours the strip under the app like the phone, not with one colour fixed for every theme', () => {
  assert.equal(JSON.parse(file('/manifest.webmanifest')).theme_color, undefined)
})
