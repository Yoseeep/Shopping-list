import a from '../data/a.txt'
import c from '../data/c.txt'
import f from '../data/f.txt'
import j from '../data/j.txt'
import l from '../data/l.txt'
import m from '../data/m.txt'
import { HttpError, reply } from './http'

/** Shops other than Mercadona, by the letter that starts the ids of their products. scripts/shops writes these files. */
const FILES: Record<string, string> = { a, c, f, j, l, m }
const NAMES: Record<string, string> = { a: 'Aldi', c: 'Carrefour', f: 'Cash Fresh', j: 'El Jamón', l: 'Lidl', m: 'MAS' }

export const CATALOG_ID = /^([acfjlm]:\d{1,14}|[\d.]{0,12})$/
export const shopOf = (catalogId: string) => NAMES[catalogId.split(':')[0]] ?? 'Mercadona'

export function getShop(req: Request, letter: string): Response {
  if (!Object.hasOwn(FILES, letter)) throw new HttpError(404, 'No existe.')
  const file = FILES[letter], etag = `W/"${letter}${/^\{"at":(\d+)/.exec(file)?.[1]}"`
  const headers = { etag, 'cache-control': 'private, max-age=43200' }
  if (req.headers.get('if-none-match') === etag) return reply(null, 304, headers)
  return reply(file, 200, { ...headers, 'content-type': 'application/json; charset=utf-8' })
}
