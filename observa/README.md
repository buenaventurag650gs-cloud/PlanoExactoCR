# OBSERVA (by PlanoExacto)

Observatorio de **actividad y costo real de construcción**, por cantón y por distrito.
Worker aparte del público (`planoexactocr`), del municipal (`muni`) y de PULSO VIAL
(`pulso`): mismo repositorio, mismo dominio `planoexactocr.com`.

No usa precios de remate ni de venta como insumo de ningún indicador. Responde qué
tanto se está construyendo de verdad, cuánto cuesta ese metro cuadrado, y cómo se
compone esa construcción — nunca cuánto vale una propiedad. La pregunta de qué se
puede construir ahí la resuelve el atlas (Calibrador-PR + catastro) — OBSERVA no la
repite.

## Estructura

- `index.html` + `app.js` + `estilos.css` — el mapa: coroplético de cantón o distrito
  (selector de nivel), con selector de indicador agrupado por fuente, ficha de detalle
  al hacer clic en una zona (historial completo + comparador de 2 zonas + loop de
  reproducción por periodo), y "sin dato" siempre en blanco, nunca en cero. La capa
  base se reutiliza en vivo desde `planoexactocr.com` — no se duplica. Arranca con
  `data/cantones_liviano.geojson` / `data/distritos_liviano.geojson` (mismas zonas,
  simplificadas, ~85% más livianas) y solo trae la precisa del IGN 1:5.000
  (`data/cantones.geojson` / `data/distritos.geojson`) al hacer zoom a una zona puntual.
- `metodologia.html` — página pública: qué mide cada indicador, de qué fuente sale y
  qué quiere decir la cobertura. Enlazada desde el mapa.
- `datos/indicador_zona.json` (84 cantones) y `datos/indicador_distrito.json` (494
  distritos) — el resultado ya calculado, en formato compacto (ver el propio JSON,
  campo `formato`). `estado: "pendiente"` para todo lo que aún no tiene dato real —
  nunca un cero inventado.
- `datos/fuentes/` — los CSV de entrada, uno por fuente (ver `datos/fuentes/LEEME.md`
  para el detalle de cada uno). No se suben ejemplos con números inventados.
- `scripts/build_indicador_zona.py` (en la raíz del repo) — lee esos CSV y regenera los
  dos JSON de arriba. Se corre solo cada vez que hay una fuente nueva: ver
  "Automatización" abajo.
- Acceso con cuenta propia (correo + enlace mágico, aprobada a mano), misma base D1
  `planoexactocr-usuarios` que `planoexactocr.com` — ver `worker.js` y
  `../app-acceso.js`.

## Indicadores (29 en cantón, 27 en distrito)

| Fuente (grupo del selector) | Indicadores |
|---|---|
| **CFIA** | Intención de construcción, peso de la vivienda, vivienda de interés social, obra nueva, densificación, apartamento vs. casa, y composición por tipo de obra (comercial, industrial, institucional, otros usos). Serie 2014-2026 (parcial). |
| **MIVAH / INEC** | Fuga constructiva y costo de construcción (cruce CFIA × Compendio del MIVAH). Solo cantón, solo años con Compendio (2016-2018, 2023-2024). |
| **Hacienda (ONT)** | Valor de terreno de mercado (cantón y distrito, 2007-2009 y 2015-2022, discontinuo) y la capa de **plusvalía**: cuánto subió por año, cuánto subió de más que el país, y el valor con el que arrancó. 81 cantones y 456 distritos. Más **valor de terreno vigente** (₡/m², las 84/492 zonas homogéneas actuales): un robot mensual propio detecta cambios en la plataforma del ONT y guarda un periodo nuevo solo cuando hay un cambio real — empieza con un solo mes y se va densificando. Ver `datos/fuentes/LEEME.md` para los cuidados al leer cada uno. |
| **CCSS** | Población adscrita a EBAIS (proyección 2019-2050). |
| **INEC (nacional)** | Índice de precios de edificios e índice de precios de vivienda de interés social (boletín mensual IPCONS). Dato nacional único — el mapa se pinta de un solo color, pero el historial de cualquier zona muestra la serie completa, marzo 2025-noviembre 2026 (21 meses, toda la serie bajo la base vigente). Nuevo mes: `scripts/construir_ipcons.py`. |
| **MIVAH (Censo 2011)** | Déficit habitacional (total, peso, cuantitativo, cualitativo y sus tres componentes) y totales de viviendas/hogares. Foto única del Censo 2011 — no hay otro censo con este desglose distrital. |

## Automatización

- `.github/workflows/actualizar_observa.yml` — corre el día 3 de cada mes: trae el
  Excel más reciente del CFIA (`scripts/actualizar_cfia_apc.py`), **revisa si
  cambió alguna zona homogénea del ONT y guarda copia solo si hubo cambio**
  (`scripts/historizar_zonas_homogeneas.py`), reconstruye los dos JSON de
  indicadores, y **valida antes de publicar**
  (`scripts/validar_indicador_zona.py`: ninguna zona por debajo de lo esperado, ningún
  indicador que caiga a 0 filas respecto a la corrida anterior). Solo hace commit y
  push si algo cambió y pasó la validación — igual que `actualizar.yml` de Remates,
  pero mensual.
- Las demás fuentes (MIVAH Censo 2011, ONT discontinuo, CCSS, INEC IPCONS) son archivos que no
  cambian con esa frecuencia (una foto única, o un boletín que hay que traer a mano) —
  no están en el cron; se arman a mano con su script correspondiente y se vuelve a
  correr `build_indicador_zona.py`:
  - `scripts/construir_plusvalia.py` — ONT: serie de valor por distrito + la capa de
    plusvalía (cantón y distrito). Vale la pena volver a correrlo cuando Hacienda
    actualice la plataforma de valores de algún cantón.
  - `scripts/construir_ipcons.py` — INEC: un mes nuevo del IPCONS.
  - `scripts/construir_deficit_mivah.py` — MIVAH: foto del Censo 2011, no cambia.

## Qué falta

- Vista Finca (EstadoFinca) y Vista Serie — ver el documento de arquitectura en el
  Claude Doc "OBSERVA.planoexactocr.com — Estructura de desarrollo".
- Mover la ingesta de script manual a una base compartida (Cloudflare D1) con `fuente`
  + `fecha_captura` + `url_origen` por fila — hoy cada app guarda su propio JSON.

## Publicación en Cloudflare

- `wrangler.toml`: Worker `planoexacto-observa`, ruta `observa.planoexactocr.com`,
  publica esta carpeta como archivos estáticos (`[assets]`, `run_worker_first = true`)
  pero el Worker SÍ tiene código (`worker.js`): el acceso por cuenta y el puente al D1
  compartido, igual que `planoexactocr.com`.
- Conectado a **Workers Builds** (directorio raíz `observa/`, rama `main`): cada push a
  `main` publica solo.
