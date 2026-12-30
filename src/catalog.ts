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
    const ids = (data.results ?? []).flatMap((r: any) => (r.categories ?? []).map((c: any) => String(c.id))).filter((x: string) => /^\d{1,6}$/.test(x))
    if (!ids.length) return
    await env.DB.batch([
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
  const { results } = await env.DB.prepare("SELECT rows FROM catalog WHERE rows <> ''").all<{ rows: string }>()
  return reply(`{"at":${v?.v ?? 0},"rows":[${results.map(r => r.rows).join(',')}]}`, 200, { ...headers, 'content-type': 'application/json; charset=utf-8' })
}
