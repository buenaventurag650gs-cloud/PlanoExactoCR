# PULSO (by PlanoExacto)

Plataforma de conteo vehicular (TPD — tránsito promedio diario) a partir de video de
dron, procesado con YOLO. Worker aparte del público (`planoexactocr`) y del municipal
(`atlas`): mismo repositorio, mismo dominio `planoexactocr.com`, sin cuentas ni pagos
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
- `capturar-contexto.html` — herramienta interna (no enlazada desde el sitio): baja de
  OpenStreetMap la geometría alrededor de un punto nuevo y genera su
  `datos/contexto/<id>.json`. Se usa una vez por punto, al darlo de alta.
- `registrar-medicion.html` — herramienta interna (no enlazada desde el sitio): arma el
  bloque JSON de un vuelo (escena anotada, categorías, flujo, conflicto) para pegar en
  `datos/puntos/<id>.json`. Se usa una vez por cada vuelo nuevo sobre un punto que ya
  existe. Ver detalle más abajo.
- `metodologia.html` — página pública, enlazada desde el pie de `index.html` y
  `reporte.html`: explica en lenguaje simple, paso a paso, todo el proceso (vuelo →
  procesamiento → captura de contexto → registro de medición → publicación), y cómo se
  combinan los datos cuando un punto tiene más de un vuelo.
- `datos/contexto/<id>.json` — geometría congelada de cada punto (edificios y calles).
- `estilos.css` — estilos compartidos.

### Orientación del video (importante para cada vuelo nuevo)

Cada medición declara `escena.rumbo_arriba_deg`: hacia qué rumbo real apunta el borde
**superior** del cuadro del video. **Convención a partir del segundo vuelo: el dron
graba siempre con el norte hacia arriba, así que este valor es `0`.** El primer vuelo
(Sabana Norte, 5 dic. 2026) se grabó con el norte hacia el borde izquierdo, por eso
lleva `90`.

De ese número sale todo lo demás de forma automática: el rumbo real de cada sentido
(A→B / B→A), de qué lado queda cada extremo, el giro del diagrama isométrico para que
calce con el encuadre del video, y la corrección del sentido de las flechas cuando los
nodos de la vía en OSM vienen digitalizados al revés. Si en un vuelo nuevo el dron
quedara girado, basta con poner ese rumbo en el JSON — no hay que tocar código.

### La escena medida (foto anotada)

`escena.imagen` apunta a un cuadro del video ya procesado (en `medios/`), que se muestra
intacto con las anotaciones en un SVG encima: insignias **A** y **B** en los extremos de
la vía con su rumbo real, flechas de sentido con el volumen de cada uno, el rótulo de la
línea de conteo y una rosa de los vientos. Las posiciones son datos (`extremo_A`,
`extremo_B`, `flecha_A_B`, `flecha_B_A`, en coordenadas de 0 a 1 sobre el cuadro), así
que mover una etiqueta es cambiar un número, no reeditar la foto. Las mismas insignias
A/B se repiten en el diagrama isométrico y en la tabla de sentidos.

### Diagrama isométrico de dinámica de flujos (geometría real)

`reporte.html` dibuja — con SVG nativo, sin librerías de mapas — los edificios reales
extruidos (altura de OSM si la trae, si no un supuesto de ~2 niveles), las calles, y
encima la dinámica de flujos medida: sentido A→B/B→A (grosor = volumen, flechas =
sentido), el conflicto peatón-vehículo en su posición real sobre la vía, el nombre real
de la calle, una barra de escala y una brújula que marca el norte geográfico tal como
cae en esa proyección. Todo recortado a una viñeta circular.

**De dónde salen los datos (importante).** El contexto de cada punto se baja **una sola
vez**, al dar de alta el punto, y queda congelado en `datos/contexto/<id>.json`. El
reporte lo lee como cualquier otro archivo del sitio: no le pide nada a ningún servidor
externo cuando alguien lo abre. Esto se hizo así porque depender de Overpass en vivo no
funcionaba: los servidores públicos de Overpass se saturan seguido (se los vio devolver
502 "at capacity", bases de datos caídas y XML de error en varios espejos a la vez), y
cada caída dejaba el reporte sin diagrama. Con el archivo fijo el isométrico carga
siempre, al instante, igual en pantalla que en el PDF.

Para capturar un punto nuevo está `capturar-contexto.html`: se le dan ID, latitud,
longitud y radio, baja los datos de la **API principal de OpenStreetMap** (mucho más
estable que Overpass, y consultarla una vez por punto en vez de en cada visita es
además el uso correcto de esa API), muestra una vista previa en planta para confirmar
que las coordenadas son las correctas, y genera el JSON para poner en
`datos/contexto/`. El archivo guarda las coordenadas en decímetros enteros relativos al
punto, con los contornos aplanados (`[x1,y1,x2,y2,…]`) y simplificados: ~5 KB por punto.
Los datos son © colaboradores de OpenStreetMap (ODbL) y el reporte los acredita.

Si un punto todavía no tiene su contexto capturado, el reporte intenta Overpass en vivo
como respaldo (varios espejos, con un reintento silencioso a los 25 s) y, si tampoco hay,
cae al diagrama esquemático — nunca se cae la página entera por esto.

Dos detalles que importan para que el dibujo sea correcto, y que costaron encontrar:
OSM parte cada calle en muchos tramos (uno por cruce), así que hay que volver a pegarlos
por nombre para que la línea de flujo cruce toda la escena; y "la vía más cercana" no
alcanza para identificar la vía medida, porque en un cruce hay tramitos de la calle
transversal que pasan por encima del punto — se pondera también que la vía corra en el
mismo eje que el sentido A→B medido en el video, y su jerarquía.

**Validación en el mismo paso de captura.** `capturar-contexto.html` no solo baja la
geometría: también deja confirmar cuál de las vías con nombre del radio es la que de
verdad se midió (`via_principal` en el JSON, en vez de que el reporte la adivine con la
heurística de arriba) y arma dos letreros de ubicación tipo "hacia San José" / "hacia
Pavas" — uno por cada extremo real de la vía, buscados por su rumbo geográfico (vía
OpenStreetMap Nominatim, una sola consulta por extremo) y editables antes de guardar.
Como se guardan por rumbo real y no por el encuadre de un vuelo en particular, sirven
igual sin importar cómo quedó orientado el video. El isométrico los dibuja en los dos
extremos visibles de la vía, y las calles secundarias con nombre que cruzan la escena
(las transversales norte-sur, por ejemplo) se rotulan también, con su propio nombre,
donde entran al encuadre. Lo único que la herramienta no valida — porque es del vuelo,
no del lugar — es el rumbo del video (`rumbo_arriba_deg`, en el JSON del punto, ver
arriba); queda como recordatorio explícito en la pantalla de captura.

**Separación de carriles.** El haz de flujo de cada sentido se dibuja centrado en el
carril que le corresponde (no pegado al eje de la vía) y con una línea discontinua de
por medio, para que los dos sentidos se lean como dos carriles aparte incluso cuando uno
de los dos casi no tiene tránsito — antes, al quedar los dos haces muy cerca del centro,
se leían como uno solo compartiendo carril y el otro lado de la calzada se veía vacío.

## Más de un vuelo sobre el mismo punto

Un punto puede tener varias mediciones (`mediciones: [...]` en `datos/puntos/<id>.json`),
típicamente a horas distintas o repitiendo la misma hora en otra fecha. `comun.js` expone
`pulsoCombinarMediciones(puntoJson)`, que usa tanto `reporte.html` como
`registrar-medicion.html`:

- **TPD y composición por categoría**: promedio ponderado por `duracion_s` de cada
  medición, no una suma — cada vuelo ya es una extrapolación independiente a día
  completo de esa hora, así que lo que corresponde es promediar esas extrapolaciones.
  `muestra` (conteos reales detectados) sí se suma, porque es evidencia acumulada, no una
  extrapolación.
- **Horas cubiertas**: se acumulan las `hora_muestra` de todas las mediciones (esto ya
  era así desde antes, sin cambios).
- **Reloj de precisión**: `pulsoPrecisionEstimada(n)` y `pulsoDibujarRelojPrecision()` en
  `comun.js` muestran, además de qué horas están cubiertas, qué tan precisa es la
  combinación en términos estadísticos — con la misma lógica de los Factores de Expansión
  Horarios (FEH) que estudia LanammeUCR/MOPT: cada vuelo es una extrapolación
  independiente, y promediar `n` de ellas reduce el error relativo en 1/√n. Hoy usa un
  `PULSO_CV_UNA_MEDICION` de referencia (no medido para ninguna vía en particular); el
  día que un punto acumule suficientes vuelos propios, ese valor se puede reemplazar por
  la varianza real observada entre sus mediciones.
- **Flujo A→B / B→A combinado**: `pulsoFlujoCombinado(puntoJson)` suma los vehículos de
  cada vuelo por sentido y promedia la velocidad ponderando por cuántos vehículos aportó
  cada vuelo. El isométrico, su leyenda y su tabla usan siempre este combinado (no el del
  último vuelo), aunque la orientación del dibujo (qué lado real es A/B) se toma de la
  calibración del vuelo más reciente, porque es geometría del punto, no algo que se
  promedie.
- **Escena anotada, supuestos y conflicto**: son evidencia de un vuelo puntual (una foto no
  se combina con otra) — la tarjeta "La escena medida" tiene pestañas para elegir qué
  vuelo ver, y la tarjeta "Supuestos y método" de abajo cambia junto con esa pestaña. El
  conflicto identificado queda siempre etiquetado con la fecha del vuelo del que salió.
- **Requisito entre vuelos**: `extremo_A`/`extremo_B` tienen que mapear a los mismos
  extremos físicos reales en todos los vuelos de un punto (usando como referencia los
  letreros fijos del punto, no la orientación de cada video), o el flujo A→B de un vuelo
  queda incomparable con el B→A de otro al combinarlos.

Pendiente: `pulsoExportarExcel` todavía exporta solo la última medición, no la combinada.

## Qué falta (siguientes fases)

- Un mapa de la portada con los trazados de **todos** los puntos juntos, para ver
  patrones de uso del espacio vial entre intersecciones distintas (ahora que cada punto
  guarda su propia geometría, esto ya es directo).
- Un punto de entrada para subir video/resultados sin pasar por un commit manual —
  tiene sentido el día que alguien más que el propio usuario necesite subir datos. Hoy
  `capturar-contexto.html` y `registrar-medicion.html` ya cubren, sin backend, la
  estandarización de lugar/vía/letreros y el registro de cada vuelo; falta sumarles la
  carga directa del video y de los resultados del conteo (hoy ese procesamiento se hace
  aparte, y el conteo ya resuelto es lo que se tipea/marca en `registrar-medicion.html`).
- Que `pulsoExportarExcel` exporte los datos combinados, no solo el último vuelo.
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
