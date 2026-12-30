// Downloads every Mercadona category and writes tmp/seed.sql, so a new database starts full.
import { build } from 'esbuild'
import { mkdirSync, writeFileSync } from 'node:fs'
const out = await build({ entryPoints: ['src/catalog.ts'], bundle: true, format: 'esm', write: false })
const { compact } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
const B = 'https://huggingface.co/datasets/datania/mercadona-catalog/resolve/main/', get = async p => { const r = await fetch(B + p); if (!r.ok) throw Error(p + r.status); return r.json() }
const ids = (await get('categories.json')).results.flatMap(r => r.categories.map(c => String(c.id))), now = Date.now(), sql = []
const seen = new Set(); let photos = 0
for (const id of ids) {
  const rows = compact(await get(`categories/${id}.json`)); rows.forEach(r => { seen.add(r[0]); if (r[4]) photos++ })
  if (rows.length) sql.push(`INSERT OR REPLACE INTO catalog VALUES ('${id}','${JSON.stringify(rows).slice(1, -1).replace(/'/g, "''")}',${now},${now});`)
}
mkdirSync('tmp', { recursive: true }); writeFileSync('tmp/seed.sql', sql.join('\n'))
console.log(ids.length, 'categorías', seen.size, 'productos', photos, 'con foto', Math.round(sql.join('').length / 1024), 'KB')
