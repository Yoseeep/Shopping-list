import { signedOut } from './auth'
import { Env, HttpError, Statement, User, json, randomToken, readJson, reply, sha256, text } from './http'

const INVITE_MS = 7 * 86_400_000
const MAX_MEMBERS = 20, MAX_FAMILIES = 10, MAX_INVITES = 10
const gone = () => new HttpError(410, 'La invitación no existe, ha caducado o se ha anulado. Pide otra.')

export interface Member { role: 'admin' | 'member'; rev: number; name: string }

/** Outsiders get the same 404 as for a group that does not exist. */
export async function requireMember(env: Env, familyId: string, userId: string, admin = false): Promise<Member> {
  const m = await env.DB.prepare('SELECT m.role, f.rev, f.name FROM members m JOIN families f ON f.id = m.family_id WHERE m.family_id = ? AND m.user_id = ?')
    .bind(familyId, userId).first<Member>()
  if (!m) throw new HttpError(404, 'No existe.')
  if (admin && m.role !== 'admin') throw new HttpError(403, 'Solo puede hacerlo quien administra el grupo.')
  return m
}
export const bump = (env: Env, familyId: string) => env.DB.prepare('UPDATE families SET rev = rev + 1 WHERE id = ?').bind(familyId)

export async function me(env: Env, user: User): Promise<Response> {
  const { results } = await env.DB.prepare('SELECT f.id, f.name, m.role FROM members m JOIN families f ON f.id = m.family_id WHERE m.user_id = ? ORDER BY m.joined_at')
    .bind(user.id).all()
  return json({ user, families: results })
}

export async function renameMe(req: Request, env: Env, user: User): Promise<Response> {
  const name = text((await readJson(req)).name, 'Nombre', 30)
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, user.id),
    env.DB.prepare('UPDATE families SET rev = rev + 1 WHERE id IN (SELECT family_id FROM members WHERE user_id = ?)').bind(user.id),
  ])
  return json({ ok: true })
}

/** Takes someone out of a group (or all): hands over the admin role, deletes groups left empty. */
function leaveStatements(env: Env, userId: string, familyId?: string): Statement[] {
  const f = familyId ?? null
  return [
    env.DB.prepare(`UPDATE members SET role = 'admin' WHERE user_id <> ?1 AND (?2 IS NULL OR family_id = ?2)
      AND family_id IN (SELECT family_id FROM members WHERE user_id = ?1 AND role = 'admin')
      AND NOT EXISTS (SELECT 1 FROM members a WHERE a.family_id = members.family_id AND a.role = 'admin' AND a.user_id <> ?1)
      AND user_id = (SELECT o.user_id FROM members o WHERE o.family_id = members.family_id AND o.user_id <> ?1 ORDER BY o.joined_at, o.user_id LIMIT 1)`).bind(userId, f),
    env.DB.prepare('UPDATE families SET rev = rev + 1 WHERE id IN (SELECT family_id FROM members WHERE user_id = ?1 AND (?2 IS NULL OR family_id = ?2))').bind(userId, f),
    env.DB.prepare('DELETE FROM items WHERE user_id = ?1 AND done_at IS NULL AND (?2 IS NULL OR family_id = ?2)').bind(userId, f),
    env.DB.prepare('DELETE FROM invites WHERE created_by = ?1 AND (?2 IS NULL OR family_id = ?2)').bind(userId, f),
    env.DB.prepare(`DELETE FROM families WHERE (?2 IS NULL OR id = ?2) AND id IN (SELECT family_id FROM members WHERE user_id = ?1)
      AND NOT EXISTS (SELECT 1 FROM members o WHERE o.family_id = families.id AND o.user_id <> ?1)`).bind(userId, f),
    env.DB.prepare('DELETE FROM members WHERE user_id = ?1 AND (?2 IS NULL OR family_id = ?2)').bind(userId, f),
  ]
}

export async function deleteMe(env: Env, user: User): Promise<Response> {
  await env.DB.batch([...leaveStatements(env, user.id), env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id)])
  return signedOut()
}

export async function createFamily(req: Request, env: Env, user: User): Promise<Response> {
  const name = text((await readJson(req)).name, 'Nombre del grupo', 40)
  const n = await env.DB.prepare('SELECT COUNT(*) n FROM members WHERE user_id = ?').bind(user.id).first<{ n: number }>()
  if (n!.n >= MAX_FAMILIES) throw new HttpError(409, `Puedes estar en ${MAX_FAMILIES} grupos como máximo.`)
  const id = crypto.randomUUID(), now = Date.now()
  await env.DB.batch([
    env.DB.prepare('INSERT INTO families (id, name, created_at) VALUES (?,?,?)').bind(id, name, now),
    env.DB.prepare("INSERT INTO members (family_id, user_id, role, joined_at) VALUES (?,?,'admin',?)").bind(id, user.id, now),
  ])
  return json({ id }, 201)
}

export async function renameFamily(req: Request, env: Env, familyId: string): Promise<Response> {
  const name = text((await readJson(req)).name, 'Nombre del grupo', 40)
  await env.DB.prepare('UPDATE families SET name = ?, rev = rev + 1 WHERE id = ?').bind(name, familyId).run()
  return json({ ok: true })
}
export async function deleteFamily(env: Env, familyId: string): Promise<Response> {
  await env.DB.prepare('DELETE FROM families WHERE id = ?').bind(familyId).run()
  return reply(null, 204)
}
export async function removeMember(env: Env, familyId: string, targetId: string): Promise<Response> {
  await env.DB.batch(leaveStatements(env, targetId, familyId))
  return reply(null, 204)
}

export async function createInvite(env: Env, familyId: string, user: User): Promise<Response> {
  const now = Date.now(), token = randomToken(), expiresAt = now + INVITE_MS
  const res = await env.DB.prepare(`INSERT INTO invites (id, family_id, token_hash, created_by, expires_at, max_uses)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE (SELECT COUNT(*) FROM invites WHERE family_id = ?2 AND expires_at > ?7) < ?8`)
    .bind(crypto.randomUUID(), familyId, await sha256(token), user.id, expiresAt, MAX_MEMBERS, now, MAX_INVITES).run()
  if (!res.meta.changes) throw new HttpError(409, 'Hay demasiadas invitaciones abiertas. Anula alguna.')
  return json({ token, expiresAt }, 201)
}
export async function listInvites(env: Env, familyId: string): Promise<Response> {
  const { results } = await env.DB.prepare('SELECT id, expires_at AS expiresAt, uses FROM invites WHERE family_id = ? AND expires_at > ? ORDER BY expires_at DESC').bind(familyId, Date.now()).all()
  return json({ invites: results })
}
export async function revokeInvite(env: Env, familyId: string, id: string): Promise<Response> {
  const r = await env.DB.prepare('DELETE FROM invites WHERE id = ? AND family_id = ?').bind(id, familyId).run()
  if (!r.meta.changes) throw new HttpError(404, 'No existe.')
  return reply(null, 204)
}

async function findInvite(req: Request, env: Env) {
  const { token } = await readJson(req)
  if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) throw gone()
  const row = await env.DB.prepare(`SELECT i.id, i.family_id AS familyId, f.name, u.name AS by FROM invites i
    JOIN families f ON f.id = i.family_id JOIN users u ON u.id = i.created_by
    WHERE i.token_hash = ? AND i.expires_at > ? AND i.uses < i.max_uses`).bind(await sha256(token), Date.now())
    .first<{ id: string; familyId: string; name: string; by: string }>()
  if (!row) throw gone()
  return row
}
export async function lookInvite(req: Request, env: Env): Promise<Response> {
  const i = await findInvite(req, env)
  return json({ name: i.name, by: i.by })
}
export async function acceptInvite(req: Request, env: Env, user: User): Promise<Response> {
  const i = await findInvite(req, env)
  const already = await env.DB.prepare('SELECT 1 FROM members WHERE family_id = ? AND user_id = ?').bind(i.familyId, user.id).first()
  if (already) return json({ id: i.familyId })
  const now = Date.now()
  const [joined] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO members (family_id, user_id, role, joined_at) SELECT family_id, ?2, 'member', ?3 FROM invites
      WHERE id = ?1 AND expires_at > ?3 AND uses < max_uses
      AND (SELECT COUNT(*) FROM members m WHERE m.family_id = invites.family_id) < ?4
      AND (SELECT COUNT(*) FROM members m WHERE m.user_id = ?2) < ?5
      ON CONFLICT DO NOTHING`).bind(i.id, user.id, now, MAX_MEMBERS, MAX_FAMILIES),
    env.DB.prepare('UPDATE invites SET uses = uses + 1 WHERE id = ?1 AND EXISTS (SELECT 1 FROM members WHERE family_id = invites.family_id AND user_id = ?2)').bind(i.id, user.id),
    bump(env, i.familyId),
  ])
  if (!joined.meta.changes) throw new HttpError(409, 'El grupo está completo o ya estás en demasiados grupos.')
  return json({ id: i.familyId })
}
