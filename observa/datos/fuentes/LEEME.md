# Fuentes crudas

- `cfia_cantonal.csv` y `cfia_distrital.csv` — **reales, históricos 2014-2026.**
  Las mismas columnas en los dos niveles: `codigo,nombre,periodo,m2_total,
  m2_habitacional,m2_interes_social,m2_nuevo,proyectos,proyectos_con_niveles,
  niveles_suma`. Se agregan permiso por permiso de los archivos APC del CFIA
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

`codigo_canton` es el código de tres dígitos que ya usa `data/cantones.geojson` (campo
`c`: provincia + cantón, ej. `601` = Puntarenas). `fuga_constructiva` y
`costo_m2_construccion` solo tienen fila en los cantones y periodos donde
`inec_obras_cantonal.csv` trae dato — el resto se queda "sin datos", nunca en cero.
