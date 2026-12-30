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
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 7])
const look = async (who, f, id) => { const m = (await who.call('GET', `f/${f}/state`)).data.members.find(m => m.id === id); return [m.name, m.emoji, m.photoId] }
test('profile: nickname, emoji and photo reach the group, one takes the place of the other', async () => {
  const { a, b, f } = await setup(), seen = () => look(b, f, a.id)
  assert.deepEqual(await seen(), ['Marta', '', null])
  const rev = (await b.call('GET', `f/${f}/state`)).data.rev
  assert.equal((await a.call('PATCH', `f/${f}/profile`, { name: 'La Jefa 👑', emoji: '👩‍🍳' })).status, 200)
  assert.deepEqual(await seen(), ['La Jefa 👑', '👩‍🍳', null])
  assert.ok((await b.call('GET', `f/${f}/state`)).data.rev > rev)
  const p1 = (await a.call('PUT', `f/${f}/profile/photo`, JPG)).data.id, p2 = (await a.call('PUT', `f/${f}/profile/photo`, JPG)).data.id
  assert.deepEqual(await seen(), ['La Jefa 👑', '', p2])
  assert.equal((await b.call('GET', `f/${f}/faces/${p1}`)).status, 404)
  const r = await b.call('GET', `f/${f}/faces/${p2}`)
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg'); assert.match(r.headers.get('cache-control'), /private/)
  await a.call('PATCH', `f/${f}/profile`, { name: 'Marta B' })
  assert.deepEqual(await seen(), ['Marta B', '', p2], 'the name alone does not touch the photo')
  await a.call('PATCH', `f/${f}/profile`, { emoji: '' })
  assert.deepEqual(await seen(), ['Marta B', '', null])
  assert.equal((await b.call('GET', `f/${f}/faces/${p2}`)).status, 404)
})
test('profile: each group has its own, and the invitation is signed with the one of its group', async () => {
  const { a, b, out, f, inv } = await setup(), g = (await a.call('POST', 'families', { name: 'Piso' })).data.id
  await a.call('PATCH', `f/${f}/profile`, { name: 'Mamá', emoji: '🐻' }); const id = (await a.call('PUT', `f/${g}/profile/photo`, JPG)).data.id
  assert.deepEqual(await look(b, f, a.id), ['Mamá', '🐻', null])
  assert.deepEqual(await look(a, g, a.id), ['Marta', '', id])
  assert.equal((await b.call('GET', `f/${f}/faces/${id}`)).status, 404, 'the photo of one group does not open from another')
  assert.equal((await out.call('POST', 'invites/look', { token: inv.token })).data.by, 'Mamá')
})
test('profile: only one real emoji, only real and small photos', async () => {
  const { a, out, f } = await setup()
  for (const emoji of ['a', '🍕🍕', '<b>', 5, null, '1']) assert.equal((await a.call('PATCH', `f/${f}/profile`, { emoji })).status, 400, String(emoji))
  assert.equal((await a.call('PATCH', `f/${f}/profile`, {})).status, 400)
  assert.equal((await a.call('PUT', `f/${f}/profile/photo`, new TextEncoder().encode('<svg onload=alert(1)>'))).status, 415)
  const big = new Uint8Array(100_001); big.set(JPG); assert.equal((await a.call('PUT', `f/${f}/profile/photo`, big)).status, 413)
  assert.equal((await out.call('PATCH', `f/${f}/profile`, { name: 'X' })).status, 404)
  assert.equal((await out.call('PUT', `f/${f}/profile/photo`, JPG)).status, 404)
})
test('profile: outsiders never see a photo, and it is deleted on leaving the group or the account', async () => {
  const { a, b, out, f } = await setup(), id = (await a.call('PUT', `f/${f}/profile/photo`, JPG)).data.id
  assert.equal((await out.call('GET', `f/${f}/faces/${id}`)).status, 404)
  await b.call('PUT', `f/${f}/profile/photo`, JPG)
  await b.call('DELETE', `f/${f}/members/${b.id}`)
  assert.equal(await db.prepare('SELECT 1 FROM profiles WHERE user_id = ?').bind(b.id).first(), null)
  await a.call('DELETE', 'me')
  assert.equal(await db.prepare('SELECT 1 FROM profiles WHERE user_id = ?').bind(a.id).first(), null)
})
test('the admin changes how someone looks, only in that group, and it stays', async () => {
  const { a, b, out, f, inv } = await setup(), g = (await b.call('POST', 'families', { name: 'De Ana' })).data.id
  await b.call('PATCH', `f/${f}/profile`, { name: 'Feo' }); await b.call('PATCH', `f/${g}/profile`, { name: 'Feo' })
  const p1 = (await b.call('PUT', `f/${f}/profile/photo`, JPG)).data.id
  assert.equal((await a.call('PUT', `f/${f}/members/${b.id}`, { name: 'Ana', face: '' })).status, 200)
  assert.deepEqual(await look(a, f, b.id), ['Ana', '', null])
  assert.equal((await a.call('GET', `f/${f}/faces/${p1}`)).status, 404)
  assert.equal((await b.call('GET', `f/${f}/faces/${p1}`)).status, 200, 'the owner still sees it')
  assert.deepEqual((await b.call('GET', `f/${f}/state`)).data.members.find(m => m.id === b.id).own, { name: 'Feo', emoji: '', photoId: p1 })
  assert.equal((await look(b, g, b.id))[0], 'Feo')
  await b.call('PATCH', `f/${f}/profile`, { name: 'Más feo', emoji: '💩' })
  assert.deepEqual(await look(a, f, b.id), ['Ana', '', null])
  await b.call('DELETE', `f/${f}/members/${b.id}`); await b.call('POST', 'invites/accept', { token: inv.token })
  assert.equal((await look(a, f, b.id))[0], 'Ana', 'leaving and coming back does not undo it')
  await out.call('POST', 'invites/accept', { token: inv.token })
  const m = (await out.call('GET', `f/${f}/state`)).data.members.find(m => m.id === b.id); assert.ok(!('setName' in m) && !('own' in m))
  await b.call('PATCH', `f/${f}/profile`, { name: 'Anita' }); await a.call('PUT', `f/${f}/members/${b.id}`, { name: null, face: null })
  assert.deepEqual(await look(a, f, b.id), ['Anita', '', null])
})
test('only the admin changes how others look, and only people of the group', async () => {
  const { a, b, out, f } = await setup(), body = { name: 'X', face: '' }
  for (const id of [a.id, b.id]) assert.equal((await b.call('PUT', `f/${f}/members/${id}`, body)).status, 403)
  assert.equal((await out.call('PUT', `f/${f}/members/${b.id}`, body)).status, 404)
  assert.equal((await a.call('PUT', `f/${f}/members/${out.id}`, body)).status, 404)
  for (const bad of [{ name: '', face: null }, { name: 'X' }, { name: null, face: 'hola' }]) assert.equal((await a.call('PUT', `f/${f}/members/${b.id}`, bad)).status, 400)
})
