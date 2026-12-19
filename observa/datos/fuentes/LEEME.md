# Fuentes crudas

- `cfia_m2_cantonal.csv` — **real, histórico 2014-2026.** m² de intención de
  construcción por cantón y año, agregados directamente de los archivos APC
  del CFIA (permiso por permiso: cantón, distrito, fecha, tipo de obra, área
  en m²), descargados de
  [cfia.or.cr/site/estadisticas-e-informes-tecnicos/estadisticas-apc](https://cfia.or.cr/site/estadisticas-e-informes-tecnicos/estadisticas-apc/).
  Se arma con `scripts/actualizar_cfia_apc.py`. 2026 queda marcado como parcial
  (enero-octubre) porque el CFIA todavía no cierra el año. Verificado: sumar el
  área del Excel de 2025 por cantón reproduce exactamente los m² que el CFIA ya
  publicó en su lámina de perspectivas 2026 (ej. San José 533 880 m², Escazú
  253 329 m²) — no es un cálculo propio, es la misma fuente desagregada.
  Columnas: `codigo_canton,canton,periodo,m2_cfia`.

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
