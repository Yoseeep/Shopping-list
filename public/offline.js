// What the phone keeps to use the list without coverage: only what is left to buy, never the history nor the catalogue.
const VERSION = 1

/** The part of the group's state worth keeping, with the catalogue rows of its products. Ticks not sent yet stay too. */
export function pack(state, user, fam, { byId, sectionOf, dates }, pending) {
  const waiting = new Set(pending.filter(p => p.f === fam.id).map(p => p.id))
  const items = state.items.filter(i => !i.doneAt || waiting.has(i.id)), used = new Set(items.map(i => i.productId))
  const products = state.products.filter(p => used.has(p.id)), ids = [...new Set(products.map(p => p.catalogId).filter(id => byId.has(id)))]
  return {
    v: VERSION, user: { id: user.id, name: user.name }, f: fam.id,
    state: { name: state.name, role: state.role, members: state.members, products, prices: state.prices.filter(p => used.has(p.productId)), items },
    rows: ids.map(id => byId.get(id)), sections: ids.filter(id => sectionOf.has(id)).map(id => [id, sectionOf.get(id)]), dates: [...dates],
  }
}
/** Reads what pack() wrote; null when there is nothing usable. Revision 0 makes the next answer of the server count. */
export function unpack(kept) {
  if (kept?.v !== VERSION || !kept.user?.id || !kept.f || !kept.state?.items) return null
  const { user, f, state, rows, sections, dates } = kept
  return { user, fam: { id: f, name: state.name, role: state.role }, state: { ...state, rev: 0 }, rows, sections, dates }
}
/** Notes a tick (or its undoing) to be sent later. Only the last one of each item matters. */
export const mark = (pending, f, id, done, at) => [...pending.filter(p => p.id !== id), { f, id, done, at }]
/** The items as they will be once the pending ticks are sent. */
export function overlay(items, pending, f) {
  const last = new Map(pending.filter(p => p.f === f).map(p => [p.id, p]))
  return items.map(i => { const p = last.get(i.id); return p ? { ...i, doneAt: p.done ? i.doneAt ?? p.at : null } : i })
}
