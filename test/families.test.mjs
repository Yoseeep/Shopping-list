import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { person, start } from './helpers.mjs'
const { mf, db } = await start()
after(() => mf.dispose())
let n = 0
const setup = async () => {
  const k = ++n, a = await person(mf, `a${k}`, 'Marta'), b = await person(mf, `b${k}`, 'Ana'), out = await person(mf, `o${k}`, 'Otro')
  const f = (await a.call('POST', 'families', { name: 'Casa' })).data.id
  const inv = (await a.call('POST', `f/${f}/invites`)).data
  assert.equal((await b.call('POST', 'invites/accept', { token: inv.token })).status, 200)
  return { a, b, out, f, inv }
}
test('invite shows the group, joins as member, twice is harmless', async () => {
  const { b, f, inv, out } = await setup()
  assert.deepEqual((await out.call('POST', 'invites/look', { token: inv.token })).data, { name: 'Casa', by: 'Marta' })
  await b.call('POST', 'invites/accept', { token: inv.token })
  assert.deepEqual((await b.call('GET', 'me')).data.families, [{ id: f, name: 'Casa', role: 'member' }])
  assert.ok(!(await db.prepare('SELECT * FROM invites').all()).results.some(i => JSON.stringify(i).includes(inv.token)))
})
test('expired, revoked, used-up and invented invites fail', async () => {
  const { a, f, out, inv } = await setup(), row = (await a.call('GET', `f/${f}/invites`)).data.invites[0]
  await db.prepare('UPDATE invites SET uses = max_uses WHERE id = ?').bind(row.id).run()
  assert.equal((await out.call('POST', 'invites/accept', { token: inv.token })).status, 410)
  await db.prepare('UPDATE invites SET uses = 0, expires_at = 1 WHERE id = ?').bind(row.id).run()
  assert.equal((await out.call('POST', 'invites/accept', { token: inv.token })).status, 410)
  const i2 = (await a.call('POST', `f/${f}/invites`)).data, r2 = (await a.call('GET', `f/${f}/invites`)).data.invites[0]
  assert.equal((await a.call('DELETE', `f/${f}/invites/${r2.id}`)).status, 204)
  for (const token of [i2.token, 'x'.repeat(43), '', null, "' OR 1=1 --"]) assert.equal((await out.call('POST', 'invites/accept', { token })).status, 410)
})
test('outsiders see 404 and members cannot administer', async () => {
  const { a, b, out, f } = await setup()
  for (const [m, p, body] of [['GET', 'state'], ['POST', 'items', { name: 'x' }], ['GET', 'invites'], ['POST', 'invites'], ['PATCH', '', { name: 'x' }], ['DELETE', ''], ['DELETE', `members/${a.id}`], ['POST', 'photos', new Uint8Array(3)]])
    assert.equal((await out.call(m, `f/${f}${p && '/' + p}`, body)).status, 404, m + p)
  for (const [m, p, body] of [['GET', 'invites'], ['POST', 'invites'], ['PATCH', '', { name: 'x' }], ['DELETE', ''], ['DELETE', `members/${a.id}`]])
    assert.equal((await b.call(m, `f/${f}${p && '/' + p}`, body)).status, 403, m + p)
})
test('removed member loses access at once', async () => {
  const { a, b, f } = await setup()
  await b.call('POST', `f/${f}/items`, { name: 'Pan' })
  assert.equal((await a.call('DELETE', `f/${f}/members/${b.id}`)).status, 204)
  assert.equal((await b.call('GET', `f/${f}/state`)).status, 404)
  assert.equal((await a.call('GET', `f/${f}/state`)).data.items.length, 0)
})
test('admin leaving hands over; last one leaving deletes the group', async () => {
  const { a, b, f } = await setup()
  await a.call('DELETE', `f/${f}/members/${a.id}`)
  assert.equal((await b.call('GET', `f/${f}/state`)).data.role, 'admin')
  await b.call('DELETE', `f/${f}/members/${b.id}`)
  assert.equal(await db.prepare('SELECT 1 FROM families WHERE id = ?').bind(f).first(), null)
})
test('deleting the account removes the person and keeps the group', async () => {
  const { a, b, f } = await setup(), solo = (await a.call('POST', 'families', { name: 'Solo' })).data.id
  await a.call('POST', `f/${f}/items`, { name: 'Leche' })
  assert.equal((await a.call('DELETE', 'me')).status, 204)
  assert.equal(await db.prepare('SELECT 1 FROM families WHERE id = ?').bind(solo).first(), null)
  assert.equal(await db.prepare('SELECT 1 FROM users WHERE id = ?').bind(a.id).first(), null)
  const s = (await b.call('GET', `f/${f}/state`)).data
  assert.equal(s.role, 'admin'); assert.equal(s.products.length, 1); assert.equal(s.items.length, 0)
})
test('group limit', async () => {
  const p = await person(mf, 'lim', 'L'); let r
  for (let i = 0; i < 11; i++) r = await p.call('POST', 'families', { name: 'g' + i })
  assert.equal(r.status, 409)
})
