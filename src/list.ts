import { CATALOG_ID, shopOf } from './shops'
import { bump, Member } from './families'
import { Env, HttpError, Statement, User, integer, json, norm, photoReply, readJson, readPhoto, reply, text } from './http'

const DAY = 86_400_000
const MAX_PRODUCTS = 1500, MAX_OPEN = 300, MAX_PHOTOS = 300, MAX_STORES = 15, MAX_PHOTO_BYTES = 200_000
const missing = () => new HttpError(404, 'No existe.')
const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v)

export async function state(url: URL, env: Env, f: string, m: Member, user: User): Promise<Response> {
  if (Number(url.searchParams.get('rev')) === m.rev) return json({ rev: m.rev, same: true })
  const [members, products, prices, items] = await env.DB.batch([
    env.DB.prepare(`SELECT u.id, m.role, COALESCE(p.name, u.name) AS name, COALESCE(p.emoji, '') AS emoji, p.photo_id AS photoId, o.name AS setName, o.face AS setFace
      FROM members m JOIN users u ON u.id = m.user_id LEFT JOIN profiles p ON p.family_id = m.family_id AND p.user_id = u.id
      LEFT JOIN overrides o ON o.family_id = m.family_id AND o.user_id = u.id WHERE m.family_id = ? ORDER BY m.joined_at`).bind(f),
    env.DB.prepare(`SELECT id, name, detail, note, catalog_id AS catalogId, catalog_photo AS catalogPhoto, photo_id AS photoId, times, last_used AS lastUsed
      FROM products WHERE family_id = ? ORDER BY times DESC, last_used DESC`).bind(f),
    env.DB.prepare('SELECT p.product_id AS productId, p.store, p.cents, p.place, p.updated_at AS at FROM products x JOIN prices p ON p.product_id = x.id WHERE x.family_id = ? ORDER BY p.store').bind(f),
    env.DB.prepare(`SELECT id, product_id AS productId, user_id AS userId, qty, added_at AS addedAt, done_at AS doneAt, done_by AS doneBy
      FROM items WHERE family_id = ?1 AND done_at IS NULL
      UNION ALL SELECT id, product_id, user_id, qty, added_at, done_at, done_by FROM items WHERE family_id = ?1 AND done_at > ?2 ORDER BY added_at`).bind(f, Date.now() - DAY),
  ])
  // What the admin has put wins. Only that person also gets what they chose, and only they and the admin know that it was changed.
  const people = members.results.map(({ name, emoji, photoId, setName, setFace, ...p }) => ({
    ...p, name: setName ?? name, emoji: setFace ?? emoji, photoId: setFace === null ? photoId : null,
    ...(m.role === 'admin' || p.id === user.id ? { setName, setFace } : {}), ...(p.id === user.id ? { own: { name, emoji, photoId } } : {}),
  }))
  return json({ rev: m.rev, name: m.name, role: m.role, me: user.id, members: people, products: products.results, prices: prices.results, items: items.results })
}

export async function addItem(req: Request, env: Env, f: string, user: User): Promise<Response> {
  const body = await readJson(req)
  const qty = body.qty === undefined ? 1 : integer(body.qty, 'Cantidad', 1, 99)
  const now = Date.now()
  const open = await env.DB.prepare('SELECT COUNT(*) n FROM items WHERE family_id = ? AND done_at IS NULL').bind(f).first<{ n: number }>()
  if (open!.n >= MAX_OPEN) throw new HttpError(409, 'La lista está llena. Marca o quita algo antes.')
  let productId: string
  const before: Statement[] = []
  if (body.productId !== undefined) {
    if (!isId(body.productId)) throw missing()
    productId = body.productId
    if (!await env.DB.prepare('SELECT 1 FROM products WHERE id = ? AND family_id = ?').bind(productId, f).first()) throw missing()
  } else {
    const name = text(body.name, 'Nombre', 80), detail = text(body.detail, 'Formato', 60, false)
    const catalogId = body.catalogId ?? '', photo = body.catalogPhoto ?? ''
    if (typeof catalogId !== 'string' || !CATALOG_ID.test(catalogId)) throw new HttpError(400, 'Producto no válido.')
    if (typeof photo !== 'string' || !/^([0-9a-f]{32}\.(jpe?g|png))?$/.test(photo)) throw new HttpError(400, 'Foto no válida.')
    const key = norm(name)
    const found = catalogId
      ? await env.DB.prepare('SELECT id FROM products WHERE family_id = ? AND catalog_id = ?').bind(f, catalogId).first<{ id: string }>()
      : await env.DB.prepare('SELECT id FROM products WHERE family_id = ? AND norm = ? ORDER BY times DESC').bind(f, key).first<{ id: string }>()
    if (found) productId = found.id
    else {
      const n = await env.DB.prepare('SELECT COUNT(*) n FROM products WHERE family_id = ?').bind(f).first<{ n: number }>()
      if (n!.n >= MAX_PRODUCTS) throw new HttpError(409, 'El historial está lleno. Borra productos que ya no uses.')
      productId = crypto.randomUUID()
      before.push(env.DB.prepare('INSERT INTO products (id, family_id, name, norm, detail, catalog_id, catalog_photo, last_used) VALUES (?,?,?,?,?,?,?,?)')
        .bind(productId, f, name, key, detail, catalogId, catalogId ? photo : '', now))
      if (catalogId) before.push(env.DB.prepare("INSERT INTO prices (product_id, store, updated_at) VALUES (?, ?, ?)").bind(productId, shopOf(catalogId), now))
    }
  }
  const r = await env.DB.batch<{ id: string }>([
    ...before,
    env.DB.prepare(`INSERT INTO items (id, family_id, product_id, user_id, qty, added_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT(family_id, product_id, user_id) WHERE done_at IS NULL DO UPDATE SET qty = min(99, qty + excluded.qty) RETURNING id`)
      .bind(crypto.randomUUID(), f, productId, user.id, qty, now),
    env.DB.prepare('UPDATE products SET times = times + 1, last_used = ? WHERE id = ?').bind(now, productId),
    bump(env, f),
  ])
  return json({ id: r[before.length].results[0].id, productId }, 201)
}

export async function changeItem(req: Request, env: Env, f: string, id: string, user: User): Promise<Response> {
  const body = await readJson(req)
  if (!await env.DB.prepare('SELECT 1 FROM items WHERE id = ? AND family_id = ?').bind(id, f).first()) throw missing()
  const work: Statement[] = []
  if (body.qty !== undefined) work.push(env.DB.prepare('UPDATE items SET qty = ? WHERE id = ?').bind(integer(body.qty, 'Cantidad', 1, 99), id))
  if (body.done === true) work.push(env.DB.prepare('UPDATE items SET done_at = ?, done_by = ? WHERE id = ? AND done_at IS NULL').bind(Date.now(), user.id, id))
  else if (body.done === false) {
    // If the same thing was added again meanwhile, undoing merges both amounts into that line.
    const twin = `SELECT t.id FROM items t JOIN items x ON x.id = ?1 AND x.done_at IS NOT NULL
      WHERE t.done_at IS NULL AND t.family_id = x.family_id AND t.product_id = x.product_id AND t.user_id = x.user_id`
    work.push(
      env.DB.prepare(`UPDATE items SET qty = min(99, qty + (SELECT qty FROM items WHERE id = ?1)) WHERE id IN (${twin})`).bind(id),
      env.DB.prepare(`DELETE FROM items WHERE id = ?1 AND EXISTS (${twin})`).bind(id),
      env.DB.prepare('UPDATE items SET done_at = NULL, done_by = NULL WHERE id = ?1').bind(id),
    )
  }
  if (!work.length) throw new HttpError(400, 'Petición no válida.')
  await env.DB.batch([...work, bump(env, f)])
  return json({ ok: true })
}
export async function removeItem(env: Env, f: string, id: string): Promise<Response> {
  const [r] = await env.DB.batch([env.DB.prepare('DELETE FROM items WHERE id = ? AND family_id = ?').bind(id, f), bump(env, f)])
  if (!r.meta.changes) throw missing()
  return reply(null, 204)
}

const ownProduct = async (env: Env, f: string, id: string) => {
  if (!await env.DB.prepare('SELECT 1 FROM products WHERE id = ? AND family_id = ?').bind(id, f).first()) throw missing()
}

export async function changeProduct(req: Request, env: Env, f: string, id: string): Promise<Response> {
  const body = await readJson(req)
  await ownProduct(env, f, id)
  const work: Statement[] = []
  if (body.name !== undefined) {
    const name = text(body.name, 'Nombre', 80)
    const clash = await env.DB.prepare('SELECT 1 FROM products a JOIN products b ON b.family_id = a.family_id AND b.catalog_id = a.catalog_id AND b.id <> a.id WHERE a.id = ? AND b.norm = ?').bind(id, norm(name)).first()
    if (clash) throw new HttpError(409, 'Ya hay un producto con ese nombre.')
    work.push(env.DB.prepare('UPDATE products SET name = ?, norm = ? WHERE id = ?').bind(name, norm(name), id))
  }
  if (body.note !== undefined) work.push(env.DB.prepare('UPDATE products SET note = ? WHERE id = ?').bind(text(body.note, 'Nota', 200, false), id))
  if (body.photoId !== undefined) {
    if (body.photoId !== null && !(isId(body.photoId) && await env.DB.prepare('SELECT 1 FROM photos WHERE id = ? AND family_id = ?').bind(body.photoId, f).first())) throw missing()
    work.push(
      env.DB.prepare('DELETE FROM photos WHERE id = (SELECT photo_id FROM products WHERE id = ?1) AND id IS NOT ?2').bind(id, body.photoId as string | null),
      env.DB.prepare('UPDATE products SET photo_id = ? WHERE id = ?').bind(body.photoId as string | null, id),
    )
  }
  if (!work.length) throw new HttpError(400, 'Petición no válida.')
  await env.DB.batch([...work, bump(env, f)])
  return json({ ok: true })
}
export async function removeProduct(env: Env, f: string, id: string): Promise<Response> {
  await ownProduct(env, f, id)
  await env.DB.batch([
    env.DB.prepare('DELETE FROM photos WHERE id = (SELECT photo_id FROM products WHERE id = ?)').bind(id),
    env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id), bump(env, f),
  ])
  return reply(null, 204)
}

export async function setPrice(req: Request, env: Env, f: string, id: string): Promise<Response> {
  const body = await readJson(req)
  await ownProduct(env, f, id)
  const store = text(body.store, 'Súper', 30)
  if (body.remove === true) {
    await env.DB.batch([env.DB.prepare('DELETE FROM prices WHERE product_id = ? AND store = ?').bind(id, store), bump(env, f)])
    return json({ ok: true })
  }
  const cents = body.cents === null || body.cents === undefined ? null : integer(body.cents, 'Precio', 0, 999_999)
  const place = text(body.place, 'Dónde está', 60, false)
  const n = await env.DB.prepare('SELECT COUNT(*) n FROM prices WHERE product_id = ? AND store <> ?').bind(id, store).first<{ n: number }>()
  if (n!.n >= MAX_STORES) throw new HttpError(409, 'Demasiados supermercados en este producto.')
  await env.DB.batch([
    // The date follows the price: editing only the place must not make an old price look fresh.
    env.DB.prepare(`INSERT INTO prices (product_id, store, cents, place, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(product_id, store) DO UPDATE SET
      updated_at = CASE WHEN cents IS excluded.cents AND ?6 = 0 THEN updated_at ELSE excluded.updated_at END, cents = excluded.cents, place = excluded.place`)
      .bind(id, store, cents, place, Date.now(), body.confirm === true ? 1 : 0),
    bump(env, f),
  ])
  return json({ ok: true })
}

export async function addPhoto(req: Request, env: Env, f: string): Promise<Response> {
  const { bytes, mime } = await readPhoto(req, MAX_PHOTO_BYTES)
  const id = crypto.randomUUID()
  const r = await env.DB.prepare('INSERT INTO photos (id, family_id, mime, data, created_at) SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM photos WHERE family_id = ?2) < ?6')
    .bind(id, f, mime, bytes.buffer as ArrayBuffer, Date.now(), MAX_PHOTOS).run()
  if (!r.meta.changes) throw new HttpError(409, 'El grupo ha llegado al máximo de fotos.')
  return json({ id }, 201)
}
export async function getPhoto(env: Env, f: string, id: string): Promise<Response> {
  const p = await env.DB.prepare('SELECT mime, data FROM photos WHERE id = ? AND family_id = ?').bind(id, f).first<{ mime: string; data: ArrayBuffer }>()
  if (!p) throw missing()
  return photoReply(p)
}
