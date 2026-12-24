# RADAR

Qué va a comprar cada municipalidad de Costa Rica, meses antes de que lo licite.

RADAR sigue la misma plata en tres momentos: cuando **se presupuesta**, cuando **se
anuncia que se va a comprar** y cuando **se gasta**. El producto es verlos juntos, y
sobre todo ver *dónde se rompe la cadena*: presupuestó pero no publicó intención de
compra; publicó intención pero nunca licitó; licitó pero ejecutó una fracción. Cada
salto que no ocurre es el dato.

**Estado:** está construido el momento 2 (programa de adquisiciones en SICOP). Los
momentos 1 y 3 (SIPP de la Contraloría) vienen después.

## De dónde salen los datos

Consulta pública de SICOP, sin usuario y sin sesión. Son dos direcciones:

| | |
|---|---|
| Listado | `https://www.sicop.go.cr/portal/ap/PT_ListadoProgramaAdquisicionesView.jsp` |
| Detalle | `https://www.sicop.go.cr/portal/ap/PT_DetalleProgramaAdquisicionesView.jsp` |

El listado es un formulario **GET**: se le pasa `publicationDt1`, `publicationDt2`
(DD/MM/AAAA), `page_size` (máximo 100) y `page_no`. Devuelve una fila por documento
publicado; el identificador interno va escondido en el enlace de la fila, dentro de
`fn_consultProgram(<id>)`.

El detalle es otro **GET**, con `program_id=<id>`. Devuelve el documento completo: la
cabecera (institución, encargado, fechas, asunto) y una fila por línea del programa.
Cada campo vive en un `<input>` deshabilitado cuyo nombre termina en un número interno
(`cateNmSaved9518633`), y por ese número se agrupan las líneas.

Campos por línea, que son los que pide el artículo 80 del reglamento a la Ley 9986:

| Campo en SICOP | Qué es |
|---|---|
| `projectSaved` | Programa o proyecto responsable. En municipalidades viene como texto (`3-1 Gestion Vial`), que es el programa presupuestario — el puente hacia el SIPP. |
| `cateIdSaved` | Código de clasificación de SICOP |
| `cateNmSaved` | Nombre del bien o servicio según el catálogo |
| `estimatedAmountSaved` | Monto estimado |
| `subIdSaved` | Objeto del gasto |
| `financial_extSaved` / `arg_fondoCdSaved` | Fuente de financiamiento (el nombre del campo **cambia** entre instituciones) |
| `periodStartSaved` | Periodo estimado de inicio del concurso (MM-AAAA) |
| `commentsSaved` | La descripción que escribió la institución. Es el campo que de verdad dice qué van a comprar. |

## Cómo se baja

```sh
python3 scripts/radar_adquisiciones.py                        # del 1 de enero a hoy
python3 scripts/radar_adquisiciones.py --desde 01/01/2026 --hasta 31/12/2026
python3 scripts/radar_adquisiciones.py --limite 5             # para probar
python3 scripts/radar_adquisiciones.py --todas-las-instituciones
```

Solo biblioteca estándar de Python, sin dependencias. En automático lo corre
`.github/workflows/radar_adquisiciones.yml`: **todos los días en enero** (que es cuando
la ley obliga a publicar) y **los lunes** el resto del año, para cazar las
modificaciones.

## Dónde queda lo bajado

```
radar/datos/bajadas/<fecha>.json   la bajada tal cual — NUNCA se sobrescribe
radar/datos/programas.json         lo consolidado que lee la app
```

Las bajadas son el archivo histórico: es la única forma de comparar un año contra otro
y de ver qué cambió entre una modificación y la siguiente. Si una corrida trae
exactamente lo mismo que la anterior no se guarda una copia idéntica. Las bajadas no se
publican como parte del sitio (`.assetsignore`), para que el Worker quede liviano.

`programas.json` se arma juntando **todas** las bajadas: de cada serie de documento se
queda con la versión más alta, y guarda la lista de versiones anteriores con su fecha.

## Dos avisos que no se pueden quitar

1. **Es una intención, no una venta.** El artículo 31 dice expresamente que publicar el
   programa no implica compromiso de contratar. La interfaz lo muestra siempre, y RADAR
   no calcula puntajes de probabilidad.
2. **No está todo.** Quedan fuera las contrataciones directas de escasa cuantía y las de
   urgencia. La cobertura es parcial y se dice en pantalla.

El texto de ambos avisos viaja **dentro** del JSON, para que el dato no pueda mostrarse
sin ellos.

## La app

- `index.html` · `app.js` · `estilos.css` — buscador por palabra clave y por monto, más
  la tabla de las 84 municipalidades con quién publicó y quién no.
- `metodologia.html` — de dónde sale cada dato y qué no cubre.
- `tema.js` — modo claro/oscuro, el mismo de las demás apps de la familia.
- `worker.js` · `wrangler.toml` — Worker aparte en `radar.planoexactocr.com`, con el
  acceso compartido de `../app-acceso.js` sobre el D1 `planoexactocr-usuarios`.

El diseño sale de `assets/familia.css`, común a toda la familia. El acento de RADAR es
**añil** (`data-app="anil"`).

La búsqueda corre a la vez sobre la descripción escrita por la municipalidad, el nombre
del catálogo y el programa presupuestario, sin tildes, con todas las palabras del
término. El código contable por sí solo no distingue un plan regulador de cualquier otra
consultoría: por eso manda el texto.
