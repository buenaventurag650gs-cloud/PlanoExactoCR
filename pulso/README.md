# PULSO (by PlanoExacto)

Plataforma de conteo vehicular (TPD — tránsito promedio diario) a partir de video de
dron, procesado con YOLO. Worker aparte del público (`planoexactocr`) y del municipal
(`muni`): mismo repositorio, mismo dominio `planoexactocr.com`, sin cuentas ni pagos
todavía.

## Estructura (puntos + mediciones)

- **Punto de medición** = una ubicación fija (una intersección, un tramo de vía). Vive
  en `datos/puntos/<id>.json`: ubicación, cantón/distrito, tipo de vía, y la lista de
  **mediciones** que se le han hecho.
- **Medición** = un vuelo/muestra puntual: fecha, hora, duración, conteos por categoría,
  velocidades, dinámica de flujos (A→B / B→A), conflictos detectados y la curva horaria
  usada para expandir esa muestra a TPD.
- `datos/indice.json` — resumen liviano de todos los puntos (para la portada y el mapa),
  se recalcula cada vez que se agrega o actualiza un punto.

Agregar un vuelo nuevo es: (1) si es un punto que ya existe, agregar un objeto nuevo al
array `mediciones` de su archivo; (2) si es un punto nuevo, crear su archivo en
`datos/puntos/` y agregarlo a `datos/indice.json`. No hace falta tocar el HTML.

## Páginas

- `index.html` — portada: mapa (Leaflet + OpenStreetMap) y lista de todos los puntos,
  con su TPDA estimado y un estado de cobertura horaria (Preliminar / Aceptable /
  Sólido, según cuántas de las 14 franjas de 6am–8pm ya tienen una medición real).
- `reporte.html?id=<id>` — el reporte de un punto: lee `datos/puntos/<id>.json` y arma
  encabezado, TPD/TPDA, composición vehicular, velocidad, dinámica de flujos y
  conflictos, curva horaria (marcando qué horas ya están medidas) y supuestos. Exporta
  a PDF (diálogo de impresión) y a Excel (`vendor/xlsx.full.min.js`, librería SheetJS
  vendorizada, Apache-2.0 — sin backend ni llamada externa).
- `comun.js` — funciones compartidas por ambas páginas (diagramas SVG, estado de
  cobertura horaria, export a Excel).
- `estilos.css` — estilos compartidos.

## Qué falta (siguientes fases)

- Reemplazar el diagrama esquemático de flujos por el trazado real de la vía una vez
  que se pueda extraer geometría real (captura de satélite o Overpass Turbo).
- Un punto de entrada para subir video/resultados sin pasar por un commit manual —
  tiene sentido el día que alguien más que el propio usuario necesite subir datos.
- Si hay reportes de varios clientes con acceso restringido, vendrá cuenta/login y
  guardado en D1/R2 — mismo patrón que `planoexactocr` (ver su `wrangler.toml`).

## Publicación en Cloudflare

- `wrangler.toml`: Worker `pulso` (el nombre debe coincidir con el del proyecto creado
  en el dashboard), ruta `pulso.planoexactocr.com`, publica esta carpeta como archivos
  estáticos (lo listado en `.assetsignore` no se publica). Sin `main` ni bindings: es
  un Worker 100% de archivos estáticos.
- Conectado como proyecto de **Workers Builds** en el dashboard de Cloudflare, con
  **directorio raíz `pulso/`** — publica solo con cada push a `main` que toque esta
  carpeta.
