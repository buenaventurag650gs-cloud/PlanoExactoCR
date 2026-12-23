# Fuentes crudas

- `cfia_cantonal.csv` y `cfia_distrital.csv` — **reales, históricos 2014-2026.**
  Las mismas columnas en los dos niveles: `codigo,nombre,periodo,m2_total,
  m2_habitacional,m2_interes_social,m2_nuevo,m2_habitacional_nuevo,
  m2_habitacional_casa,m2_habitacional_apartamento,m2_agroindustrial,m2_comercial,
  m2_deportivo,m2_industrial,m2_institucional,m2_obras_complementarias,m2_religioso,
  m2_salud,m2_sanitario,m2_turistico,m2_urbanistico,m2_otros_obra,proyectos,
  proyectos_con_niveles,niveles_suma`. Las columnas `m2_<obra>` desglosan `m2_total`
  por el tipo de obra que declara el CFIA (12 categorías estables más
  `m2_otros_obra` para cualquier categoría rara que aparezca; verificado que, salvo
  redondeo, siempre suman exactamente `m2_total`). `m2_habitacional_casa` y
  `m2_habitacional_apartamento` desglosan, dentro de `m2_habitacional`, cuánto es
  casa/cabaña unifamiliar vs. apartamento/condominio (columna `SubObra`). Se agregan
  permiso por permiso de los archivos APC del CFIA
  ([estadísticas APC](https://cfia.or.cr/site/estadisticas-e-informes-tecnicos/estadisticas-apc/)),
  con `scripts/actualizar_cfia_apc.py`. 2026 va marcado como parcial (enero-octubre).
  Verificado: sumar el área de 2025 por cantón reproduce exactamente los m² que el
  CFIA ya publicó (San José 533 880 m², Escazú 253 329 m²), y la suma de los
  distritos de cada cantón cuadra con el total cantonal salvo 185 m² en todo el
  histórico, que son dos distritos inexistentes digitados por el CFIA
  (Coronado/San Antonio y San José/San José).

  Tres decisiones del script que conviene conocer, todas explicadas en su encabezado:
  la columna `Niveles` no son los pisos de cada fila sino un peso cuya suma por
  proyecto da los pisos; la vivienda de interés social se identifica por la subobra
  y **no** por la columna `Exonerado`, que también cubre escuelas, puentes y
  carreteras; y toda la serie se arma sobre la geografía de hoy, así que Río Cuarto,
  Puerto Jiménez y Monteverde aparecen como cantones propios también en los años en
  que el CFIA todavía los archivaba bajo Grecia, Golfito y Puntarenas.

- `inec_obras_cantonal.csv` — **real, pero discontinuo: 2016, 2017, 2018, 2023 y 2024.**
  El dato cantonal que el INEC no publica suelto (ver nota histórica más abajo) sí lo
  publica el MIVAH, procesado: el **Compendio Estadístico de Vivienda**, en su
  capítulo de "Construcción habitacional en Costa Rica", trae un cuadro por cantón de
  número de obras, área y valor de la *vivienda nueva* (no remodelación ni
  ampliación), citando como fuente al INEC. Cada edición solo reporta el cantonal del
  año que le corresponde — no hay un cuadro histórico por cantón en una sola edición —
  así que el histórico se arma juntando las ediciones disponibles:
  [2025](https://www.mivah.go.cr/Documentos/estadisticas/compendio_estadistico/Compendio_Estadistico_Vivienda_2025.xlsx)
  (año 2024),
  [2024](https://www.mivah.go.cr/Documentos/estadisticas/compendio_estadistico/Compendio_Estadistico_Vivienda_2024-Ver-dic-2025.xlsx)
  (año 2023),
  [2018](https://www.mivah.go.cr/Documentos/estadisticas/compendio_estadistico/Compendio_Estadistico_2018.xlsx),
  [2017](https://www.mivah.go.cr/Documentos/estadisticas/compendio_estadistico/Compendio_Estadistico_2017.xlsx) y
  [2016](https://www.mivah.go.cr/Documentos/estadisticas/compendio_estadistico/Compendio_Estadistico_2016.xlsx).
  El MIVAH no publicó compendio en 2019-2022 (no es un hueco de descarga, la edición
  no existe) y tampoco hay ediciones previas a 2016 con este cuadro desagregado por
  cantón. Se arma con `scripts/construir_inec_obras.py`.

  Año de referencia recomendado: **2024** (la edición 2025, la más reciente, con
  geografía completa de 84 cantones). 2016-2018 y 2023 quedan como el resto de la
  serie, útiles para comparar en el tiempo pero con menos cantones (Río Cuarto,
  Monteverde y Puerto Jiménez todavía no existían como cantón propio en esos años, así
  que su construcción queda contada dentro de Grecia, Puntarenas y Golfito).

  Dos cantones cambiaron de nombre oficial entre la edición y hoy y el MIVAH nunca
  actualizó el rótulo de la tabla (mismo cantón, mismo código): "Alfaro Ruiz" es hoy
  Zarcero, "Valverde Vega" es hoy Sarchí y "Aguirre" es hoy Quepos — resueltos con un
  alias en el script, igual que con el CFIA.

  Columnas: `codigo_canton,canton,periodo,obras,area_m2,valor_colones,m2_aprobados`
  (`m2_aprobados` repite `area_m2`; es el nombre que espera
  `scripts/build_indicador_zona.py`). `valor_colones` ya está normalizado a colones
  corrientes (las ediciones 2016-2017 lo publican en millones; 2018, 2023 y 2024, en
  miles).

  Nota histórica sobre el INEC directo: el INEC sí mide esto por cantón a nivel de
  permiso individual (confirmado en el catálogo de microdatos de su "Estadísticas de
  la Construcción"), pero solo publica el agregado por **provincia** en su Anuario
  (Cuadros 5.17 y 5.18) — nunca por los 84 cantones sueltos. Las cifras cantonales que
  aparecen en prensa (La Nación, El Financiero) vienen de cortes especiales que esos
  medios le pidieron al INEC, no de un archivo público descargable. El Compendio del
  MIVAH evita ese problema porque ya es un corte cantonal público y descargable.

- `valor_terreno_cantonal.csv` — **real, histórico discontinuo 2007-2009 y 2015-2022.**
  Mediana de US$/m² de terreno por cantón y año, agregada de ~69 300 puntos de
  muestra georreferenciados del ONT (Ministerio de Hacienda): dos servicios
  ArcGIS REST separados de los polígonos de zonas homogéneas (esos no tienen
  año — son la plataforma vigente, no una serie histórica):
  `Referencias_Valor_2007_2009` (33 350 puntos, 2007-2009) y
  `Referencias_Valor_terreno` / capa "Muestras_Total" (35 954 puntos,
  2015-2022). No cubre 2010-2014, 2019 ni 2023-2026 — esos huecos quedan
  `pendiente`, no se interpolan. Se arma con `scripts/actualizar_valor_terreno.py`.
  Se usa la mediana (no el promedio) porque el valor por punto va de ~US$0.24
  a más de US$14 000/m² (zonas comerciales atípicas) y el promedio se deja
  arrastrar por esos extremos. Columnas:
  `codigo_canton,canton,periodo,valor_usd_m2,muestras`.

- `valor_terreno_distrital.csv` — **la misma serie de arriba, pero por distrito.**
  Cada punto de muestra del ONT trae el distrito; simplemente no se estaba usando.
  Lo arma `scripts/construir_plusvalia.py` en la misma corrida que los dos de abajo.
  Columnas: `codigo_distrito,distrito,periodo,valor_usd_m2,muestras`.

- `plusvalia_cantonal.csv` / `plusvalia_distrital.csv` — **real, una sola fila por
  zona (no es una serie).** Cuánto subió por año el valor del terreno entre el
  levantamiento viejo del ONT y el nuevo. Lo arma `scripts/construir_plusvalia.py`
  con los mismos ~69 300 puntos.

  Por qué va anualizado y no como porcentaje total: el ONT no levanta el país
  entero cada año, lo hace **cantón por cantón en fechas distintas**, así que
  ningún año tiene cobertura nacional (2009 tiene 43 cantones, 2015 tiene 9, 2022
  tiene 3). Pero cada cantón sí tiene su propio par — La Unión es 2007→2020,
  Alvarado 2008→2016, Palmares 2009→2016 — y comparar un +228 % de 13 años contra
  un +575 % de 8 años no dice nada. Anualizado sí son comparables.

  Cobertura real: 81 de 84 cantones y 456 de 494 distritos, con el mínimo de 10
  muestras en cada punta; lo que no llega queda fuera del CSV, no se rellena.

  Tres cuidados al leerlo, que también están en la ficha de cada indicador en
  `observa/app.js`:
  1. Es cambio **nominal en dólares**: parte de ese porcentaje es inflación del
     propio dólar (entre 2008 y 2022 perdió cerca de un tercio de su poder de
     compra), no plusvalía. No se descuenta aquí, se declara.
  2. **Efecto del punto de partida**: las zonas que más suben en porcentaje son
     casi siempre las que arrancaron más baratas (hay un distrito que pasa de
     US$1,2 a US$24,7/m² = +35 %/año y sigue siendo terreno barato). Por eso el
     CSV trae `valor_base_usd_m2` y se publica como indicador aparte
     (`valor_terreno_base`): el porcentaje solo, sin el nivel al lado, engaña.
  3. Son valores de **referencia del ONT para el impuesto de bienes inmuebles**,
     levantados con muestras de mercado pero no son precios de venta.

  La columna `cambio_relativo_pp` es la más interesante: puntos porcentuales por
  año por encima o por debajo de la mediana del país en el mismo ejercicio.
  Separa la zona que subió porque todo subió, de la que se valorizó de verdad.
  Columnas: `codigo_*,<zona>,anio_base,anio_final,lapso_anios,valor_base_usd_m2,
  valor_final_usd_m2,muestras_base,muestras_final,cambio_anual_pct,cambio_relativo_pp`.

- `zonas_homogeneas_vigente.csv` / `zonas_homogeneas_historico.csv` /
  `valor_terreno_ont_cantonal.csv` / `valor_terreno_ont_distrital.csv` —
  **el seguimiento propio de OBSERVA hacia adelante, en ₡/m².** Los dos bloques
  de arriba (`valor_terreno_*` y `plusvalia_*`) dependen de que el ONT publique
  puntos de muestra con año, y esa fuente no se actualiza desde 2022. Para seguir
  construyendo historia a partir de ahora, `scripts/historizar_zonas_homogeneas.py`
  se corre una vez al mes (ver `actualizar_observa.yml`) y compara la foto VIGENTE
  de las 8 942 zonas homogéneas (`Zonas_Homogeneas_ONT`, la plataforma oficial que
  Hacienda redibuja sin dejar rastro de versiones anteriores) contra la corrida
  anterior:
  - `zonas_homogeneas_vigente.csv` — la foto de hoy, se sobrescribe entera cada
    corrida. Columnas: `concatenado,codigo_distrito,codigo_canton,cod_zonah,
    nombre_zonah,tipo_de_uso,categorizada,valor_crc_m2`.
  - `zonas_homogeneas_historico.csv` — bitácora que **solo crece**: una fila por
    cada zona que cambió de valor respecto a la corrida anterior (nunca se borra
    ni se reescribe una fila vieja). Columnas: `fecha_deteccion,concatenado,
    codigo_distrito,codigo_canton,nombre_zonah,tipo_de_uso,categorizada,
    valor_anterior_crc_m2,valor_nuevo_crc_m2`.
  - `valor_terreno_ont_cantonal.csv` / `valor_terreno_ont_distrital.csv` — mediana
    de ₡/m² por cantón/distrito; un periodo (año-mes) nuevo **solo cuando esa
    mediana cambió** desde la última vez que se guardó, no cada mes. Es lo que
    entra al mapa como el indicador `valor_terreno_ont_vigente`.

  Cuidado: la fecha guardada es la fecha en que **este robot detectó** el cambio,
  no la fecha real en que Hacienda lo publicó (esa no viene en el servicio); con
  corrida mensual el margen de error es de hasta un mes. Y son colones, no
  dólares — no se mezcla con `valor_terreno_mercado`/`plusvalia_*`, que vienen de
  una fuente distinta (los puntos de muestra, en US$).

- `deficit_mivah_cantonal.csv` / `deficit_mivah_distrital.csv` — **real, foto única del
  Censo 2011.** Déficit habitacional por cantón y distrito, del MIVAH
  ("Compendio de Indicadores de Vivienda", hoja de déficit habitacional
  2011), arma `scripts/construir_deficit_mivah.py` desde
  `.cache/mivah/deficit_canton_distrito_2011.xls` (archivo `.xls` binario, se
  lee con `xlrd`). Columnas: `codigo_canton`/`codigo_distrito`, `canton`/`distrito`,
  `periodo` (siempre "2011"), `dh` (déficit habitacional, viviendas), `peso_dh`
  (% de hogares en déficit), `cuantitativo` (hogares que necesitan vivienda nueva),
  `cualitativo` (viviendas con carencias que se pueden reparar), `total_viviendas`,
  `total_hogares`, `mal_estado`, `regular_hacinamiento`, `bueno_hacinamiento`.
  Verificado contra los encabezados reales de la hoja del MIVAH: `dh` = `cuantitativo`
  + `cualitativo`, y `cualitativo` = `mal_estado` + `regular_hacinamiento` +
  `bueno_hacinamiento` — las tres son viviendas CON déficit cualitativo (el nombre
  "bueno_hacinamiento" engaña: es "viviendas en buen estado físico, pero con
  hacinamiento", no viviendas sin problema).

  Es una sola foto de 2011, no una serie — el INEC no ha vuelto a publicar el déficit
  desagregado a distrito desde entonces (las Estimaciones 2022 que usa el Atlas para
  el déficit *cualitativo* sí son más recientes, pero el *cuantitativo* solo existe a
  nivel de distrito en este Censo 2011).

  El archivo fuente trae un cuadro por cantón: una columna de total cantonal seguida
  de una columna por cada uno de sus distritos. El parser usa un algoritmo de
  "lookahead" (consume columnas de distrito hasta que el nombre de la siguiente
  columna calza con el siguiente cantón de la lista) en vez de contar distritos de
  antemano, porque varios distritos de hoy no existían en 2011 (ej. Jaris en Mora,
  Quitirrisí en Mora, La Victoria en Jiménez, Matambú en Hojancha) — esos quedan sin
  fila, no en cero. Tres cantones tampoco existían como tales en 2011 — Río Cuarto
  (216), Monteverde (612) y Puerto Jiménez (613) — su territorio está contado dentro
  del total de su cantón madre (Grecia, Puntarenas y Golfito respectivamente) pero no
  se desagrega a nivel de distrito porque el Censo no lo permite sin inventar un
  reparto. Dos cantones (San José: "León Cortés") y unos pocos distritos (Pejibaye de
  Jiménez = hoy Pejivalle; Varablanca de Heredia = hoy Vara Blanca; Rincón Sabanilla
  de San Pablo = hoy Rincón de Sabanilla; además de dos erratas de la fuente:
  "Veintisiete de abrl" y "Puente Carrillo") se renombraron o traen errores de tipeo
  — se mapean con un `ALIAS_CANTON`/`ALIAS_DISTRITO` en el script, este último
  indexado por (cantón, nombre) porque "Pejibaye" también es el nombre real y
  correcto de un distrito de Pérez Zeledón. El script termina con una verificación
  automática (suma de distritos vs. total del cantón); las únicas diferencias que
  quedan son exactamente el déficit de los tres cantones sin desagregar arriba.

  El déficit **cuantitativo** por distrito (`deficit_mivah_distrital.csv` →
  `scripts/build_deficit_cuantitativo_geojson.py` → `atlas/datos/deficit_cuantitativo_distrital.geojson`)
  ya está conectado al Atlas como capa nueva (llena el hueco que M8.6 tenía
  documentado). Las 9 columnas (`dh`, `peso_dh`, `cuantitativo`, `cualitativo`,
  `mal_estado`, `regular_hacinamiento`, `bueno_hacinamiento`, `total_viviendas`,
  `total_hogares`) también están conectadas como indicadores de OBSERVA, cantón y
  distrito, bajo la fuente "MIVAH (Censo 2011)" — ver `scripts/build_indicador_zona.py`.

`codigo_canton` es el código de tres dígitos que ya usa `data/cantones.geojson` (campo
`c`: provincia + cantón, ej. `601` = Puntarenas). `fuga_constructiva` y
`costo_m2_construccion` solo tienen fila en los cantones y periodos donde
`inec_obras_cantonal.csv` trae dato — el resto se queda "sin datos", nunca en cero.

- `poblacion_distrital.csv` y `poblacion_cantonal.csv` — **proyección, no conteo
  real.** Población adscrita a EBAIS por distrito, 2019-2050, según el export que el
  usuario ya tenía del Dashboard de Población Adscrita de la CCSS
  (`scripts/ref/ccss_pob_serie.json`; también existe `ccss_2019_2050.json` con la
  pirámide de edad por distrito/año, sin usar todavía). "Adscrita a EBAIS" es, en la
  práctica, el territorio que cubre cada ATAP, así que esta serie es lo que el
  usuario pedía como "dashboard de la Caja" para datos demográficos: no hay, aparte
  de esto, ningún archivo separado con el nombre "ATAP" en los insumos. El cantonal
  es la suma de los distritos del cantón. Se arma con
  `scripts/construir_poblacion_ccss.py`, que resuelve 3 variantes de nombre entre el
  export de la CCSS y `data/distritos.geojson` (San Isidro de Alajuela, Pejibaye de
  Jiménez → Pejivalle, Varablanca de Heredia → Vara Blanca — las dos últimas ya
  conocidas de `deficit_mivah_distrital.csv`, ver arriba); de los 494 distritos
  oficiales, 492 tienen esta serie.

- `indice_construccion_cantonal.csv` y `indice_construccion_distrital.csv` —
  Índice de Precios de Edificios e Índice de Precios de Viviendas de Interés
  Social, boletín mensual "IPCONS" del INEC (inec.cr → Buscar → "índices de
  precios de la construcción" → tipo "Resultado" → el más reciente trae
  "Formatos: XLSX"). **Es un dato NACIONAL único: el INEC no lo desglosa por
  cantón ni distrito.** Por eso estos dos CSV repiten el mismo valor en las 84
  filas de cantón / 494 de distrito de cada periodo — no es un error, es cómo
  se decidió mostrarlo en el mapa (una sola tonalidad en todo el país, pero
  disponible en el selector, la ficha y el historial de cualquier zona, igual
  que los demás indicadores). Se arma con `scripts/construir_ipcons.py`, que
  trae instrucciones en su docstring para agregar el boletín de cada mes nuevo.

  Se descarta explícitamente la idea original de extraer esto del PDF
  trimestral del CFIA ("informe de coyuntura económica"): ese PDF solo trae
  los valores sueltos en prosa y las series completas como gráficas (no como
  tabla), así que no es una fuente extraíble de forma confiable. El Excel
  mensual del INEC sí trae una tabla limpia (hoja "Cuadro 1"), y es además la
  fuente primaria real de estos dos índices — el BCCR, cuya plataforma de
  Indicadores Económicos está pausada durante su migración a sdd.bccr.fi.cr
  (ver tareas de OBSERVA), solo las republicaba.

  Por ahora solo hay un periodo cargado (2026-11, el boletín más reciente al
  momento de conectar esto); los meses anteriores con la base vigente
  (febrero 2025 en adelante) se pueden agregar después, uno por uno, siguiendo
  las instrucciones del script.
