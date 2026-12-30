import { Env, HttpError, User, json, randomToken, readJson, reply, sha256, text } from './http'

const DAY = 86_400_000
const SESSION_DAYS = 30
const SID = '__Host-sid'
const NONCE = '__Host-nonce'
const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs'

type Jwk = JsonWebKey & { kid: string }
let keys: { list: Jwk[]; until: number; fetchedAt: number } | null = null

const cookie = (name: string, value: string, maxAge: number) =>
  `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`

function readCookie(req: Request, name: string): string {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=')
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim()
  }
  return ''
}

const b64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

async function googleKey(kid: string): Promise<Jwk | undefined> {
  const now = Date.now()
  const known = keys?.list.find(k => k.kid === kid)
  if (known && keys!.until > now) return known
  // An unknown kid may mean rotated keys, but never refetch more than once a minute for it.
  if (keys && keys.until > now && now - keys.fetchedAt < 60_000) return undefined
  const res = await fetch(JWKS_URL)
  if (!res.ok) throw new HttpError(503, 'Google no responde. Prueba otra vez.')
  const age = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 3600)
  keys = { list: ((await res.json()) as { keys: Jwk[] }).keys, until: now + age * 1000, fetchedAt: now }
  return keys.list.find(k => k.kid === kid)
}

export async function verifyGoogle(credential: string, clientId: string, nonce: string): Promise<{ sub: string; name: string }> {
  const fail = new HttpError(401, 'No se ha podido comprobar tu cuenta de Google.')
  try {
    const parts = credential.split('.')
    if (parts.length !== 3 || !clientId || !nonce) throw fail
    const decode = (s: string) => JSON.parse(new TextDecoder().decode(b64(s)))
    const head = decode(parts[0]), body = decode(parts[1])
    if (head.alg !== 'RS256' || typeof head.kid !== 'string') throw fail
    const jwk = await googleKey(head.kid)
    if (!jwk || jwk.kty !== 'RSA') throw fail
    const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`))
    const now = Date.now() / 1000
    if (!ok || body.aud !== clientId || body.nonce !== nonce) throw fail
    if (body.iss !== 'https://accounts.google.com' && body.iss !== 'accounts.google.com') throw fail
    if (typeof body.exp !== 'number' || body.exp < now || typeof body.iat !== 'number' || body.iat > now + 300) throw fail
    if (typeof body.sub !== 'string' || !body.sub) throw fail
    return { sub: body.sub, name: String(body.given_name || body.name || '') }
  } catch (e) {
    if (e instanceof HttpError) throw e
    throw fail
  }
}

export async function startLogin(env: Env): Promise<Response> {
  const nonce = randomToken()
  return json({ nonce, clientId: env.GOOGLE_CLIENT_ID }, 200, { 'set-cookie': cookie(NONCE, nonce, 3600) })
}

export async function login(req: Request, env: Env): Promise<Response> {
  const { credential } = await readJson(req)
  const who = await verifyGoogle(typeof credential === 'string' ? credential : '', env.GOOGLE_CLIENT_ID, readCookie(req, NONCE))
  let name = 'Sin nombre'
  try { name = text([...who.name].slice(0, 30).join(''), 'Nombre', 30) } catch { /* keep the default */ }
  const now = Date.now(), token = randomToken()
  await env.DB.prepare('INSERT INTO users (id, google_sub, name, created_at) VALUES (?,?,?,?) ON CONFLICT(google_sub) DO NOTHING')
    .bind(crypto.randomUUID(), who.sub, name, now).run()
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) SELECT ?, id, ? FROM users WHERE google_sub = ?')
    .bind(await sha256(token), now + SESSION_DAYS * DAY, who.sub).run()
  const res = json({ ok: true })
  res.headers.append('set-cookie', cookie(SID, token, SESSION_DAYS * 86_400))
  res.headers.append('set-cookie', cookie(NONCE, '', 0))
  return res
}

export async function requireUser(req: Request, env: Env): Promise<User> {
  const token = readCookie(req, SID)
  const row = token && await env.DB.prepare(
    'SELECT u.id, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
  ).bind(await sha256(token), Date.now()).first<User>()
  if (!row) throw new HttpError(401, 'Tienes que entrar en tu cuenta.')
  return row
}

export async function logout(req: Request, env: Env, user: User): Promise<Response> {
  const { all } = await readJson(req)
  if (all === true) await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run()
  else await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(readCookie(req, SID))).run()
  return signedOut()
}
export const signedOut = () => reply(null, 204, { 'set-cookie': cookie(SID, '', 0), 'clear-site-data': '"cache", "storage"' })
