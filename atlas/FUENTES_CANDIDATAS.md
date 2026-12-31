# Fuentes candidatas — lo que todavía podemos traer al atlas

Barrido hecho el 2026-12-31, posterior al inventario de `FUENTES_SNIT.md` (nov 2026).
Aquel documento cubre los 60 nodos del SNIT; este cubre lo que **no** está ahí: fuentes
institucionales fuera del SNIT, fuentes académicas y conjuntos globales abiertos.

## Cómo leer este documento

Cada fuente lleva una etiqueta, y esa etiqueta debe viajar con el dato hasta el mapa:

- **OFICIAL** — la produce una institución pública costarricense y es el dato de referencia
  del Estado para ese tema. Se puede citar en un plan regulador sin aclaración adicional.
- **OFICIAL-ACADÉMICA** — la produce una universidad pública o un ente adscrito, con respaldo
  institucional (RSN, SINAMOT, CeNAT). Es citable, pero conviene nombrar a la universidad.
- **NO OFICIAL** — producida fuera de Costa Rica, casi siempre por aprendizaje automático
  sobre imágenes satelitales. Sirve para ver, comparar y priorizar. **No sustituye el dato
  oficial** y cualquier lámina que la use debe decirlo en la leyenda.

La regla práctica: una fuente no oficial puede decirte *dónde mirar*, nunca *qué resolver*.
Si un mapa del plan regulador se apoya en una, tiene que estar escrito en la lámina.

---

## 1. Fuentes que cierran huecos de la matriz

### I30 — Tsunami y dinámica costera · OFICIAL-ACADÉMICA
**SINAMOT (Universidad Nacional)**, Centro Nacional de Alerta de Tsunamis reconocido por el
Estado. Tiene calculada el área de inundación por tsunami para **todas las costas del país**,
más mapas de evacuación hechos en convenio con la CNE para comunidades del Pacífico Central
y Norte. Publicado en su sitio como descargas, no como geoservicio OGC.
→ Destraba el insumo que hoy está en "oficio". Solo aplica a cantones costeros.

### I28 — Desarrollo social · OFICIAL
**MIDEPLAN — Índice de Desarrollo Social 2023.** 490 distritos, 20 indicadores, periodo de
referencia 2017–2022. Es el instrumento que el propio Estado usa para clasificar áreas de
mayor y menor desarrollo relativo, por decreto.
→ Hoy la matriz solo tiene NBI del INEC. El IDS es el dato que esperan ver los revisores.
→ Se publica como informe; hay que extraer la tabla distrital, no hay API.

### I13 — Sismicidad · OFICIAL-ACADÉMICA
**Red Sismológica Nacional (UCR–ICE).** Catálogo 1975–2022 publicado con DOI y descarga
directa; alrededor de 123.000 sismos localizados desde 1974.
→ Hoy solo tenemos fallas del cuaternario de la CNE. Esto agrega la sismicidad registrada,
que es lo que pide el IFA para calificar amenaza sísmica.

### I04 / I09 — Uso del suelo y huella urbana · OFICIAL
**MOCUPP** (MINAE + PNUD + CeNAT-PRIAS + Escuela de Geografía UCR). Monitoreo del cambio de
uso y cobertura de la tierra ligado a parcelas catastrales.

**Verificado el 2026-12-31** contra el WFS de `geodatos.sinia.go.cr/geoserver/wfs`, leído
desde el navegador del usuario (este entorno no alcanza ese servidor). Lo que hay ahí es
**MOCUPP Urbano y NO tiene cobertura nacional**:
- `PNUD_TEVU:mocupp_urbano_2022` — cubre aproximadamente la GAM (bbox −84,37 a −83,76 lon;
  9,74 a 10,16 lat). No es el país entero.
- `MOCUPPU:usostierra_cbima_2019/2021`, `MOCUPPU:tramaverde_cbima_2021`,
  `MOCUPPU:perdida_ganancia_tramaverde_cbima_2021` — solo el Corredor Biológico Interurbano
  María Aguilar (CBIMA), un bbox de pocos kilómetros. Cada uno viene en dos versiones,
  `conDTA` y `sinDTA`.

El **MOCUPP clásico** (pérdida y ganancia de cobertura arbórea alrededor de piña, palma y
pastos, nacional y por año) **no está en este nodo**. Hay que buscarlo en otro nodo del SNIT
antes de prometerlo como capa nacional.

→ Sigue siendo valioso y hay precedente: la Municipalidad de La Unión cruzó su zonificación
con MOCUPP en la modificación de su plan regulador de setiembre 2023. Pero sirve para
cantones de la GAM, no como capa nacional del atlas.

### I24 — Patrimonio histórico-arquitectónico · OFICIAL
**Centro de Investigación y Conservación del Patrimonio Cultural (Ministerio de Cultura).**
Alrededor de 387 bienes declarados — edificaciones, puentes, caminos.
→ No hay geoservicio ni listado georreferenciado publicado. El camino es armar la lista desde
los decretos de declaratoria y geocodificarla. Trabajo manual, pero acotado: son ~387 puntos.

### I16 / I31 — Clima · OFICIAL (de pago) + alternativas libres
**IMN.** El Atlas Climático de Costa Rica mapea lluvia, temperatura, radiación y viento. Pero
las series detalladas de estación se piden por trámite formal y **se cobran** (depósito
bancario a nombre de MINAE).
→ Mientras no haya presupuesto para eso, las alternativas libres de la sección 3 cubren el
mismo propósito para escala cantonal, marcadas como no oficiales.

---

## 1-bis. Capas verificadas el 2026-12-31 en `geodatos.sinia.go.cr/geoserver/wfs`

Leídas con el navegador del usuario. El nodo tiene 33 capas; estas son las que no teníamos.
Todas **OFICIALES** salvo donde se indica.

| Capa (typeName) | Qué es | Cobertura |
|---|---|---|
| `TAA:denxdist_2021` … `_2024` | Denuncias ambientales por distrito, Tribunal Ambiental Administrativo, 4 años | Nacional |
| `TAA:denxcant_2021` … `_2024` | Lo mismo por cantón | Nacional |
| `TAA:denxprov_2021` … `_2024` | Lo mismo por provincia | Nacional |
| `IMN:reg_climaticas_imn` | Regiones climáticas del IMN | Nacional |
| `FONAFIFO:psa2019` … `psa2023` | Pago por Servicios Ambientales, un año por capa | Nacional |
| `CENIGA:guia_fotosaereas_terra` | Índice del vuelo aerofotográfico TERRA 1998 | Nacional |
| `CENIGA:guia_hojas_terra` | Índice de hojas cartográficas TERRA | Nacional |
| `DIRECCION_ENERGIA:concesiones_energia` | Concesiones de energía, MINAE | Parcial (noroeste) |
| `DIRECCION_ENERGIA:estaciones_electricas` | Estaciones eléctricas | Parcial |
| `PNUD_TEVU:areas_proteccion_no_oficial` | Áreas de protección de ríos — **el propio publicador la marca como NO OFICIAL** | GAM aprox. |

### Y por WMS, en el mismo servidor (no aparecen en el WFS)

El nodo publica 149 capas por WMS contra solo 33 por WFS. Dos bloques importantes que no
estaban vistos, ambos **OFICIALES**, ambos probados el 2026-12-31 (GetMap devuelve PNG, HTTP 200):

**`REDD:MC13`, `MC15`, `MC17`, `MC19`, `MC21` — Mapa de Cobertura y usos de la tierra de
Costa Rica**, un corte cada dos años de 2013 a 2021. Nacional. La descripción oficial habla de
"leyenda amplia y robusta que incluye cohortes de edad, tipos de bosques y coberturas".
→ Es el **sucesor de la capa MAF2020** que el catálogo tenía marcada como pendiente desde
noviembre, cuando se descubrió que el workspace había desaparecido.
→ Además, cinco cortes nacionales de cobertura son la serie histórica que necesita
[[SATELITE]] para comparar, y son oficiales, no satelitales derivadas.

**`IMN_2:*` — Atlas Climático del IMN, normales 1991–2020.** 73 capas ráster: lluvia,
temperatura media, temperatura máxima, humedad, radiación solar y evapotranspiración, con un
mapa por mes más el anual. Ejemplos: `IMN_2:13_anual_atlas_lluvia_1991_2020`,
`IMN_2:13_anual_temperatura_media_1991-2020`, `IMN_2:13_ANUAL_EVAPOTRANSPIRACION_1991-2020`.
→ **Cierra el insumo I16 sin pagar.** La matriz lo tenía en "oficio" porque las series de
estación del IMN se cobran; estas son las normales ya mapeadas, que es lo que pide un
diagnóstico de plan regulador.
→ No hay temperatura mínima, y radiación solar solo viene mensual, sin acumulado anual.

**RESUELTO el 2026-12-31.** Se agregó soporte de capas ráster WMS al catálogo: una capa con
`"formato": "wms"`, `"archivo"` (la base del servicio) y `"wms_capa"` (el nombre en el
servidor) se dibuja como imagen sobre el relieve y debajo de los vectores. Pasa por
`/geoproxy` para que llegue con cabeceras CORS, que es lo que permite exportarla al PDF.
Ya están conectadas: cobertura REDD 2021, lluvia, temperatura media y evapotranspiración
anuales del IMN. Probado componiendo M2.2.01 para Montes de Oca: lámina de 4490×1778 px con
la mancha de cobertura pintada.

**Leyenda: resuelta el 2026-12-31.** No por el camino obvio. Pedida como imagen
(`GetLegendGraphic` en PNG), la del Mapa de Cobertura mide 427 × 2443 px —81 clases— y no cabe
en ninguna lámina; el parámetro de columnas de GeoServer no reordena leyendas de ráster, así
que tampoco hay cómo achicarla. Se pide entonces **en JSON**, que trae el colormap crudo
(etiqueta, valor y color de cada clase), y la leyenda se arma en el atlas:

1. Se agrupa por color. Las 81 clases colapsan a **13 colores**, porque las cohortes de edad
   ("Bmhp primario", "Bmhp 1985", "Bmhp 1986-1991"…) se dibujan todas igual. La etiqueta de
   cada grupo es el prefijo común de sus clases, que es justo lo que se ve: "Bmhp".
2. Se muestrea la imagen ya descargada para ver **qué colores salen de verdad en ese cantón**,
   con tolerancia (el reescalado del servidor inventa colores intermedios en los bordes) y un
   mínimo de píxeles por clase.

Resultado probado en M2.2.01 para Montes de Oca: de 81 clases quedan **7 filas** — Bmhp, Bh,
Cultivos anuales, Cultivo permanente, Pastizales, Areas Urbanas y Otras tierras. Es el mismo
criterio que el atlas ya usaba para las capas vectoriales: una entrada por categoría realmente
presente, no el catálogo completo de la fuente.

Pendientes conocidos:
- Una capa ráster **no se puede consultar por clic ni medir**: es una imagen, no polígonos.
  Para calcular áreas por clase hace falta el dato vectorial, que estas fuentes no publican.
- Las etiquetas son las de la fuente, sin traducir: "Bmhp", "Bh", "Bs" vienen así del MINAE y
  no se inventó una expansión. Si se quieren nombres completos, `simbologia.json` ya tiene el
  mecanismo de "etiquetas" que se usó para los códigos de Geología.
- Las capas del **Atlas Climático del IMN no publican colormap**: su leyenda JSON solo dice
  "Raster". Se ve el color pero el servicio no dice qué valor representa. La lámina lo avisa en
  el pie de fuentes en vez de inventar una escala.

### Nodos que NO respondieron (probados el 2026-12-31 desde el navegador)
- `tramites.geologia.go.cr` (DGM, investigación y geoservicios) — respuesta vacía.
- `tramites.setena.go.cr` (viabilidades ambientales) — respuesta vacía.
- `gms.invu.go.cr` (cuadrantes urbanos, áreas de protección de ríos) — solo publica por `http`,
  y el navegador bloquea la navegación insegura.
Estos tres siguen listados en `FUENTES_SNIT.md` como disponibles; a hoy no lo están por esa vía.

Lo que destraban:
- **TAA por distrito** es un insumo nuevo que no existe en la matriz: conflictividad ambiental
  registrada, con serie de cuatro años. Muestra dónde la gente denuncia daño ambiental.
- **`IMN:reg_climaticas_imn`** cierra parte de **I16** sin pagarle al IMN.
- **`CENIGA:guia_fotosaereas_terra`** es el índice del vuelo TERRA 1998, uno de los vuelos
  históricos que la matriz lista en **I06**. No son las fotos, es el mapa de dónde hay foto —
  que es justo lo que se necesita para saber si vale la pena comprarlas para un cantón.
- **FONAFIFO con cinco años** convierte la capa de PSA que ya tenemos en una serie temporal.
- La capa de áreas de protección viene rotulada como no oficial **por quien la publica**; si se
  usa, esa etiqueta tiene que llegar hasta la leyenda del mapa.

## 2. Fuentes nuevas, que no están en la matriz

### Seguridad ciudadana · OFICIAL
**OIJ / Poder Judicial — portal de datos abiertos.** Denuncias por tipo de delito, desagregadas
hasta nivel de distrito. El OIJ reporta ~100.000 denuncias en 2026 y publica además cuáles de
los 84 cantones no registran homicidios.
→ No existe ningún insumo de seguridad ciudadana en la matriz, y es un tema que los planes
reguladores tratan (espacio público, iluminación, usos nocturnos). Candidato a insumo nuevo.
→ Dato sensible: conviene agregarlo por distrito y nunca por punto.

### Pendientes ya identificadas en `FUENTES_SNIT.md`, todavía sin conectar
Recordatorio, porque siguen abiertas y están a un paso:
- **DGM** — geología y catastro minero (`tramites.geologia.go.cr`).
- **SETENA** — expedientes de viabilidad ambiental (`tramites.setena.go.cr`). Es quien aprueba
  los IFA: fuente institucional clave.
- **INVU** — cuadrantes urbanos y áreas de protección de ríos (piloto INVU-PNUD).
- **ICT** — declaratoria ZMT y aptitud turística, para cantones costeros.
- **Nodos municipales propios** — San Carlos (53 capas), Carrillo (26, incluye pendientes ya
  calculadas), Palmares (12, incluye una capa IFA propia), San Ramón (6).
- **Ortofotos y DEM del IGN** — ver nota de acceso en la sección 4.

---

## 3. Conjuntos globales abiertos · TODOS NO OFICIALES

Son gratuitos, de cobertura mundial y calidad despareja. Útiles sobre todo para **comparar**
contra el dato oficial y detectar dónde el dato oficial quedó viejo.

### Huellas de edificación — contra el hueco de I09
La capa oficial de edificaciones del IGN es de 2017. Estas la complementan:
- **Google Open Buildings v3** — incluye Costa Rica explícitamente en su cobertura.
- **Microsoft Global ML Building Footprints** — 1.400 millones de edificios detectados sobre
  imágenes de Bing de 2014 a 2024.
- **VIDA (Google + Microsoft combinados)** — 2.579 millones de huellas en 185 particiones.
- **Overture Maps** — unifica OSM, Google, Microsoft, Esri y Meta en ~2.300 millones de huellas,
  dando prioridad a la geometría de OSM sobre la derivada por máquina.
→ Recomendación: usar Overture o VIDA como capa de **contraste** contra las edificaciones IGN
2017, para mostrar dónde creció la ciudad desde entonces. Nunca como capa catastral.

### Uso y cobertura del suelo
- **ESA WorldCover 10 m** — 2020 y 2021, 11 clases, precisión global validada ~75% y 76,7%.
  Licencia CC-BY 4.0, sin restricción de uso, en GeoTIFF optimizado (COG), EPSG:4326.
- **Dynamic World (Google/WRI)** — 10 m, casi en tiempo real. Es el que sirve para *cambio*;
  WorldCover sirve para una foto estable.

### Población y asentamientos
- **GHSL (Centro Común de Investigación de la UE)** — superficie construida, **altura de
  edificios**, volumen y características del asentamiento, a varias resoluciones.
- **WorldPop** — 73 conjuntos anuales armonizados (topografía, clima, luces nocturnas,
  cobertura, agua, infraestructura, áreas protegidas), serie 2015–2020 y hasta 2023 donde la
  fuente lo permite.
→ GHSL con altura de edificios es interesante para estimar densidad construida sin catastro.

### Elevación — contra el hueco de I03
Hoy el atlas usa un modelo de ~30 m. Opciones libres para mejorar: **Copernicus DEM GLO-30**,
**ALOS PALSAR 12,5 m**, **FABDEM** (corregido para quitar edificios y árboles).
→ Verificar licencia de FABDEM antes de usarlo: su uso comercial tiene condiciones aparte.

### Imagen reciente — contra el hueco de I05
**Sentinel-2 (10 m)** y **Landsat**, por catálogo STAC (Copernicus Data Space, Planetary
Computer o AWS Earth Search). Gratis, revisita de pocos días.
→ Es el "después" contra el cual comparar la ortofoto histórica del IGN. No reemplaza la
ortofoto para medir, pero sí para ver qué cambió.

### Otros de utilidad puntual
- **Global Forest Watch / Hansen** — pérdida de cobertura arbórea anual (contraste con MOCUPP).
- **SoilGrids (ISRIC) 250 m** — suelos donde el INTA no tiene cobertura regional.
- **CHIRPS, ERA5, WorldClim, TerraClimate** — lluvia y temperatura, sustitutos libres del IMN.
- **Luces nocturnas VIIRS** — aproximación a actividad económica y a huella urbana nocturna.
- **DesInventar (UNDRR)** — inventario histórico de desastres; ya citado en la matriz para I11.

---

## 4. Qué bloquea traerlas hoy

Dos cosas distintas, que conviene no confundir:

**a) Permisos de red del entorno de trabajo.** Para que un asistente pueda bajar y procesar
estos datos, el dominio tiene que estar habilitado en Settings → Capabilities de la cuenta.
Hoy están bloqueados, entre otros: `geodatos.sinia.go.cr`, `geos1.snitcr.go.cr`,
`geos.snitcr.go.cr`, `aresep.go.cr`, `api.gbif.org`, `geoportal-saracc.cne.go.cr`.
Esto no afecta al atlas en producción — el navegador del usuario sí los alcanza —, solo al
trabajo de preparación.

**b) El bloqueo del propio servidor del SNIT.** Probado el 2026-12-28: `geos1.snitcr.go.cr`
y `geos.snitcr.go.cr` cortan la conexión (respuesta vacía tras el saludo TLS) tanto desde
línea de comandos como desde un navegador real, incluso con el origen correcto. El WMTS de
ortofotos no se pudo leer. Hay que resolverlo antes de contar con I05 y con el DEM del IGN.

---

## 5. Orden sugerido

1. **MOCUPP y MOCUPP Urbano** — oficial, hecho para esto, ya en el SNIT, con precedente de uso
   en un plan regulador aprobado.
2. **MIDEPLAN IDS 2023** — oficial, cierra I28, es una tabla distrital.
3. **RSN catálogo sísmico** — descarga directa, cierra media I13.
4. **Huellas de edificación (Overture o VIDA)** — no oficial, pero es lo único que muestra el
   crecimiento desde 2017. Marcada como referencial.
5. **SINAMOT** — oficial, solo para los cantones costeros.
6. **OIJ por distrito** — insumo nuevo, agregado, nunca por punto.
7. **Patrimonio (CICPC)** — oficial, ~387 puntos, trabajo manual de geocodificación.
