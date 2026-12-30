import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Client, evilKey, idToken, person, start } from './helpers.mjs'
const { mf, db } = await start()
after(() => mf.dispose())
const now = () => Math.floor(Date.now() / 1000)

test('valid Google token signs in with a hardened cookie', async () => {
  const c = new Client(mf), r = await c.login()
  assert.equal(r.status, 200)
  const sid = r.headers.getSetCookie().find(x => x.startsWith('__Host-sid'))
  for (const f of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.ok(sid.includes(f))
  assert.equal((await c.call('GET', 'me')).data.user.name, 'Marta')
})
for (const [name, claims, opts] of [
  ['another app audience', { aud: 'otra' }], ['another issuer', { iss: 'https://evil.test' }],
  ['expired', { exp: now() - 5 }], ['no expiry', { exp: undefined }], ['wrong nonce', { nonce: 'x' }], ['no nonce', { nonce: undefined }],
  ['forged signature', {}, { key: evilKey }], ['alg none', {}, { head: { alg: 'none' } }], ['HS256', {}, { head: { alg: 'HS256' } }], ['unknown key', {}, { head: { kid: 'zz' } }],
]) test('rejects token: ' + name, async () => assert.equal((await new Client(mf).login(claims, opts)).status, 401))
test('rejects junk and a captured token replayed without its nonce', async () => {
  const c = new Client(mf)
  for (const credential of ['', 'a.b.c', null, 5, {}]) assert.equal((await c.call('POST', 'auth/google', { credential })).status, 401)
  assert.equal((await c.call('POST', 'auth/google', { credential: await idToken({ nonce: 'abc' }) })).status, 401)
})
test('other websites cannot act', async () => {
  const c = await person(mf, '9', 'Ana')
  for (const origin of ['https://evil.test', 'null', '']) assert.equal((await c.call('POST', 'families', { name: 'x' }, { origin })).status, 403)
  assert.equal((await c.call('GET', 'me', undefined, { 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await c.call('POST', 'families', { name: 'x' }, { 'content-type': 'text/plain' })).status, 415)
})
test('everything needs a session; logout and close-all end them', async () => {
  for (const p of ['me', 'catalog', 'f/x/state']) assert.equal((await new Client(mf).call('GET', p)).status, 401)
  const a = await person(mf, '7', 'Eva'), b = await person(mf, '7', 'Eva'), stolen = { ...a.jar }
  await a.call('POST', 'auth/logout', {}); a.jar = stolen
  assert.equal((await a.call('GET', 'me')).status, 401)
  const c = await person(mf, '7', 'Eva'); await c.call('POST', 'auth/logout', { all: true })
  assert.equal((await b.call('GET', 'me')).status, 401)
})
test('expired session fails; only hashes are stored', async () => {
  const c = await person(mf, '8', 'Luis')
  assert.equal(await db.prepare('SELECT 1 FROM sessions WHERE token_hash = ?').bind(c.jar['__Host-sid']).first(), null)
  await db.prepare('UPDATE sessions SET expires_at = 1').run()
  assert.equal((await c.call('GET', 'me')).status, 401)
})
test('sign-in attempts are limited', async () => {
  const s = await start({ authLimit: 5 }), c = new Client(s.mf); let last
  for (let i = 0; i < 7; i++) last = await c.call('POST', 'auth/start', {})
  assert.equal(last.status, 429); await s.mf.dispose()
})
