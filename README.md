# Lista de la compra

Lista compartida por grupos, con historial para no volver a escribir lo mismo, fotos, precios y dónde está cada cosa en cada súper.

- `src/`: servidor (Cloudflare Workers + D1). `public/`: la app, sin compilar.
- `npm run dev`: abrir en local. `npm test`: pruebas. `npm run check`: tipos.
- `npm run deploy`: publicar. Necesita el ID de D1 y el ID de cliente de Google en `wrangler.jsonc`. Ninguno de los dos es secreto.

Los productos de Mercadona vienen de [datania/mercadona-catalog](https://github.com/datania/mercadona-catalog) (MIT). Las fotos y las marcas son de sus dueños. Proyecto sin relación con ningún supermercado.
