# Lista de la compra

Lista compartida por grupos, con historial para no volver a escribir lo mismo, fotos, precios y dónde está cada cosa en cada súper.

- `src/`: servidor (Cloudflare Workers con su propia base de datos SQLite). `public/`: la app, sin compilar.
- `npm run dev`: abrir en local. `npm test`: pruebas. `npm run check`: tipos.
- Se publica solo al importar el repositorio en Cloudflare con el nombre `shopping-list`. Las tablas y el catálogo se crean al abrir la app por primera vez.
- Sin cobertura se abre, enseña lo que falta por comprar y deja marcarlo. `public/sw.js` guarda los archivos de la app (si `app.js` importa uno nuevo, hay que añadirlo a `FILES`) y `public/offline.js`, la lista y lo marcado sin enviar. `node scripts/offline-check.mjs` lo prueba cortando la conexión.
- La lista sale en el orden en que se recorre la tienda (`public/aisles.js`): manda la sección del catálogo y, sin ella, las palabras del nombre. En los ajustes cada persona puede elegir otro orden, que se guarda en su móvil.
- En cada grupo, cada persona tiene su apodo y su foto, dibujo o inicial (tabla `profiles`). Quien administra puede poner otro nombre u otro dibujo a alguien (tabla `overrides`): vale solo en su grupo y manda sobre lo que esa persona ponga después.
- Se instala desde el navegador (`public/manifest.webmanifest` y los `icon-*.png`, hechos a partir de `icon.svg`). El aviso «Instalar» sale en el móvil al entrar y también está en los ajustes del grupo.

Los productos de Mercadona vienen de [datania/mercadona-catalog](https://github.com/datania/mercadona-catalog) (MIT). Las fotos y las marcas son de sus dueños. Proyecto sin relación con ningún supermercado.

Los demás súpers están en `data/` (`a` Aldi, `j` El Jamón, `l` Lidl, `c` Carrefour, `m` MAS, `f` Cash Fresh). `scripts/shops/read.py` lee las webs de Aldi, Lidl y El Jamón, que lo permiten en su robots.txt, y `build.py` escribe los archivos. GitHub los renueva cada lunes (`.github/workflows/precios.yml`). El código postal de los precios de El Jamón se cambia en `POSTCODE`, en `read.py`. Carrefour, MAS, Cash Fresh y parte de Lidl salen de [Open Food Facts](https://es.openfoodfacts.org) (licencia [ODbL](https://opendatacommons.org/licenses/odbl/1-0/)), sin precio. MAS y Cash Fresh, del mismo grupo, llevan sobre todo la marca Eliges, con los nombres que lee de El Jamón. Las fotos de estos súpers son las de Open Food Facts ([CC BY-SA](https://creativecommons.org/licenses/by-sa/3.0/deed.es)): por código de barras o, si no lo hay, del producto con la misma marca, cantidad y nombre. Van en la última columna de cada fila; vaciarla la quita de toda la app. No se copian las de las webs de los súpers: sin foto, `public/draw.js` hace un dibujo a partir del nombre.
