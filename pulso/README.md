# PULSO (by PlanoExacto)

Reporte de conteo vehicular (TPD — tránsito promedio diario) a partir de video de dron,
procesado con YOLO. Worker aparte del público (`planoexactocr`) y del municipal (`muni`):
mismo repositorio, mismo dominio `planoexactocr.com`, sin cuentas ni pagos todavía.

## Qué es hoy

- `index.html`: el reporte en sí — encabezado con ubicación (coordenadas extraídas del
  log de vuelo), TPD/TPDA estimado, composición vehicular, velocidad promedio por
  categoría, dinámica de flujos y conflictos (diagrama esquemático en SVG), curva horaria
  de expansión y sección de supuestos/limitaciones. Exporta a PDF con el diálogo de
  impresión del navegador (sin backend).
- Sin Worker script ni API: por ahora es un sitio 100% estático (los `[assets]` de
  `wrangler.toml` lo sirven directo, sin `main`). El procesamiento de video (YOLO,
  tracking, calibración, expansión a TPD) corre aparte, en una máquina con GPU — no en
  Cloudflare — y el resultado (este HTML) se sube ya armado.

## Pendiente (siguientes fases)

- Un punto de entrada para subir el video o los resultados y que el reporte se genere
  solo (hoy se arma el HTML a mano por corrida).
- Exportar también a Excel/CSV con los números crudos.
- Reemplazar el mapa estático y el diagrama esquemático de flujos por trazado real de
  la vía una vez que se pueda extraer geometría de OSM/satélite por punto medido.
- Si más adelante hay reportes de varios clientes, vendrá cuenta/login y guardado en
  D1/R2 — mismo patrón que `planoexactocr` (ver su `wrangler.toml`).

## Publicación en Cloudflare

- `wrangler.toml`: Worker `planoexacto-pulso`, ruta `pulso.planoexactocr.com`, publica
  esta carpeta como archivos estáticos (lo listado en `.assetsignore` no se publica).
- Igual que con `muni`, hace falta un **proyecto de Workers Builds aparte** en el
  dashboard de Cloudflare apuntando a este repo con **directorio raíz `pulso/`** —
  Cloudflare no lo detecta solo por existir la carpeta. Una vez conectado, publica solo
  con cada envío a `main`.
