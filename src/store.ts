import { DurableObject } from 'cloudflare:workers'
import schema from '../migrations/0001_init.sql'
import seed from '../migrations/0002_catalog.sql'
import categories from '../migrations/0003_categories.sql'
import profiles from '../migrations/0004_profiles.sql'
import { api, cleanUp } from './api'
import { Bindings, Db, Env, Limiter, Result, Statement } from './http'

type Value = string | number | null | ArrayBuffer

class Prepared implements Statement {
  constructor(private sql: SqlStorage, private query: string, private values: Value[] = []) {}
  bind(...values: Value[]) { return new Prepared(this.sql, this.query, values) }
  now(): Result<any> {
    const results = this.sql.exec(this.query, ...this.values).toArray()
    return { results, meta: { changes: Number(this.sql.exec('SELECT changes() n').one().n) } }
  }
  async run() { return this.now() }
  async all() { return this.now() }
  async first() { return this.now().results[0] ?? null }
}

/** Counts per minute in memory. Every request goes through the one Store, so the count is exact. */
function limiter(limit: number): Limiter {
  let minute = 0, seen = new Map<string, number>()
  return {
    async limit({ key }) {
      const now = Math.floor(Date.now() / 60_000)
      if (now !== minute) { minute = now; seen = new Map() }
      const n = (seen.get(key) ?? 0) + 1
      seen.set(key, n)
      return { success: n <= limit }
    },
  }
}

/** The database and the API run together here. It creates its own tables, so publishing needs no other step. */
export class Store extends DurableObject<Bindings> {
  protected app: Env
  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env)
    const sql = ctx.storage.sql
    // The seed has one statement per line, run one by one: SQLite limits the length of each call.
    const steps = [[schema], seed.split('\n').filter(l => l.startsWith('INSERT')), [categories], [profiles]]
    ctx.storage.transactionSync(() => {
      sql.exec('CREATE TABLE IF NOT EXISTS applied (step INTEGER PRIMARY KEY)')
      const done = Number(sql.exec('SELECT COUNT(*) n FROM applied').one().n)
      steps.slice(done).forEach((s, i) => { for (const q of s) sql.exec(q); sql.exec('INSERT INTO applied VALUES (?)', done + i) })
    })
    const DB: Db = {
      prepare: q => new Prepared(sql, q),
      batch: async list => ctx.storage.transactionSync(() => list.map(s => (s as Prepared).now())),
    }
    this.app = { DB, AUTH_LIMIT: limiter(Number(env.AUTH_PER_MINUTE ?? 20)), USER_LIMIT: limiter(120), GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID }
  }
  async fetch(req: Request): Promise<Response> { return api(req, this.app) }
  async tick(): Promise<void> { await cleanUp(this.app) }
}
