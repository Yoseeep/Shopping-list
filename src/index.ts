import { Bindings } from './http'
export { Store } from './store'

export default {
  fetch(req, env) {
    return new URL(req.url).pathname.startsWith('/api/') ? env.STORE.getByName('main').fetch(req) : env.ASSETS.fetch(req)
  },
  async scheduled(_event, env) { await env.STORE.getByName('main').tick() },
} satisfies ExportedHandler<Bindings>
