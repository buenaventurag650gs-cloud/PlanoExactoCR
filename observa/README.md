# OBSERVA (by PlanoExacto)

Observatorio de **actividad y costo real de construcción por cantón**. Worker aparte
del público (`planoexactocr`), del municipal (`muni`) y de PULSO VIAL (`pulso`): mismo
repositorio, mismo dominio `planoexactocr.com`. Plan completo en el Claude Doc
"OBSERVA.planoexactocr.com — Estructura de desarrollo".

No usa precios de remate ni de venta como insumo de ningún indicador. Responde dos
preguntas, nunca cuánto vale una propiedad: qué tanto se está construyendo de verdad, y
cuánto cuesta ese metro cuadrado. La pregunta de qué se puede construir ahí la resuelve
el atlas (Calibrador-PR + catastro) — OBSERVA no la repite.

## Estructura

- `index.html` + `app.js` + `estilos.css` — el mapa: coroplético de los 84 cantones,
  con un selector entre los dos indicadores. La capa base (`data/cantones.geojson`) se
  reutiliza en vivo desde `planoexactocr.com` — no se duplica.
- `metodologia.html` — página pública: qué mide cada indicador, de qué fuente sale y
  qué quiere decir la cobertura. Enlazada desde el mapa.
- `datos/indicador_zona.json` — el resultado ya calculado, lo que lee `app.js`.
  Esquema: `codigo_zona, canton, periodo, indicador, valor, cobertura, fuente,
  fecha_captura, estado`. `codigo_zona` es el mismo código de tres dígitos que usa
  `data/cantones.geojson` (campo `c`). `estado: "pendiente"` con `valor: null` para
  todo lo que aún no tiene dato real — nunca un cero inventado.
- `datos/fuentes/` — los dos CSV transcritos a mano de los PDF del CFIA y del INEC (ver
  `datos/fuentes/LEEME.md`). No se suben ejemplos con números inventados.
- `scripts/build_indicador_zona.py` (en la raíz del repo) — lee esos dos CSV, calcula
  los dos indicadores y regenera `datos/indicador_zona.json`. Se corre a mano cada vez
  que hay una fuente nueva; no hay cron todavía.

## Qué falta (siguientes fases)

- Transcribir los dos CSV reales (`datos/fuentes/`) del trimestre más reciente del CFIA
  y del INEC, y correr `scripts/build_indicador_zona.py`.
- Ficha por cantón (clic → detalle con ambos indicadores y su serie, no solo el mapa).
- Vista Finca (EstadoFinca) y Vista Serie — ver el documento de arquitectura.
- Mover la ingesta de un script manual a Workers con cron, con `fuente` + `fecha_captura`
  + `url_origen` por fila (nivel 0 compartido, Cloudflare D1) — hoy cada app guarda su
  propio JSON; unificarlo es la base para que una app futura no vuelva a cargar los
  mismos datos.

## Publicación en Cloudflare

- `wrangler.toml`: Worker `planoexacto-observa`, ruta `observa.planoexactocr.com`,
  publica esta carpeta como archivos estáticos (lo listado en `.assetsignore` no se
  publica). Sin `main` ni bindings: es un Worker 100% de archivos estáticos, igual que
  `pulso/wrangler.toml`.
- Falta conectar, en el dashboard de Cloudflare, un proyecto de **Workers Builds** con
  **directorio raíz `observa/`** apuntando a este repositorio (rama `main`) — el mismo
  paso manual que ya se hizo para `pulso` y para `planoexacto-muni`. Sin ese paso, el
  código queda en GitHub pero no se publica solo.
