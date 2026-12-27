# ORDENA — la capa normativa nacional

Visor que consolida los planes reguladores de todo Costa Rica en **una sola escala comparable**,
usando la metodología de transectos.

- **Dirección:** https://ordena.planoexactocr.com (Worker `planoexacto-ordena`)
- **Acento:** `oliva`
- **Cuentas:** tabla `ordena_usuarios` en el D1 `planoexactocr-usuarios`, aprobadas a mano desde
  `planoexactocr.com/admin` → pestaña ORDENA.

## Qué es y qué no es

| | |
|---|---|
| **CALIBRA** (`calibra.planoexactocr.com`) | Arma planes reguladores **nuevos** sobre el transecto T0–T6 + ZE, con perillas por zona. |
| **ORDENA** (este) | Hace el camino inverso: lee planes que **ya existen** y los traduce a esa misma escala. |
| **ATLAS** (`atlas.planoexactocr.com`) | Muestra la cartografía de **un** cantón a su municipalidad. |

ORDENA **no** es otro visor cartográfico general. No duplica capas de ATLAS: su única materia
prima es la norma.

## Dos puertas

1. **Portada pública** (`index.html`) — el mapa nacional de estado de los planes reguladores: qué
   cantón tiene plan, de qué año, cuán viejo y en qué trámite está. El mapa nacional no usa ni un
   polígono de zonificación: se arma solo con el listado del INVU y La Gaceta, que ya viven en
   `data/planes_reguladores.geojson` del Worker principal. Por eso sirve de portada mientras se
   consiguen las geometrías. Para los cantones donde se encontró un reglamento (PDF) o una
   cartografía publicada, aunque todavía no tengan su zonificación normalizada en ORDENA, la
   ficha del cantón enlaza esos documentos (ver `datos/enlaces.json`). Más abajo trae también el
   **ranking nacional de Índice de Intensidad Urbana** (ver abajo), que sí consulta la
   zonificación — pero del lado del servidor, nunca republicando la geometría de ninguna
   municipalidad: `/api/publico/ranking-iiu.json` (en `worker.js`, función `traerRankingIIU`)
   calcula el índice en vivo y cachea solo el número resultante 30 minutos, igual que
   `/api/capa`. Por eso el ranking puede ser público aunque `/api/capa` (de donde sale en el
   visor) pida cuenta.
2. **Visor normativo** (`visor.html`) — pide cuenta. Un cantón a la vez, con una barra para
   cambiar entre los que ya tienen geometría, traducido a la misma escala, con su tabla de zonas.
   Arriba del mapa trae un panel de indicadores calculado del lado del navegador a partir del
   área de cada escalón: el **Índice de Intensidad Urbana** (promedio del `orden` de
   `transecto.json`, ponderado por área, de T0 a T6 con NR como escalón intermedio — Zona
   Especial y "sin equivalencia" quedan fuera del promedio a propósito, porque no son un punto
   del eje rural-urbano), el área zonificada total, el reparto en urbano / rural+natural /
   periurbano / zona especial, y la **compacidad urbana** (área de las zonas T4-T6 dividida
   entre el área de su envolvente convexa — más cerca de 100% es una mancha urbana contigua,
   más bajo es dispersa en varios núcleos separados; se calcula con un casco convexo por
   `monotone chain` sobre los vértices de esas zonas, no con una unión real de polígonos, que
   necesitaría una librería de geometría que el proyecto no carga). También compara, en el mismo
   eje, dónde cae el cantón activo frente a los demás cantones que ya tienen geometría (consulta
   y cachea su `/api/capa` la primera vez que hace falta). La tabla de zonas se puede exportar a
   CSV con el botón junto al buscador (usa los mismos datos ya pintados en la tabla, sin volver
   a consultar nada).

### Calibración fina de la equivalencia

Cada fila de la tabla de zonas trae un selector para mover esa zona a otro escalón del
transecto. Al cambiarlo se recalculan al instante el I.I.U., el reparto urbano/rural, la
compacidad, la barra del cantón y los colores del mapa.

Esto no es un lujo: la equivalencia es **interpretación técnica, no certificación**, y todos los
indicadores salen de ella. Dos urbanistas pueden leer distinto el mismo reglamento, sobre todo
cuando el plan no fija densidad por zona (el caso de San José, que manda la altura a una tabla
de CAS por área de predio y deja la cobertura a criterio del desarrollador). Poder mover la
perilla y ver cuánto se mueve el número es la única forma honesta de mostrar de qué tamaño es
esa incertidumbre.

Reglas de la calibración:

- **No se guarda ni se publica.** Vive en la memoria de la pestaña y se pierde al recargar.
  `datos/zonas.json` sigue siendo la línea base. Un visor que escribiera en la tabla canónica
  rompería la regla de que las vigencias no se sobrescriben.
- **Se avisa.** Mientras haya una zona movida, aparece una barra sobre la tabla que dice cuántas
  y cuáles, para que nadie lea los indicadores como si fueran el dato publicado. La zona movida
  se marca distinto de la zona «sin revisar»: no es lo mismo que nadie la haya validado que que
  alguien la esté moviendo ahora para probar.
- **Sale del ranking.** Mientras el cantón activo esté recalibrado se saca del caché de
  comparación, para no mezclar una lectura modificada a mano con las lecturas publicadas de los
  demás cantones.
- **Se puede exportar** (botón «Exportar calibración»): baja un JSON con los cambios, pensado
  para discutirlos o pasarlos a `zonas.json` con una revisión de por medio. Sale con
  `revisado: false`, porque mover la perilla es proponer una lectura, no haberla validado.

## Los archivos de datos

Todo el modelo vive en `datos/`, declarativo, para que **agregar un cantón sea llenar una tabla**:

- **`transecto.json`** — la escala. Es la misma de CALIBRA, copiada acá para que las dos apps
  hablen el mismo idioma. Si CALIBRA cambia su escala, hay que cambiar este archivo.
- **`planes.json`** — un plan regulador con **una** vigencia por entrada: servicio de origen,
  publicación en La Gaceta, licencia con bandera de `publicable`, tolerancia de borde en metros,
  y el traductor entre los campos de ese servicio y el modelo de ORDENA.
- **`zonas.json`** — **la tabla**. Una fila por zona de un plan: código y nombre originales,
  equivalencia en el transecto, clasificaciones encimadas, parámetros normalizados y nota.
- **`capas/<plan>.geojson`** — geometría normalizada en WGS84, cuando entra por shapefile.
- **`enlaces.json`** — por cantón, el enlace al reglamento (PDF) y a la cartografía tal como se
  encontraron en una revisión, con una bandera `confianza` (`oficial_confirmado` /
  `sin_verificar`). No implica que ese cantón ya tenga zonificación normalizada: es solo para que
  la portada muestre algo útil mientras se consigue la geometría. Es público (no pasa por
  `exigirCuenta`).
- **`gacetas.json`** — por cantón, la cronología de publicaciones en La Gaceta, separada
  publicación por publicación (fecha, N° de Gaceta, N° de Alcance si lo trae). Se genera con
  `python3 -I scripts/parsear_gacetas_ordena.py` a partir del campo de texto libre `pub` que ya
  trae `data/planes_reguladores.geojson` (ese campo junta todas las publicaciones de un cantón
  en un solo string, sin formato fijo, con typos del listado del INVU incluidos). El script
  nunca inventa: si no queda seguro de haber separado bien un cantón lo marca con
  `revisar: true` y la ficha, en ese caso, muestra la lista separada igual pero agrega el texto
  original debajo como aviso. No se edita a mano: se regenera cuando cambie
  `planes_reguladores.geojson`.
- **`licitaciones.json`** — por cantón, si hay una licitación **real** (cartel publicado en SICOP,
  no el programa de adquisiciones ni una intención) para hacer o actualizar su plan regulador. Es
  una señal independiente del estado que reporta el INVU: a veces el INVU todavía no refleja que
  ya hay un concurso o un contrato en curso. Se arma buscando en
  `https://www.sicop.go.cr/app/module/bid/public/tenders` con tres filtros a la vez — Institución
  = la cédula jurídica exacta de la municipalidad (no el nombre: el buscador de texto libre
  mezcla "plan" con "planta" o "planilla"), Descripción del procedimiento = `regulador`, Estado de
  concurso = `Todos` (para no perderse concursos ya cerrados o adjudicados) — y revisando año por
  año, porque SICOP no deja pedir un rango de fechas de más de un año. **No se puede automatizar**
  (SICOP bloquea con su WAF cualquier tráfico de navegador automatizado, no solo `curl`; no hay
  datos abiertos de SICOP como alternativa), así que este archivo se actualiza a mano, en vivo,
  navegando SICOP, cuando se pide — nunca con un script programado como los de RADAR/SIPP. Es
  público (no pasa por `exigirCuenta`).
- **`actualizaciones.json`** — por cantón, lo que se sabe de un plan regulador **en proceso** de
  actualización o modificación que el listado del INVU todavía no refleja con claridad (o
  refleja solo como una categoría genérica de trámite). No sale de ningún scraper: se llena a
  mano con lo que se sabe por trabajo profesional, publicaciones de la consultora a cargo,
  anuncios municipales. Cada cantón puede acumular varias entradas en `actualizaciones`, de más
  antigua a más reciente — un proceso pasa por etapas (diagnóstico, propuesta, consulta pública,
  revisión en el INVU, aprobación) y cada una se agrega, nunca se borra la anterior; mismo
  principio que las vigencias de `zonas.json`. Público (no pasa por `exigirCuenta`).
- **`costeros.json`** — inventario de los planes reguladores **costeros** por cantón, armado con
  lo que el ICT publica en ict.go.cr. Un sector = una playa o un tramo de costa. Se llena a mano;
  el ICT no publica SHP ni DWG, solo PDF y láminas en imagen. Público.

## PRT y PRC: dos instrumentos, nunca mezclados

Costa Rica planifica la costa con un instrumento distinto del que usa para el territorio, y
confundirlos da respuestas falsas. ORDENA los marca con `tipo` en `planes.json` y los muestra
siempre rotulados:

| | **PRT** — Plan Regulador Territorial | **PRC** — Plan Regulador Costero |
|---|---|---|
| Ley | Planificación Urbana, N°4240 | Zona Marítimo Terrestre, N°6043 |
| Lo aprueba | INVU | ICT + INVU |
| Qué cubre | el cantón (o parte) | solo la zona restringida de la ZMT de un sector |
| Cuántos por cantón | uno vigente a la vez | varios a la vez, uno por playa |
| Manual | MAPRIOT (INVU) | Manual para la Elaboración de Planes Reguladores Costeros (ICT) |

Un **PRI** (Plan Regulador Integral) es un PRC que cubre un tramo con varias playas en vez de
una sola: en `costeros.json` es el campo `integral`.

**Cuidado con el nombre que usa el INVU.** En sus listados el INVU les dice "planes reguladores
urbanos", que es un nombre equivocado: el instrumento ordena todo el territorio del cantón, no
solo lo urbano —de hecho buena parte de lo que zonifica es rural, agrícola y de protección—. Es
el mismo PRT de esta tabla. ORDENA usa "territorial" y conserva el texto del INVU tal cual
viene cuando lo muestra como dato de origen, pero no adopta esa palabra como propia.

De ahí sale una regla de cálculo que el código respeta en los dos lados (`traerRankingIIU` en
`worker.js` y el rótulo en `visor.js`): **un PRC nunca entra en el índice de intensidad urbana
ni en el ranking cantonal.** Una franja de playa de pocas hectáreas y un cantón entero no son
magnitudes comparables, y promediarlas produciría un número que parece bueno y no significa
nada. Si algún día un PRC tiene geometría, su índice se calcula sobre su propia área y se
compara contra otros PRC, no contra cantones.

Y una advertencia que ya apareció dos veces en los datos: **hay instrumentos turísticos que se
parecen en el nombre y no son planes reguladores.** El Plan de Gestión Integral de Destino del
programa GIDT del ICT (El Coco, Sámara) es gestión turística, no zonificación bajo la Ley 6043.
Tener uno no es tener PRC.

## Las dos reglas que no se negocian

1. **El código y el nombre originales se conservan y se muestran siempre.** La equivalencia es
   interpretación técnica, etiquetada en la interfaz como capa de análisis, nunca de
   certificación. Una zona **puede quedar sin equivalencia** (`transecto: null`) y se dibuja con
   su propio color: forzarla sería inventar.
2. **Las vigencias no se sobrescriben.** Si un plan se modifica, se agrega una entrada nueva en
   `planes.json` con su fecha y filas nuevas en `zonas.json`. Sin eso no se puede responder
   «¿qué permitía esta zona en 2018?». Por eso Escazú ya tiene cinco entradas aunque de cuatro
   todavía no haya geometría.

## Agregar un cantón

```bash
# 1. Sacar del shapefile la tabla vacía (la computadora)
python3 scripts/ingesta_ordena.py plantilla \
    --entrada entradas/liberia_2023.shp \
    --campo-codigo ZONA --campo-nombre NOMBRE \
    --salida entradas/liberia_2023_equivalencias.csv

# 2. Llenar a mano la columna 'transecto' del CSV (una persona que sepa urbanismo)

# 3. Agregar el plan en ordena/datos/planes.json (vigencia, Gaceta, licencia, tolerancia)

# 4. Ingresar
python3 scripts/ingesta_ordena.py ingresar \
    --entrada entradas/liberia_2023.shp \
    --tabla entradas/liberia_2023_equivalencias.csv \
    --plan liberia-2023
```

El script se **niega** a sobrescribir una vigencia que ya existe, rechaza escalones que no están
en la escala, y nunca convierte un campo vacío en un cero.

## Licencias

Las licencias de estas capas son un desorden: la misma capa aparece en un lado como dominio
público y en otro como propiedad del INVU, y algunas dicen «para uso de la Municipalidad». Por eso
cada capa lleva en `planes.json` su texto de licencia, una bandera `publicable` y una bandera
`verificado`. Mientras `publicable` sea `false`:

- la capa **no** se guarda como copia propia publicada;
- el visor la consulta en vivo contra el servidor de la municipalidad, a través de `/api/capa`;
- la interfaz avisa que la licencia no está verificada.

`planes.json` también lleva una sección `candidatos` con fuentes encontradas que **todavía no se
deben usar**. Hoy hay una importante: un servicio público con 35 capas de unos 13 cantones, varias
llamadas literalmente «INVU [cantón]», publicado desde una cuenta de respaldos. Si se aclara de
quién es, ORDENA pasa de 2 cantones a 13 sin esperar la solicitud al INVU.

## Hacia dónde va

El objetivo no es rastrear municipalidad por municipalidad. El INVU exige el shapefile como
requisito para revisar cualquier plan regulador, así que los archivos de todos los planes
tramitados por el proceso moderno existen ahí aunque no estén publicados. La vía es una
**solicitud de acceso a la información pública al INVU**, y por eso la rutina de ingesta en lote
ya está lista para recibirlos.

Esa solicitud ya está redactada en [`docs/solicitud-invu.md`](../docs/solicitud-invu.md), con el
fundamento legal, el vocabulario del propio Manual del INVU (para que no se pueda contestar «eso
no existe») y la respuesta anticipada a las dos negativas previsibles. **Falta llenar los datos
personales y enviarla**: es el paso de mayor rendimiento que queda pendiente, y no depende de
escribir una línea de código.
