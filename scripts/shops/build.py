"""Turns what the other scripts in this folder have read into data/<shop>.txt, the files the app serves.
Same shape as the Mercadona catalogue: sections with their categories, how many products each has, and the rows."""
import json, glob, html, re, time, unicodedata, collections, sys
# build.py FOLDER data [prices]. With «prices» it renews only what has prices: Aldi, El Jamón and the prices of Lidl.
IN, OUT, ONLY_PRICES = sys.argv[1], sys.argv[2], 'prices' in sys.argv[3:]
lines = lambda f: [json.loads(l) for l in open(f'{IN}/{f}')]
plain = lambda s: ''.join(c for c in unicodedata.normalize('NFD', s.lower()) if unicodedata.category(c) != 'Mn')
def tidy(s, n):
    s = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', html.unescape(html.unescape(s or '')))).strip(' .,-')
    return s if len(s) <= n else s[:n].rsplit(' ', 1)[0]
cap = lambda s: s[:1].upper() + s[1:]
def brand(b):
    b = html.unescape(b or '').replace('®', '').replace('™', '').strip()
    return ' '.join(w if len(w) < 3 and i else w.capitalize() for i, w in enumerate(b.split())) if b.isupper() else b
def named(name, b):
    b = brand(b)
    return tidy(name if not b or plain(b) in plain(name) else f'{name} {b}', 80)
def write(shop, letter, items, least=0):
    """items: (section, category, id, name, cents or None, format)"""
    tree, rows, seen = {}, collections.OrderedDict(), set()
    for sec, cat, i, name, cents, fmt in items:
        twin = (plain(name), plain(fmt))
        if not name or i in seen or twin in seen: continue
        seen |= {i, twin}; rows.setdefault((sec, cat), []).append([f'{letter}:{i}', cap(name), cents, tidy(fmt, 60), ''])
    total = sum(map(len, rows.values()))
    if total < least: raise SystemExit(f'{shop}: only {total} products, expected at least {least}. The old file stays.')
    ids = {k: f'{letter}{n}' for n, k in enumerate(rows)}
    for (sec, cat) in rows: tree.setdefault(sec, []).append([ids[sec, cat], cat])
    for k in rows: rows[k].sort(key=lambda r: plain(r[1]))
    all_rows = [r for k in rows for r in rows[k]]
    json.dump({'at': int(time.time() * 1000), 'shop': shop, 'tree': list(tree.items()), 'counts': [[ids[k], len(v)] for k, v in rows.items()], 'rows': all_rows},
              open(f'{OUT}/{letter}.txt', 'w'), ensure_ascii=False, separators=(',', ':'))
    print(shop, len(all_rows), 'con precio', sum(r[2] is not None for r in all_rows), {s: sum(len(rows[k]) for k in rows if k[0] == s) for s in tree})

SECTIONS = [  # for shops with no sections of their own: name, words in the name, tags of Open Food Facts
    ('Bebé y mascotas', r'\b(gatos?|perros?|bebe|panal|potito|papilla)', 'baby|pet-food|infant'),
    ('Limpieza y hogar', r'\b(detergente|suavizante|lejia|lavavajillas|limpia|papel (de|hig)|bolsas? (de )?basura|servilleta|ambientador|friega|estropajo|bayeta)', '-'),
    ('Cuidado personal', r'\b(champu|gel\b|jabon|desodorante|dentifric|crema (facial|solar|de manos)|colonia|mascarilla|spray|compresa|toallita)', '-'),
    ('Bebidas', r'\b(zumo|nectar|refresco|cola\b|tonica|gaseosa|agua (mineral|con gas)|cerveza|vino|cava|sidra|sangria|smoothie|isotonic|licor|ginebra|whisky|vodka)', '^(waters|sodas|juices|fruit-juices|juices-and-nectars|alcoholic-beverages|beers|wines|non-alcoholic|carbonated-drinks|energy-drinks|fruit-based-beverages)'),
    ('Café e infusiones', r'\b(cafe|capsulas|infusion|te (verde|negro|rojo)|manzanilla|poleo|cacao (soluble|instant|en polvo))', '^(coffees|teas|hot-beverages|herbal-teas|cocoa-and-chocolate-powders|instant-beverages)'),
    ('Congelados', r'\b(congelad|helado|sorbete|polos?\b)', '^(frozen|ice-cream)'),
    ('Lácteos y huevos', r'\b(leche\b|yogur|kefir|bifidus|natillas?|flan|cuajada|mantequilla|margarina|nata\b|huevos?\b|bebida de (soja|avena|almendra|arroz|coco))', '^(yogurts|milks|butters|eggs|creams|milk-substitutes|dairy-desserts|plant-based-milk|fermented-dairy-desserts|chicken-eggs|margarines)'),
    ('Quesos', r'\b(queso|mozzarella|gouda|cheddar|parmesano|burrata|feta\b)', '^cheeses'),
    ('Conservas y encurtidos', r'\b(en conserva|al natural|en aceite|escabeche|aceitunas?|pepinillos?|encurtid|berberechos|tomate (frito|triturado|entero))', '^(canned|pickles|plant-based-pickles|olives|tomato-sauces|olive-tree-products)'),
    ('Carne y charcutería', r'\b(jamon|chorizo|salchich|pavo|pollo|ternera|cerdo|lomo|fuet|mortadela|hamburguesa|bacon|pate\b|carne|longaniza|morcilla|sobrasada)', '^(meats|prepared-meats|hams|poultries|sausages|meats-and-their-products)'),
    ('Pescado y marisco', r'\b(salmon|atun|merluza|bacalao|gambas?|langostin|surimi|sardin|anchoa|boqueron|mejillon|pulpo|calamar|sepia)', '^(seafood|fishes)'),
    ('Fruta y verdura', r'\b(ensalada|lechuga|rucula|espinacas?|brotes|zanahorias?|manzanas?|platanos?|naranjas?|limon(es)?|aguacate|champinon|tomates?|pimientos?|cebollas?)', '^(fresh-vegetables|fresh-fruits|fruits$|vegetables$|fresh-plant)'),
    ('Pan y bollería', r'\b(pan\b|panecillos?|barra|baguette|croissant|magdalenas?|bizcocho|tostadas?|picos|tortillas? de (trigo|maiz)|donuts?|gofres?|brioche|napolitana)', '^(breads|cakes|viennoiseries|pastries|rusks|flatbreads)'),
    ('Galletas y cereales', r'\b(galletas?|cookies?|cereales|muesli|copos|avena|barritas?|granola|barquillo)', '^(biscuits|breakfast-cereals|cereal-bars|bars|cereal-flakes)'),
    ('Chocolate y dulces', r'\b(chocolate|bombon|turron|caramelos?|gominolas?|mermelada|miel\b|azucar|crema de (cacao|avellana)|polvoron|mazapan)', '^(chocolates|candies|confectioneries|sweet-spreads|jams|honeys|turron|christmas|sugars|sweeteners|desserts)'),
    ('Aperitivos', r'\b(patatas fritas|nachos|snacks?|cacahuetes?|almendras?|nuece?z?s?\b|pistachos?|anacardos?|pipas|palomitas|frutos secos|gusanitos|hummus|guacamole)', '^(chips-and-fries|crisps|nuts|salty-snacks|popcorn|hummus|appetizers)'),
    ('Aceite, salsas y especias', r'\b(aceite|vinagre|sal\b|salsa|ketchup|mayonesa|mahonesa|mostaza|pimenton|pimienta|oregano|especias?|curry|canela|ajo molido)', '^(olive-oils|vegetable-oils|sauces|condiments|spices|vinegars|fats|dips|salts)'),
    ('Pasta, arroz y legumbres', r'\b(pasta|espagueti|macarron|fideos?|arroz|lentejas?|garbanzos?|alubias?|judias|quinoa|cuscus|harina|tallarin)', '^(pastas|rices|legumes|pulses|cereal-grains|flours|noodles)'),
    ('Platos preparados', r'\b(pizza|lasana|croquetas?|sopa|caldo|crema de|pure|gazpacho|salmorejo|tortilla|empanad|paella|canelones)', '^(meals|soups|pizzas|broths|sandwiches|plant-based-meals)'),
]
SECTIONS = [(n, re.compile(w), None if t == '-' else re.compile(t)) for n, w, t in SECTIONS]
def section(name, tags=()):
    n = plain(name); tags = [t[3:] for t in tags if t.startswith('en:')]
    hits = [(m.start(), s) for s, w, _ in SECTIONS if (m := w.search(n))]
    if hits: return min(hits, key=lambda h: h[0])[1]
    for s, _, t in SECTIONS:
        if t and any(t.search(x) for x in tags): return s
    return 'Otros'

def aldi():
    for x in lines('aldi.jsonl'):
        cat = x.get('cat') or []
        if not x.get('name') or not cat or cat[0] in ('Juguetes', 'Bazar', 'Marcas'): continue
        u = re.sub(r'\s*(/ ?)?unidad$', '', x['unit'].strip()); u = 'a granel, precio por kg' if 'granel' in u else re.sub(r'^pack de (\d+) ?x ?', r'Pack \1 × ', u)
        if re.fullmatch(r'[\d.,]*', u): u = ''
        yield cat[0], (cat[1:] or cat)[0], x['sku'], named(x['name'], x['brand']), round(x['price'] * 100) if x['price'] else None, cap(u)
def euros(s): return [round(float(v.replace('.', '').replace(',', '.')) * 100) for v in re.findall(r'[\d.]+,\d\d', s)]
TOP = {'01': 'Despensa', '02': 'Desayuno y dulces', '03': 'Lácteos', '04': 'Frescos', '05': 'Congelados', '06': 'Bebidas', '07': 'Bebés', '08': 'Perfumería e higiene', '09': 'Droguería y limpieza', '10': 'Mascotas', '11': 'Hogar'}
def jamon_raw():
    names = json.load(open(f'{IN}/jam/names.js'))
    for f in sorted(glob.glob(f'{IN}/jam/*.json'), key=lambda f: f[-9:]):
        d = json.load(open(f))
        for x in d['items']:
            name, _, size = x['name'].rpartition(', ')
            if not name or not re.search(r'\d|^kg$', size): name, size = x['name'], ''
            size = 'precio por kg' if size == 'kg' else re.sub(r'^pk-?(\d+)', r'Pack \1', re.sub(r'(\d)(g|kg|ml|l|cl|ud|lav)\b', r'\1 \2', size))
            yield TOP[d['path'][-4:-2]], names[d['path']], x, name, size
def jamon():
    for sec, cat, x, name, size in jamon_raw():
        b = re.sub(r'^IFA ', '', x['brand'])
        yield sec, cat, x['id'], named(cap(name), b), (euros(x['price']) or [None])[-1], size

off = {}
if not ONLY_PRICES:
    for x in lines('off/es.jsonl'): off[x['code']] = x
def spanish(x):
    n = {y['lang']: y['text'] for y in x['product_name'] or []}
    return n.get('es') or (n.get('main') if x['lang'] == 'es' else '')
def size(q):
    q = tidy(q, 40)
    if not re.search(r'\d ?[a-zA-Z]', q or ''): return ''
    return re.sub(r'(?i)(\d)\s*(gramos|grs?|g)\b\.?', r'\1 g', re.sub(r'(?i)(\d)\s*(ml|cl|l|kg)\b', lambda m: f'{m[1]} {m[2].lower()}', q))
def openfood(test):
    for c, x in sorted(off.items(), key=lambda kv: -(kv[1]['unique_scans_n'] or 0)):
        if x['obsolete'] or not test([s.lower() for s in x['stores']], plain(x['brands'] or '')): continue
        name = tidy(spanish(x), 80)
        if len(name) < 3 or not re.search('[a-zA-Z]{3}', name) or not c.isdigit() or len(c) > 14: continue
        if name.isupper(): name = name.capitalize()
        s = section(name, x['categories_tags'] or [])
        brands = (x['brands'] or '').split(',')
        if any('france' in plain(b) for b in brands): continue
        yield s, s, c, named(name, next(('Carrefour' if 'comerciales' in plain(b) else b for b in brands if 'carrefour' in plain(b)), brands[0])), None, size(x['quantity'])
def lidl():
    out = []
    for x in lines('lidl.jsonl'):
        if not x.get('name') or x['food'] == 'NonFood' or re.search(r'(?i)peluche|semillas:|planta|sustrato|bulbos|ramo|toalla |calcet', x['name']): continue
        s = section(x['name'])
        if x['food'] == 'P+F' and s == 'Otros': continue
        m = re.search(r'(?<![\d,.])(\d+ ?[x×] ?)?\d+([.,]\d+)? ?(g|kg|ml|l|cl)\b', x['desc'])
        out.append((s, s, x['sku'], named(x['name'], x['brand']), round(x['price'] * 100) if x['price'] else None, m.group(0) if m else ''))
    return out + list(openfood(lambda st, b: any(re.match(r'lidl', s) for s in st) or 'lidl' in b))
def mas():
    # MAS closes its website to automatic reading. These carry the IFA brands, which MAS sells, so they are likely but not certain to be there.
    out = [(sec, cat, x['id'], named(cap(name), re.sub('^IFA ', '', x['brand'])), None, sz) for sec, cat, x, name, sz in jamon_raw() if x['brand'].startswith('IFA')]
    more = list(openfood(lambda st, b: re.search(r'\b(eliges|ifa sabe|ifa unnia)\b', b) or st and any(s in ('mas', 'supermercado-mas', 'supermercados-mas', 'supermercados mas') for s in st)))
    return [(section(o[3]) if o[2] else o[0],) * 2 + o[2:] for o in out] + more
old = lambda l: len(json.load(open(f'{OUT}/{l}.txt'))['rows']) * 7 // 10 if ONLY_PRICES else 0  # a website that changed must not empty the app
write('Aldi', 'a', aldi(), old('a')); write('El Jamón', 'j', jamon(), old('j'))
if ONLY_PRICES:
    d, new = json.load(open(f'{OUT}/l.txt')), {f"l:{x['sku']}": round(x['price'] * 100) if x['price'] else None for x in lines('lidl.jsonl') if x.get('name')}
    if len(new) < 400: raise SystemExit('Lidl: too few products. The old file stays.')
    for r in d['rows']: r[2] = new.get(r[0])
    d['at'] = int(time.time() * 1000); json.dump(d, open(f'{OUT}/l.txt', 'w'), ensure_ascii=False, separators=(',', ':'))
else:
    write('Carrefour', 'c', openfood(lambda st, b: 'carrefour' in b or any(s.startswith('carrefour') for s in st)))
    write('Lidl', 'l', lidl()); write('MAS', 'm', mas())
