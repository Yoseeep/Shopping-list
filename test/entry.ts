// Tests only: the published app starts at src/index.ts, which has no /api/__sql.
import app from '../src/index'
import { Store as Real } from '../src/store'
import type { Bindings } from '../src/http'
export class Store extends Real { sql(q: string, v: any[]) { return this.ctx.storage.sql.exec(q, ...v).toArray() } }
export default {
  async fetch(req: Request, env: any) {
    if (new URL(req.url).pathname !== '/api/__sql') return app.fetch(req as any, env as Bindings)
    const [q, v] = await req.json<[string, any[]]>()
    return Response.json(await env.STORE.getByName('main').sql(q, v))
  },
  scheduled: app.scheduled,
}
