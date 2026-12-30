import * as auth from './auth'
import * as catalog from './catalog'
import { getShop } from './shops'
import * as fam from './families'
import { Env, HttpError, json, throttle } from './http'
import * as list from './list'

async function route(req: Request, env: Env, url: URL): Promise<Response> {
  const read = req.method === 'GET'
  // Requests started by other websites are refused, whatever cookies they carry.
  if (!read && req.headers.get('origin') !== url.origin) throw new HttpError(403, 'Origen no permitido.')
  if (req.headers.get('sec-fetch-site') === 'cross-site') throw new HttpError(403, 'Origen no permitido.')

  const path = url.pathname.slice(5).split('/'), at = `${req.method} ${path.join('/')}`
  const ip = req.headers.get('cf-connecting-ip') ?? 'local'
  if (at === 'POST auth/start' || at === 'POST auth/google') {
    await throttle(env.AUTH_LIMIT, `auth:${ip}`)
    return at === 'POST auth/start' ? auth.startLogin(env) : auth.login(req, env)
  }

  const user = await auth.requireUser(req, env)
  if (!read) await throttle(env.USER_LIMIT, user.id)
  switch (at) {
    case 'POST auth/logout': return auth.logout(req, env, user)
    case 'GET me': return fam.me(env, user)
    case 'DELETE me': return fam.deleteMe(env, user)
    case 'POST families': return fam.createFamily(req, env, user)
    case 'GET catalog': await throttle(env.USER_LIMIT, `catalog:${user.id}`); { const shop = new URL(req.url).searchParams.get('shop'); return shop === null ? catalog.getCatalog(req, env) : getShop(req, shop) }
    case 'POST invites/look': case 'POST invites/accept':
      await throttle(env.AUTH_LIMIT, `invite:${user.id}`)
      return at === 'POST invites/look' ? fam.lookInvite(req, env) : fam.acceptInvite(req, env, user)
  }

  const [root, f, kind, id, sub] = path
  if (root !== 'f' || !f || path.length > 5) throw new HttpError(404, 'No existe.')
  const adminOnly = !kind || kind === 'invites' || (kind === 'members' && (id !== user.id || req.method !== 'DELETE'))
  const member = await fam.requireMember(env, f, user.id, adminOnly)
  switch (`${req.method} ${[kind, id && (kind === 'profile' ? id : ':id'), sub].filter(Boolean).join('/')}`) {
    case 'PATCH ': return fam.renameFamily(req, env, f)
    case 'DELETE ': return fam.deleteFamily(env, f)
    case 'DELETE members/:id': return fam.removeMember(env, f, id)
    case 'PUT members/:id': return fam.setMember(req, env, f, id)
    case 'PATCH profile': return fam.changeProfile(req, env, f, user)
    case 'PUT profile/photo': return fam.setPhoto(req, env, f, user)
    case 'GET invites': return fam.listInvites(env, f)
    case 'POST invites': return fam.createInvite(env, f, user)
    case 'DELETE invites/:id': return fam.revokeInvite(env, f, id)
    case 'GET state': return list.state(url, env, f, member, user)
    case 'POST items': return list.addItem(req, env, f, user)
    case 'PATCH items/:id': return list.changeItem(req, env, f, id, user)
    case 'DELETE items/:id': return list.removeItem(env, f, id)
    case 'PATCH products/:id': return list.changeProduct(req, env, f, id)
    case 'DELETE products/:id': return list.removeProduct(env, f, id)
    case 'PUT products/:id/prices': return list.setPrice(req, env, f, id)
    case 'POST photos': return list.addPhoto(req, env, f)
    case 'GET faces/:id': return fam.getFace(env, f, id, user)
    case 'GET photos/:id': return list.getPhoto(env, f, id)
  }
  throw new HttpError(404, 'No existe.')
}

export async function api(req: Request, env: Env): Promise<Response> {
  try { return await route(req, env, new URL(req.url)) } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    console.error(e)
    return json({ error: 'Algo ha fallado. Prueba otra vez.' }, 500)
  }
}

export async function cleanUp(env: Env): Promise<void> {
  const now = Date.now(), day = 86_400_000
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM invites WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM items WHERE done_at < ?').bind(now - 30 * day),
    env.DB.prepare('DELETE FROM photos WHERE created_at < ? AND NOT EXISTS (SELECT 1 FROM products WHERE photo_id = photos.id)').bind(now - day),
  ])
  await catalog.refreshNext(env)
}
