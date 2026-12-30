"""Reads the public product pages of Aldi, Lidl and El Jamón into a folder, slowly and only where their robots.txt allows it.
Usage: read.py aldi|lidl|jamon FOLDER. It can be stopped and started again: it goes on where it was. build.py uses the result."""
import re, json, subprocess, html, os, sys, time, gzip
from concurrent.futures import ThreadPoolExecutor
POSTCODE = '41001'  # El Jamón's prices depend on it. This one is the centre of Seville.
WHAT, OUT = sys.argv[1], sys.argv[2]
os.makedirs(f'{OUT}/jam', exist_ok=True)
# El Jamón's server leaves out a certificate of its chain, so it is added here. The check itself stays on.
CA = f'{OUT}/ca.pem'
with open(CA, 'w') as f:
    f.write(open(os.environ.get('CURL_CA_BUNDLE') or '/etc/ssl/certs/ca-certificates.crt').read() + '\n')
    f.write(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sectigo-ev-r36.pem')).read())

def get(url, *more, small=False):
    for k in range(4):
        r = subprocess.run(['curl', '-sSfL', '--compressed', '-m', '40', '--cacert', CA, '-A', 'Mozilla/5.0 (compatible; lista-compra)', *more, url], capture_output=True)
        if r.returncode == 0 and (small or len(r.stdout) > 500): return r.stdout
        if b' 404' in r.stderr or b' 410' in r.stderr: return b''
        time.sleep(3 + 5 * k)
    raise IOError(f'{url}: {r.stderr.decode()[:200]}')
text = lambda b: b.decode('utf-8', 'ignore')
flat = lambda s: html.unescape(re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', s))).strip()

def product(url):
    time.sleep(.5)
    h, o = text(get(url)), {'url': url}
    for m in re.findall(r'<script[^>]*ld\+json[^>]*>(.*?)</script>', h, re.S):
        try: d = json.loads(m)
        except ValueError: continue
        d = d[0] if isinstance(d, list) and d else d
        if not isinstance(d, dict): continue
        if d.get('@type') == 'BreadcrumbList': o['cat'] = [x['item']['name'] for x in d['itemListElement'] if isinstance(x.get('item'), dict)][2:-1]
        if d.get('@type') == 'Product':
            offer = d.get('offers') or {}; offer = offer[0] if isinstance(offer, list) else offer
            o.update(name=d['name'], sku=d.get('sku'), brand=(d.get('brand') or {}).get('name'), price=offer.get('price'), desc=(d.get('description') or '')[:500])
    m = re.search(r'tag__marker--salesunit"[^>]*>([^<]*)<', h); o['unit'] = html.unescape(m[1]) if m else ''
    m = re.search(r'"categoryPrimary":"([^"]*)"', h); o['food'] = m[1] if m else ''
    return o
def products(name, urls):
    f = f'{OUT}/{name}.jsonl'; done = {json.loads(l)['url'] for l in open(f)} if os.path.exists(f) else set()
    with ThreadPoolExecutor(5) as ex, open(f, 'a') as out:
        for o in ex.map(product, [u for u in dict.fromkeys(urls) if u not in done]): out.write(json.dumps(o, ensure_ascii=False) + '\n'); out.flush()

SITE, X = 'https://www.supermercadoseljamon.com', '_ProductosFoodPortlet_WAR_comerzziaportletsfood_'
def jamon():
    tops = sorted(set(re.findall(r'href="(/categorias/[^"/]+/\d\d)"', text(get(f'{SITE}/categorias/lacteos/03')))))
    names = {p: n.strip() for t in tops for p, n in re.findall(f'href="{SITE}' + r'(/categorias/[^"?]+/\d{4})"[^>]*>\s*([^<]*)', html.unescape(text(get(SITE + t))))}
    json.dump(names, open(f'{OUT}/jam/names.js', 'w'), ensure_ascii=False)
    def items(h):
        one = lambda p, a: (lambda m: flat(m[1]) if m else '')(re.search(p, a, re.S))
        return [dict(id=re.match(r'\d+', a)[0], name=one(r'<p class="nombre">(.*?)</p>', a), brand=one(r'<p class="marca">(.*?)</p>', a), price=one(r'<p class="precio[^"]*">(.*?)</p>', a)) for a in re.split(r'id="[^"]*__articulo_', h)[1:]]
    def category(p):
        f = f'{OUT}/jam/{p.strip("/").replace("/", "_")}.json'; jar = ['-b', f + '.jar', '-c', f + '.jar']
        if os.path.exists(f): return
        get(SITE + p, *jar); get(f'{SITE}/delegate/seleccionarCodPostalAjaxServletFood?accion=enviarCodPostal&cp={POSTCODE}&locale=es', *jar, small=True)
        h = text(get(SITE + p, *jar)); m = re.search(r'([\d.]+) Artículos?', h); n = int(m[1].replace('.', '')) if m else 0
        found, filters = items(h), re.search(r'name="filters" value="([^"]*)"', h)
        for k in range(2, (n + 19) // 20 + 1):
            time.sleep(.4)
            q = f'p_p_id=ProductosFoodPortlet_WAR_comerzziaportletsfood&p_p_lifecycle=1&p_p_state=normal&p_p_mode=view&p_p_col_id=column-2&p_p_col_count=1&{X}accion=buscar&{X}operacion=paginar&{X}pagina={k}'
            found += items(text(get(f'{SITE}{p}?{q}', *jar, '--data-urlencode', 'filters=' + html.unescape(filters[1]), '--data', 'modoCuadricula=cuadriculaP&idPortlet=')))
        json.dump(dict(path=p, n=n, items=found), open(f, 'w'), ensure_ascii=False)
    with ThreadPoolExecutor(5) as ex: list(ex.map(category, names))

if WHAT == 'jamon': jamon()
elif WHAT == 'aldi': products('aldi', [u for u in re.findall(r'<loc>([^<]+)', text(get('https://www.aldi.es/sitemaps/.aldi-nord-sitemap-products.xml'))) if not re.search('/(can|bal)/', u)])
elif WHAT == 'lidl':  # ids that start with 10 or 11 are what the shops sell; the rest is the online bazaar
    products('lidl', re.findall(r'<loc>([^<]+/p1[01]\d{6})<', text(gzip.decompress(get('https://www.lidl.es/p/export/ES/es/product_sitemap.xml.gz')))))
