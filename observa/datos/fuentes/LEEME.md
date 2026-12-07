# Fuentes crudas

- `cfia_m2_cantonal.csv` — **ya transcrito y real.** m² de intención de construcción
  por cantón, año 2025, de la tabla nacional de 84 cantones en la [presentación de
  perspectivas de la construcción 2026 del
  CFIA](https://cfia.or.cr/site/wp-content/uploads/2024/pdf/descargas/perspectivas/presentacion-de-perspectivas-de-la-construccion-2026.pdf).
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

`codigo_canton` es el código de tres dígitos que ya usa `data/cantones.geojson` (campo
`c`: provincia + cantón, ej. `601` = Puntarenas). Mientras `inec_obras_cantonal.csv`
no exista, los dos indicadores de `indicador_zona.json` se quedan con
`estado: "pendiente"` en todas sus filas — el mapa debe mostrar "sin datos", nunca
inventar un valor. (`cfia_m2_cantonal.csv` por sí solo no alcanza para calcular nada:
`fuga_constructiva` necesita restarle el área aprobada del INEC.)
