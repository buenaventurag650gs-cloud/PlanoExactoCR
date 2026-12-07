# Fuentes crudas (una vez transcritas a mano)

Esta carpeta recibe las dos tablas que hay que transcribir a mano de los PDF públicos
(ver el documento "OBSERVA.planoexactocr.com — Estructura de desarrollo", sección
"MVP"), antes de correr `scripts/build_indicador_zona.py`:

- `cfia_m2_cantonal.csv` — m² de intención de construcción por cantón y trimestre, del
  [informe de perspectivas del CFIA](https://cfia.or.cr/site/en/estadisticas-e-informes-tecnicos/estadisticas-apc).
  Columnas: `codigo_canton,canton,periodo,m2_cfia`.
- `inec_obras_cantonal.csv` — valor de construcción declarado y área edificada por
  cantón, de las Estadísticas de la Construcción del INEC (el mismo cálculo que usó La
  Nación para comparar el costo por m² entre cantones).
  Columnas: `codigo_canton,canton,periodo,valor_colones,area_m2,m2_aprobados`.

`codigo_canton` es el código de tres dígitos que ya usa `data/cantones.geojson` (campo
`c`: provincia + cantón, ej. `601` = Puntarenas). Mientras estos dos CSV no existan,
`indicador_zona.json` se queda con `estado: "pendiente"` en todas sus filas — el mapa
debe mostrar "sin datos", nunca inventar un valor.
