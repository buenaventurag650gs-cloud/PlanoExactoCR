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

- `inec_obras_cantonal.csv` — **pendiente.** Necesita valor de construcción declarado
  y área edificada por cantón. El INEC sí mide esto por cantón a nivel de permiso
  individual (confirmado en el catálogo de microdatos de su "Estadísticas de la
  Construcción"), pero solo publica el agregado por **provincia** en su Anuario
  (Cuadros 5.17 y 5.18) — nunca por los 84 cantones. Las cifras cantonales que
  aparecen en prensa (La Nación, El Financiero) vienen de cortes especiales que esos
  medios le pidieron al INEC, no de un archivo público descargable, y no cubren el
  mismo periodo ni las mismas variables entre sí — no se pueden combinar sin fabricar
  un cálculo que no es real.

  Ver `solicitud-inec.md`: ahí está el borrador de correo ya listo para pedirle este
  corte directamente al INEC (Unidad de Estadísticas Económicas). En cuanto llegue la
  respuesta, el archivo se arma con columnas
  `codigo_canton,canton,periodo,valor_colones,area_m2,m2_aprobados`.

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
`c`: provincia + cantón, ej. `601` = Puntarenas). Mientras `inec_obras_cantonal.csv`
no exista, `fuga_constructiva` y `costo_m2_construccion` se quedan con
`estado: "pendiente"` en todas sus filas — el mapa debe mostrar "sin datos", nunca
inventar un valor. (`cfia_m2_cantonal.csv` por sí solo no alcanza para calcular
`fuga_constructiva`: necesita restarle el área aprobada del INEC.)
