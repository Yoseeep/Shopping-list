import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const { aisle, AISLES, sorter } = await import('data:text/javascript;base64,' + Buffer.from(read('public/aisles.js')).toString('base64'))
const of = (...a) => AISLES[aisle(...a)] ?? 'sin saber'

test('a list follows the walk through the shop, with frozen food at the end', () => {
  const list = ['Guisantes congelados', 'Lejía', 'Leche', 'Pan', 'Cerveza', 'Champú', 'Plátanos', 'Macarrones', 'Pollo', 'Merluza']
  assert.deepEqual(list.sort((a, b) => aisle(a) - aisle(b)), ['Plátanos', 'Pan', 'Pollo', 'Merluza', 'Leche', 'Macarrones', 'Cerveza', 'Champú', 'Lejía', 'Guisantes congelados'])
})
test('products written by hand are placed by their words', () => {
  const expected = {
    'Fruta y verdura': 'Tomates|patatas|AJOS|Una lechuga|cebolla morada|limones|kiwis|bolsa de ensalada|plátano canario',
    'Pan y bollería': 'pan de molde|Barra de pan|cruasanes|magdalenas', Carne: 'filetes de ternera|carne picada|pechugas de pollo|costillas',
    Pescado: 'salmón|gambas|boquerones', 'Charcutería': 'jamón york|chorizo|pechuga de pavo en lonchas|salchichas|perritos calientes', Quesos: 'queso rallado|mozzarella',
    'Leche y huevos': 'leche sin lactosa|media docena de huevos|mantequilla|bebida de avena', Postres: 'yogures de fresa|natillas|Danone',
    'Platos preparados': 'pizza|gazpacho|tortilla de patatas', Conservas: 'atún|tomate frito|maíz|caldo de pollo', 'Arroz, pasta y legumbres': 'arroz|espaguetis|garbanzos',
    'Aceite, harina y salsas': 'aceite de oliva|sal|mayonesa|harina|pan rallado', 'Café e infusiones': 'Café de la tienda|té verde|Cola Cao', 'Galletas y cereales': 'galletas maría|cereales',
    Dulces: 'azúcar|chocolate con leche|mermelada de fresa|miel', Aperitivos: 'patatas fritas|aceitunas|nueces', Bebidas: 'agua|coca-cola|zumo de naranja', Bodega: 'cervezas|vino tinto',
    'Bebé': 'pañales|toallitas de bebé', Mascotas: 'pienso del perro|arena para el gato', Higiene: 'champú|pasta de dientes|gel de ducha|crema de manos|leche corporal',
    'Limpieza y hogar': 'papel higiénico|lavavajillas|bolsas de basura|pilas|Fairy|limpiador con limón', Congelados: 'helado de vainilla|espinacas congeladas|hielo',
  }
  for (const [name, words] of Object.entries(expected)) for (const w of words.split('|')) assert.equal(of(w), name, w)
})
test('what nobody can place goes last', () => {
  for (const w of ['Xyz', '', '<b>1</b>']) assert.ok(aisle(w) >= AISLES.length, w)
})
test('what is sold frozen is with the frozen food, whatever its section', () => {
  assert.equal(of('Tarta de queso congelada', 'Tartas y pasteles Panadería y pastelería'), 'Congelados')
  assert.equal(of('Rodajas de merluza descongelada', 'Pescado fresco Marisco y pescado'), 'Pescado')
})
const bought = [{ name: 'Lejía', at: 1 }, { name: 'zanahorias', at: 2 }, { name: 'Ñoquis', at: 3 }, { name: 'Ajos', at: 4 }]
const put = order => [...bought].sort(sorter(order)).map(x => x.name)
test('each order of the settings', () => {
  assert.deepEqual(put(''), ['Ajos', 'zanahorias', 'Ñoquis', 'Lejía'])
  assert.deepEqual(put('new'), ['Ajos', 'Ñoquis', 'zanahorias', 'Lejía'])
  assert.deepEqual(put('old'), ['Lejía', 'zanahorias', 'Ñoquis', 'Ajos'])
  assert.deepEqual(put('name'), ['Ajos', 'Lejía', 'Ñoquis', 'zanahorias'])
  assert.deepEqual(put('anything else'), put(''))
})
test('things added at the same moment keep a fixed order', () => {
  for (const o of ['new', 'old']) assert.deepEqual([{ name: 'b', at: 1 }, { name: 'a', at: 1 }].sort(sorter(o)).map(x => x.name), ['a', 'b'])
})
test('the section of the shop wins over the words', () => {
  assert.equal(of('Guisantes finos', 'Fruta y verdura Congelados'), 'Congelados')
  assert.equal(of('Zumo', 'Melocotón y piña Zumos'), 'Bebidas')
  assert.equal(of('Leche entera', 'Otros Otros'), 'Leche y huevos')
})
const mercadona = JSON.parse(/'(\[\[.*\]\])'/s.exec(read('migrations/0003_categories.sql'))[1].replaceAll("''", "'"))
const shops = [...'acfjlm'].map(l => JSON.parse(read(`data/${l}.txt`)))
test('every section of every shop has its place', () => {
  for (const tree of [mercadona, ...shops.map(s => s.tree)]) for (const [name, parts] of tree) for (const [, part] of parts)
    if (name !== 'Otros') assert.ok(aisle('', `${part} ${name}`) < AISLES.length, `${part} ${name}`)
})
test('the words alone agree with the shops nearly always', () => {
  const files = new Map([...read('migrations/0002_catalog.sql').matchAll(/VALUES \('(\d+)','(.*)',\d+,\d+\);/g)].map(m => [m[1], JSON.parse(`[${m[2].replaceAll("''", "'")}]`)]))
  let good = 0, all = 0; const bad = {}
  for (const [name, parts] of mercadona) for (const [id, part] of parts) for (const r of files.get(id) ?? []) {
    const right = aisle('', `${part} ${name}`), got = aisle(r[1]); all++
    if (right === got) good++; else (bad[`${AISLES[right]} → ${AISLES[got] ?? '?'}`] ??= []).push(r[1])
  }
  if (process.env.SHOW) for (const [k, v] of Object.entries(bad).sort((a, b) => b[1].length - a[1].length)) console.log(k, v.length, v.slice(0, +process.env.SHOW).join(' | '))
  assert.ok(all > 4000); assert.ok(good / all > .85, `${good} de ${all}`)
})
