# Lista de la compra

Lista compartida por grupos, con historial para no volver a escribir lo mismo, fotos, precios y dónde está cada cosa en cada súper.

- `src/`: servidor (Cloudflare Workers con su propia base de datos SQLite). `public/`: la app, sin compilar.
- `npm run dev`: abrir en local. `npm test`: pruebas. `npm run check`: tipos.
- Se publica solo al importar el repositorio en Cloudflare con el nombre `shopping-list`. Las tablas y el catálogo se crean al abrir la app por primera vez.

Los productos de Mercadona vienen de [datania/mercadona-catalog](https://github.com/datania/mercadona-catalog) (MIT). Las fotos y las marcas son de sus dueños. Proyecto sin relación con ningún supermercado.
