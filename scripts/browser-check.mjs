// Local browser walk-through. Sessions are written straight into the LOCAL database; the app has no test login.
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import puppeteer from 'puppeteer-core'
const U = 'http://localhost:8799', log = (...a) => console.log(...a), wait = ms => new Promise(r => setTimeout(r, ms))
const sql = q => fetch(U + '/api/__sql', { method: 'POST', body: JSON.stringify([q, []]) })
const people = [['Marta', 'u1'], ['Ana <b>x</b>', 'u2']].map(([name, id]) => ({ name, id: id.padEnd(36, '0'), t: randomBytes(32).toString('base64url') }))
const srv = spawn('npx', ['wrangler', 'dev', 'test/entry.ts', '--port', '8799', '--var', 'GOOGLE_CLIENT_ID:test'], { stdio: 'pipe', detached: true })
for (let i = 0; i < 60; i++) { try { await fetch(U); break } catch { await wait(500) } }
await sql(`DELETE FROM families; DELETE FROM users; ` + people.map(p => `INSERT INTO users VALUES('${p.id}','g${p.id}','${p.name}',1); INSERT INTO sessions VALUES('${createHash('sha256').update(p.t).digest('hex')}','${p.id}',${Date.now() + 9e8});`).join(' '))
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }), problems = []
const open = async (p, dark) => {
  const c = await b.createBrowserContext(), g = await c.newPage()
  await g.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  if (dark) await g.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }])
  g.on('pageerror', e => problems.push('pageerror ' + e.message)); g.on('console', m => { if (m.type() === 'error' && !/ERR_|accounts.google|imgix/.test(m.text() + m.location().url)) problems.push(m.text()) })
  if (p) await c.setCookie({ name: '__Host-sid', value: p.t, domain: 'localhost', path: '/', secure: true, httpOnly: true, sameSite: 'Strict' })
  return g
}
const shot = (g, n) => g.screenshot({ path: `tmp/${n}.png` })
const tap = async (g, text, sel = 'button') => {
  const h = await g.waitForFunction((t, s) => [...document.querySelectorAll(s)].filter(x => x.offsetParent && !x.disabled).find(x => x.textContent.trim() === t || x.textContent.trim().startsWith(t)), { timeout: 5000 }, text, sel).catch(() => { throw Error('no encuentro: ' + text) })
  await h.asElement().evaluate(e => e.click()); await wait(350)
}
try {
  const l = await open(); await l.goto(U); await wait(1500); await shot(l, '1-login')
  const a = await open(people[0]); await a.goto(U); await tap(a, 'Continuar'); await tap(a, 'Crear mi grupo'); await a.type('#ask input', 'Casa'); await tap(a, 'Crear', '#ask button.btn:not(.plain)'); await wait(600); await shot(a, '2-empty')
  await a.evaluate(() => { Object.defineProperty(navigator, 'share', { value: d => { window.shared = d.url } , configurable: true }) })
  await a.click('#group'); await wait(400); await tap(a, 'Invitar a alguien'); await wait(500); await shot(a, '3-group')
  const link = await a.evaluate(() => window.shared); await a.evaluate(() => document.querySelector('#sheet .round').click()); await wait(300)
  const n = await open(people[1], true); await n.goto(link); await wait(700); log('token fuera de la URL:', n.url() === U + '/'); await tap(n, 'Continuar'); await wait(500); await tap(n, 'Unirme'); await wait(700)
  await tap(n, 'Añadir algo'); await n.type('#add input', 'champu'); await wait(300); await tap(n, 'Champú', '.card'); await n.evaluate(() => { const i = document.querySelector('#add input'); i.value = '' }); await n.type('#add input', '<img src=x onerror=alert(1)>'); await wait(200); await tap(n, 'Añadir «'); await tap(n, 'Listo')
  await tap(a, 'Añadir algo'); await a.type('#add input', 'leche entera'); await wait(400); await shot(a, '4-search');   const cell = () => a.$eval('.cell', c => c.className + ' ' + c.querySelector('.stepper').textContent)
  const press = async w => { await a.$eval(`.cell [id^=s-${w}]`, x => x.click()); await wait(500) }
  await press('more'); log('uno:', await cell()); await press('more'); log('dos:', await cell()); await shot(a, '4b-added'); await press('less'); await press('less'); log('quitado:', await cell(), '| historial:', await a.evaluate(() => document.querySelector('#results').textContent.includes('De vuestro historial')))
  await tap(a, 'Deshacer'); log('deshecho:', await cell()); await press('more')
  await a.evaluate(() => { document.querySelector('#add input').value = '' }); await a.type('#add input', 'Café de la tienda'); await tap(a, 'Añadir «'); await tap(a, 'Poner foto y precio'); await wait(300)
  await tap(a, '+ Lidl'); await a.type('#sheet .store input[inputmode=decimal]', '2,80'); await a.type('#sheet .store input', 'pasillo 3'); await tap(a, '+ MAS'); await wait(200)
  const f = await a.$('#sheet input[type=file]'); await f.uploadFile('tmp/1-login.png'); await wait(1200); await shot(a, '5-product'); await tap(a, 'Guardar'); await wait(500); await tap(a, 'Listo')
  await a.evaluate(() => dispatchEvent(new Event('focus'))); await wait(8500); await shot(a, '6-person')
  await a.click('#edit'); await wait(200); await shot(a, '6b-edit'); await a.click('#edit'); await tap(a, 'Por súper'); await tap(a, 'Lidl', '.chips button'); log('en Lidl:', await a.$$eval('main section:first-of-type .item', x => x.length)); await shot(a, '7-store')
  await tap(a, 'Por persona'); await a.evaluate(() => document.querySelector('.tick').click()); await wait(500); await shot(a, '8-bought'); await tap(a, 'Deshacer'); await wait(500)
  log('comprado tras deshacer:', await a.$$eval('.item.done', x => x.length))
  await tap(a, 'Añadir algo'); await wait(1200); await shot(a, '9-history')
  log('secciones:', await a.$$eval('.aisle', x => x.length)); const t0 = Date.now(); await a.evaluate(() => [...document.querySelectorAll('.aisle')].find(x => x.textContent.includes('Fruta y verdura')).click()); await wait(1500); await shot(a, '9b-aisle')
  await tap(a, 'Verdura', '#results .chips button'); await a.$eval('.cell [id^=s-more]', x => x.click()); await wait(1000); await shot(a, '9c-part')
  log('en verdura:', await a.$$eval('.cell', x => x.length), 'primera:', await a.$eval('.cell .stepper', x => x.textContent), 'chip:', await a.$eval('#results [aria-pressed=true]', x => x.textContent))
  await a.$eval('.cell [id^=s-less]', x => x.click()); await wait(500); await a.click('#back'); await wait(500); log('vuelta:', await a.$$eval('.aisle', x => x.length), 'secciones'); await tap(a, 'Listo')
  await wait(8000); await shot(n, '10-dark'); await tap(n, 'Por súper'); await tap(n, 'Mercadona', '.chips button'); await shot(n, '11-dark-store')
  log('ancho extra:', await a.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'img inyectada:', await a.$$eval('img[src="x"]', x => x.length))
  await a.click('#group'); await wait(400); await tap(a, 'Muy grande', '.size button'); await a.$eval('.size', x => x.scrollIntoView({ block: 'center' })); await wait(200); await shot(a, '13-size'); await a.$eval('#sheet .round', x => x.click()); await wait(300); await shot(a, '14-xl')
  await a.click('#edit'); await wait(200); await shot(a, '15-xl-edit'); await a.click('#edit'); await tap(a, 'Añadir algo'); await wait(900); await shot(a, '16-xl-add'); await a.type('#add input', 'yogur'); await wait(900); await shot(a, '17-xl-search'); await tap(a, 'Listo')
  await tap(a, 'Por súper'); await wait(300); await shot(a, '18-xl-store'); await a.setViewport({ width: 320, height: 640, deviceScaleFactor: 2 }); await wait(300); await shot(a, '19-xl-320')
  log('letra grande, ancho extra:', await a.evaluate(() => document.documentElement.scrollWidth - innerWidth)); await a.reload(); await wait(900); log('se recuerda:', await a.evaluate(() => document.documentElement.dataset.text))
  await a.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 }); await a.click('#group'); await wait(400); await tap(a, 'Estilo Apple', '.size button'); await tap(a, 'Normal', '.size button'); await a.$eval('#sheet .round', x => x.click()); await wait(200); await a.click('#tab-person'); await wait(200); await shot(a, '20-apple')
  await a.$eval('.tick', x => x.click()); await wait(500); await tap(a, 'Deshacer'); await a.reload(); await wait(900); log('tema recordado:', await a.evaluate(() => document.documentElement.dataset.theme), 'barra:', await a.$$eval('.dock .tabs', x => x.length)); await a.click('#group'); await wait(400); await tap(a, 'Morado', '.size button'); await wait(100); log('vuelve al morado:', await a.$$eval('.stick', x => x.length)); await a.$eval('#sheet .round', x => x.click())
  await a.click('#group'); await wait(300); await tap(a, 'Estilo Apple', '.size button'); await tap(a, 'Salir de la cuenta'); await wait(900); log('tras salir:', await a.evaluate(() => [document.documentElement.dataset.theme, localStorage.getItem('theme')].join())); await shot(a, '21-login-apple')
  const w = await open(); await w.setViewport({ width: 390, height: 844 }); await w.goto(U + '/privacidad'); await shot(w, '12-privacy')
} catch (e) { log('FALLO', e.message); for (const [i, p] of (await b.pages()).entries()) await shot(p, 'fail' + i) } finally {
  log('errores:', problems); await b.close(); process.kill(-srv.pid)
}
