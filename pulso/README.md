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
  conflictos (sobre el trazado real de la vía, ver abajo), curva horaria (marcando qué
  horas ya están medidas) y supuestos. Exporta a PDF (diálogo de impresión, con el mapa
  y los diagramas incluidos) y a Excel (`vendor/xlsx.full.min.js`, SheetJS vendorizado,
  Apache-2.0 — sin backend ni llamada externa).
- `comun.js` — funciones compartidas por ambas páginas: diagrama isométrico sobre
  geometría real, diagrama esquemático (respaldo), estado de cobertura horaria,
  export a Excel.
- `estilos.css` — estilos compartidos.

### Diagrama isométrico de dinámica de flujos (geometría real)

`reporte.html` le pide a **Overpass API** (directo desde el navegador de quien visita
la página — no desde este servidor, que no tiene esa salida de red) los edificios y
calles reales alrededor del punto (radio ~70 m), y dibuja — en el mismo estilo
isométrico que ya usaba el diagrama esquemático, con SVG nativo, sin librerías de
mapas — los edificios extruidos (altura real si OSM la trae, si no un supuesto de
~2 niveles), las calles, y encima la dinámica de flujos medida: sentido A→B/B→A
(grosor = volumen, flechas = sentido), el conflicto peatón-vehículo en su posición
real a lo largo de la vía, y una brújula que marca el norte geográfico tal como cae
en esa proyección. Todo recortado a una viñeta circular. El resultado crudo de
Overpass se guarda en `localStorage` del visitante por 30 días para no repetir la
consulta en cada visita.

Si Overpass no responde (lento, sin vía mapeada cerca, zona sin edificios digitalizados
en OSM, etc.), el reporte cae automáticamente al diagrama esquemático (vía genérica)
como respaldo — nunca se cae la página entera por esto. Dos cosas siguen siendo
provisionales: la correspondencia A/B ↔ extremos reales de la vía (se toma la vía más
cercana a las coordenadas medidas, sin confirmar con nombre de calle o foto satelital),
y la orientación del video del dron respecto al norte que marca la brújula del diagrama
(no hay todavía una referencia en terreno que la confirme).

## Qué falta (siguientes fases)

- Confirmar el nombre real de la calle (o una captura satelital) para que A/B deje de
  ser provisional y pase a ser una dirección real (ej. "hacia Sabana" / "hacia Rohrmoser").
- Una vez que el trazado de Overpass esté confirmado para un punto, guardarlo dentro de
  su propio JSON (en vez de depender de que cada visitante lo vuelva a pedir) — eso
  también habilita la idea de más adelante: un mapa de la portada con los trazados de
  **todos** los puntos juntos, para ver patrones de uso del espacio vial entre
  intersecciones distintas.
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
