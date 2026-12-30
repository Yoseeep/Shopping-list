// Downloads every Mercadona category and writes migrations/0002_catalog.sql and 0003_categories.sql, which fill a new database.
import { build } from 'esbuild'
import { writeFileSync } from 'node:fs'
const out = await build({ entryPoints: ['src/catalog.ts'], bundle: true, format: 'esm', write: false })
const { compact, sections } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
const B = 'https://huggingface.co/datasets/datania/mercadona-catalog/resolve/main/', get = async p => { const r = await fetch(B + p); if (!r.ok) throw Error(p + r.status); return r.json() }
const tree = sections(await get('categories.json')), ids = tree.flatMap(r => r[1].map(c => c[0])), now = Date.now(), sql = []
const seen = new Set(); let photos = 0
for (const id of ids) {
  const rows = compact(await get(`categories/${id}.json`)); rows.forEach(r => { seen.add(r[0]); if (r[4]) photos++ })
  if (rows.length) sql.push(`INSERT OR REPLACE INTO catalog VALUES ('${id}','${JSON.stringify(rows).slice(1, -1).replace(/'/g, "''")}',${now},${now});`)
}
writeFileSync('migrations/0002_catalog.sql', '-- Catálogo de Mercadona: github.com/datania/mercadona-catalog (MIT). Se renueva solo en producción.\n' + sql.join('\n') + '\n')
writeFileSync('migrations/0003_categories.sql', `-- Nombres de las categorías de Mercadona. Se renuevan solos en producción.\nUPDATE catalog SET rows = '${JSON.stringify(tree).replace(/'/g, "''")}' WHERE category = 'index';\n`)
console.log(ids.length, 'categorías', seen.size, 'productos', photos, 'con foto', Math.round(sql.join('').length / 1024), 'KB')
