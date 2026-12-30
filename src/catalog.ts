import { Env, reply } from './http'

const BASE = 'https://huggingface.co/datasets/datania/mercadona-catalog/resolve/main/'
export type Row = [id: string, name: string, cents: number, format: string, photo: string]

const amount = (n: number, unit: string) => {
  if (n < 1 && (unit === 'kg' || unit === 'l')) return `${Math.round(n * 1000)} ${unit === 'kg' ? 'g' : 'ml'}`
  return `${String(+n.toFixed(2)).replace('.', ',')} ${unit === 'l' ? 'L' : unit}`
}

export function compact(category: any): Row[] {
  const rows: Row[] = []
  const walk = (c: any) => {
    for (const p of c.products ?? []) {
      const price = p.price_instructions ?? {}
      const cents = Math.round(parseFloat(price.unit_price) * 100)
      const photo = /\/images\/([0-9a-f]{32}\.(?:jpe?g|png))/.exec(p.thumbnail ?? '')?.[1] ?? ''
      if (typeof p.id !== 'string' || typeof p.display_name !== 'string' || !(cents > 0)) continue
      const size = price.total_units > 1 && price.pack_size
        ? `${price.total_units} × ${amount(price.pack_size, price.size_format ?? '')}`
        : price.unit_size > 0 ? amount(price.unit_size, price.size_format ?? '') : ''
      rows.push([p.id, p.display_name, cents, [/^pack/i.test(p.packaging ?? '') && size.includes('×') ? 'Pack' : p.packaging, size].filter(Boolean).join(' '), photo])
    }
    for (const s of c.categories ?? []) walk(s)
  }
  walk(category)
  return rows
}

/** The shop's sections, each with its categories: [name, [[category id, name], …]], in the order of its own website. */
export type Tree = [name: string, categories: [id: string, name: string][]][]
export function sections(index: any): Tree {
  const ok = (c: any) => /^\d{1,6}$/.test(String(c?.id)), label = (c: any) => String(c.name ?? '').slice(0, 80)
  return (Array.isArray(index?.results) ? index.results : []).slice().sort((a: any, b: any) => a.id - b.id)
    .map((r: any) => [label(r), (r.categories ?? []).filter(ok).map((c: any) => [String(c.id), label(c)])]).filter((r: any) => r[1].length)
}

/** Refreshes the file checked longest ago. One per run keeps each run within the free CPU limit. */
export async function refreshNext(env: Env): Promise<void> {
  const next = await env.DB.prepare('SELECT category FROM catalog ORDER BY checked_at LIMIT 1').first<{ category: string }>()
  if (!next) return
  const now = Date.now()
  // Marked first, so a file that always fails cannot block the rest.
  await env.DB.prepare('UPDATE catalog SET checked_at = ? WHERE category = ?').bind(now, next.category).run()
  const res = await fetch(BASE + (next.category === 'index' ? 'categories.json' : `categories/${next.category}.json`))
  if (!res.ok) return void console.error('catalog', next.category, res.status)
  const data: any = await res.json()
  if (next.category === 'index') {
    const tree = sections(data), ids = tree.flatMap(r => r[1].map(c => c[0]))
    if (!ids.length) return
    await env.DB.batch([
      env.DB.prepare("UPDATE catalog SET rows = ?, updated_at = ? WHERE category = 'index'").bind(JSON.stringify(tree), now),
      env.DB.prepare('INSERT INTO catalog (category) SELECT value FROM json_each(?) WHERE true ON CONFLICT DO NOTHING').bind(JSON.stringify(ids)),
      env.DB.prepare("DELETE FROM catalog WHERE category <> 'index' AND category NOT IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)),
    ])
    return
  }
  const rows = compact(data)
  if (!rows.length) return
  await env.DB.prepare('UPDATE catalog SET rows = ?, updated_at = ? WHERE category = ?').bind(JSON.stringify(rows).slice(1, -1), now, next.category).run()
}

export async function getCatalog(req: Request, env: Env): Promise<Response> {
  const v = await env.DB.prepare('SELECT MAX(updated_at) v FROM catalog').first<{ v: number }>()
  const etag = `W/"${v?.v ?? 0}"`, headers = { etag, 'cache-control': 'private, max-age=43200' }
  if (req.headers.get('if-none-match') === etag) return reply(null, 304, headers)
  const { results } = await env.DB.prepare("SELECT category, rows, CASE category WHEN 'index' THEN 0 ELSE json_array_length('[' || rows || ']') END n FROM catalog WHERE rows <> ''").all<{ category: string; rows: string; n: number }>()
  const files = results.filter(r => r.category !== 'index'), tree = results.find(r => r.category === 'index')?.rows ?? '[]'
  return reply(`{"at":${v?.v ?? 0},"tree":${tree},"counts":${JSON.stringify(files.map(r => [r.category, r.n]))},"rows":[${files.map(r => r.rows).join(',')}]}`, 200, { ...headers, 'content-type': 'application/json; charset=utf-8' })
}
