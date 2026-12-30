import { build } from 'esbuild'
import { Miniflare, Response as MfResponse } from 'miniflare4'

export const ORIGIN = 'https://lista.test', CLIENT = 'test-client.apps.googleusercontent.com'
const enc = new TextEncoder()
const b64 = b => Buffer.from(b).toString('base64url')
const rsa = () => crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
const good = await rsa(), evil = await rsa()
const jwk = { ...(await crypto.subtle.exportKey('jwk', good.publicKey)), kid: 'k1' }
export const upstream = {}

export async function start({ authLimit = 100000 } = {}) {
  const out = await build({ entryPoints: ['test/entry.ts'], bundle: true, external: ['cloudflare:workers'], loader: { '.sql': 'text', '.txt': 'text' }, format: 'esm', write: false })
  const mf = new Miniflare({
    modules: true, script: out.outputFiles[0].text, compatibilityDate: '2026-07-01',
    durableObjects: { STORE: { className: 'Store', useSQLite: true } }, bindings: { GOOGLE_CLIENT_ID: CLIENT, AUTH_PER_MINUTE: String(authLimit) },
    serviceBindings: { ASSETS: () => new MfResponse('asset') },
    outboundService: req => {
      if (req.url === 'https://www.googleapis.com/oauth2/v3/certs') return MfResponse.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=3600' } })
      const u = upstream[new URL(req.url).pathname.split('/main/')[1]]
      return u ? new MfResponse(u) : new MfResponse('no', { status: 404 })
    },
  })
  const sql = async (q, v) => (await mf.dispatchFetch(ORIGIN + '/api/__sql', { method: 'POST', body: JSON.stringify([q, v]) })).json()
  const stmt = (q, v = []) => ({ bind: (...b) => stmt(q, b), run: () => sql(q, v), all: async () => ({ results: await sql(q, v) }), first: async () => (await sql(q, v))[0] ?? null })
  const db = { prepare: q => stmt(q) }
  return { mf, db }
}

export async function idToken(claims = {}, { key = good, head = {} } = {}) {
  const now = Math.floor(Date.now() / 1000)
  const h = b64(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT', ...head }))
  const p = b64(JSON.stringify({ iss: 'https://accounts.google.com', aud: CLIENT, sub: '1', given_name: 'Marta', iat: now, exp: now + 3600, ...claims }))
  return `${h}.${p}.${b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key.privateKey, enc.encode(`${h}.${p}`)))}`
}
export const evilKey = evil

export class Client {
  jar = {}
  constructor(mf) { this.mf = mf }
  async call(method, path, body, headers = {}) {
    const raw = body instanceof Uint8Array
    const res = await this.mf.dispatchFetch(ORIGIN + '/api/' + path, {
      method, body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
      headers: { origin: ORIGIN, cookie: Object.entries(this.jar).map(e => e.join('=')).join('; '), ...(body && !raw ? { 'content-type': 'application/json' } : {}), ...headers },
    })
    for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); v ? this.jar[k] = v : delete this.jar[k] }
    const t = await res.text()
    let data; try { data = JSON.parse(t) } catch { data = t }
    return { status: res.status, data, headers: res.headers }
  }
  async login(claims = {}, opts) {
    const s = await this.call('POST', 'auth/start', {})
    return this.call('POST', 'auth/google', { credential: await idToken({ nonce: s.data.nonce, ...claims }, opts) })
  }
}
export async function person(mf, sub, name) { const c = new Client(mf); await c.login({ sub, given_name: name }); c.id = (await c.call('GET', 'me')).data.user.id; return c }
