import type { Store } from './store'

export interface Limiter { limit(o: { key: string }): Promise<{ success: boolean }> }
export interface Result<T> { results: T[]; meta: { changes: number } }
export interface Statement {
  bind(...values: (string | number | null | ArrayBuffer)[]): Statement
  first<T = Record<string, unknown>>(): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<Result<T>>
  run(): Promise<Result<unknown>>
}
/** The few database calls the app uses. batch() applies everything or nothing. */
export interface Db { prepare(sql: string): Statement; batch<T = any>(list: Statement[]): Promise<Result<T>[]> }
export interface Env { DB: Db; AUTH_LIMIT: Limiter; USER_LIMIT: Limiter; GOOGLE_CLIENT_ID: string }
/** What Cloudflare hands to the Worker. AUTH_PER_MINUTE is only set in tests. */
export interface Bindings { STORE: DurableObjectNamespace<Store>; ASSETS: Fetcher; GOOGLE_CLIENT_ID: string; AUTH_PER_MINUTE?: string }
export interface User { id: string; name: string }

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

const HEADERS = {
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
  'cross-origin-resource-policy': 'same-origin',
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
}

export function reply(body: BodyInit | null, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { ...HEADERS, ...headers } })
}
export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return reply(JSON.stringify(data), status, { 'content-type': 'application/json; charset=utf-8', ...headers })
}

/**
 * Reads a body without ever keeping more than `max` bytes. A body slightly too big is read to its end and
 * thrown away, because answering halfway makes the connection fail instead of showing the error.
 */
export async function readBytes(req: Request, max: number): Promise<Uint8Array> {
  if (Number(req.headers.get('content-length') ?? 0) > 2_000_000) throw new HttpError(413, 'Es demasiado grande.')
  const parts: Uint8Array[] = []
  let size = 0
  if (req.body) {
    const reader = req.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 2_000_000) { await reader.cancel(); break }
      if (size > max) parts.length = 0
      else parts.push(value)
    }
  }
  if (size > max) throw new HttpError(413, 'Es demasiado grande.')
  const out = new Uint8Array(size)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.byteLength }
  return out
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  if (!/^application\/json\b/i.test(req.headers.get('content-type') ?? '')) throw new HttpError(415, 'Formato no admitido.')
  let data: unknown
  const bytes = await readBytes(req, 16_384)
  try { data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) } catch { throw new HttpError(400, 'Petición no válida.') }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new HttpError(400, 'Petición no válida.')
  return data as Record<string, unknown>
}

function sniff(b: Uint8Array): string | null {
  const s = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n))
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (s(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png'
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'image/webp'
  return null
}
/** Reads an uploaded photo. What it is comes from its bytes, never from what the browser says. */
export async function readPhoto(req: Request, max: number): Promise<{ bytes: Uint8Array; mime: string }> {
  const bytes = await readBytes(req, max), mime = sniff(bytes)
  if (!mime) throw new HttpError(415, 'La foto tiene que ser JPG, PNG o WebP.')
  return { bytes, mime }
}
export function photoReply(p: { mime: string; data: ArrayBuffer }): Response {
  return reply(new Uint8Array(p.data), 200, { 'content-type': p.mime, 'content-disposition': 'inline; filename="foto"', 'cache-control': 'private, max-age=86400' })
}

/** Cleans user text: no control, zero-width or direction-changing characters; single spaces. */
export function text(value: unknown, label: string, max: number, required = true): string {
  if (value === undefined || value === null) value = ''
  if (typeof value !== 'string') throw new HttpError(400, `${label}: valor no válido.`)
  const clean = value.normalize('NFC').replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ')
    .replace(/[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '').trim()
  if (required && !clean) throw new HttpError(400, `${label}: no puede estar vacío.`)
  if ([...clean].length > max) throw new HttpError(400, `${label}: máximo ${max} caracteres.`)
  return clean
}
export function integer(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new HttpError(400, `${label}: valor no válido.`)
  return value
}
export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

export function randomToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
}
export async function sha256(s: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('')
}
export async function throttle(limiter: Limiter, key: string): Promise<void> {
  if (!(await limiter.limit({ key })).success) throw new HttpError(429, 'Demasiados intentos. Espera un minuto.')
}
