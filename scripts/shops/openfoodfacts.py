"""Reads the products of Open Food Facts sold in Spain (names, brands, shops) into FOLDER/off/es.jsonl, without downloading the whole 8 GB file.
Usage: openfoodfacts.py FOLDER. Needs: pip install pyarrow requests. It takes some minutes and can be started again: it goes on where it was."""
import io, json, os, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
import pyarrow.parquet as pq, requests
URL = 'https://huggingface.co/datasets/openfoodfacts/product-database/resolve/main/food.parquet'
OUT = sys.argv[1] + '/off'; os.makedirs(OUT, exist_ok=True)
web = requests.Session()
SIZE = int(web.get(URL, headers={'Range': 'bytes=0-0'}, timeout=60).headers['Content-Range'].split('/')[1])

class Remote(io.RawIOBase):
    """A file on the web, read by pieces."""
    at = 0
    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.at
    def seek(self, n, whence=0): self.at = [0, self.at, SIZE][whence] + n; return self.at
    def read(self, n=-1):
        n = SIZE - self.at if n < 0 else n
        if not n: return b''
        for k in range(15):
            wait = 2 * k
            try:
                r = web.get(URL, headers={'Range': f'bytes={self.at}-{self.at + n - 1}'}, timeout=60)
                if r.status_code == 206: self.at += len(r.content); return r.content
                if r.status_code == 429: wait = max(wait, int(r.headers.get('Retry-After') or 0))
            except requests.RequestException: pass
            time.sleep(wait)
        raise IOError('Hugging Face does not answer. Try again later.')
    def readinto(self, b): d = self.read(len(b)); b[:len(d)] = d; return len(d)

meta, local = pq.ParquetFile(Remote()).metadata, threading.local()
def group(i):
    if not hasattr(local, 'f'): local.f = pq.ParquetFile(Remote(), metadata=meta)
    where = local.f.read_row_group(i, columns=['countries_tags', 'stores_tags']).to_pylist()
    spain = [k for k, r in enumerate(where) if 'en:spain' in (r['countries_tags'] or [])]
    if not spain: return []
    rows = local.f.read_row_group(i, columns=['code', 'product_name', 'brands', 'quantity', 'categories_tags', 'images', 'unique_scans_n', 'obsolete', 'lang']).to_pylist()
    front = lambda r: [(x['key'], x['rev']) for x in r['images'] or [] if x['key'].startswith('front')]
    return [rows[k] | {'stores': where[k]['stores_tags'] or [], 'images': front(rows[k])} for k in spain]
done = {int(x) for x in open(f'{OUT}/done')} if os.path.exists(f'{OUT}/done') else set()
todo = [i for i in range(meta.num_row_groups) if i not in done]
with open(f'{OUT}/es.jsonl', 'a') as out, open(f'{OUT}/done', 'a') as log, ThreadPoolExecutor(4) as pool:
    for i, rows in zip(todo, pool.map(group, todo)):
        out.writelines(json.dumps(r, ensure_ascii=False) + '\n' for r in rows); out.flush()
        log.write(f'{i}\n'); log.flush()
