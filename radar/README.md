# RADAR

Qué va a comprar cada municipalidad de Costa Rica, meses antes de que lo licite.

RADAR sigue la misma plata en tres momentos: cuando **se presupuesta**, cuando **se
anuncia que se va a comprar** y cuando **se gasta**. El producto es verlos juntos, y
sobre todo ver *dónde se rompe la cadena*: presupuestó pero no publicó intención de
compra; publicó intención pero nunca licitó; licitó pero ejecutó una fracción. Cada
salto que no ocurre es el dato.

La cadena completa son cinco momentos, no tres: **0** lo que pidió vs lo que le
aprobaron, **1** lo que planificó, **2** lo que pensó comprar, **3** lo que gastó y
**4** lo que llegó a ser público (La Gaceta). El salto que no ocurre entre cualquiera
de los cinco es el dato.

**Estado:** construidos los cinco momentos — SICOP (momento 2), SIPP (momentos 0, 1 y
3) y La Gaceta (momento 4) — y la ficha por municipalidad que los cruza (pestaña
"Ficha por municipalidad" en la interfaz). Pendiente: Fase D, un buscador único sobre
las tres fuentes.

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

- `index.html` · `app.js` · `estilos.css` — buscador por palabra clave y por monto, la
  tabla de las 84 municipalidades con quién publicó y quién no, y la pestaña de
  búsqueda.
- `ficha.js` — la ficha por municipalidad: los cinco momentos de un mismo cantón, uno
  al lado del otro, con las posibles correspondencias marcadas.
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

## El SIPP — momentos 0, 1 y 3

El SIPP (Sistema de Información sobre Planes y Presupuestos) es la consulta pública de
la Contraloría, en `https://cgrweb.cgr.go.cr/apex/f?p=150210`. Trae lo que SICOP no
tiene: lo que cada municipalidad **presupuestó** (programa, producto, meta, monto
previsto) y lo que de verdad **gastó** (la liquidación trimestral) — y de paso lo que
pidió contra lo que la Contraloría le aprobó (página 11, "momento 0").

A diferencia de SICOP, el SIPP es una aplicación Oracle APEX: el botón de descargar CSV
arma el archivo dentro de la sesión del navegador, no es un enlace fijo que se pueda
pedir con un `GET` cualquiera. Por eso `scripts/radar_sipp.py` maneja un navegador de
verdad (Playwright, con el Chrome que ya trae la máquina) en vez de pedir HTML a mano.
Antes de bajar, filtra por `SubTipo Institución = GOBIERNOS LOCALES` y por año, uno a la
vez, para quedar siempre debajo del tope de 10.000 filas que impone el SIPP.

Dos estructuras que el SIPP reporta distinto y que **no se mezclan**: hasta 2023 la
planificación viene como *objetivo + meta* (página 20); desde 2024, como *producto +
unidad de medida* (página 32).

```sh
python3 scripts/radar_sipp.py                                    # últimos 5 años
python3 scripts/radar_sipp.py --desde-anio 2006 --hasta-anio 2026   # todo el histórico
python3 scripts/radar_sipp.py --paginas 20,28 --desde-anio 2024
python3 scripts/radar_sipp.py --solo-consolidar                  # rearma sipp.json sin bajar
```

Necesita Playwright (`pip install -r scripts/requirements-sipp.txt` y
`playwright install --with-deps chromium`).

**Pendiente — solo corre desde una IP de Costa Rica.** A diferencia de SICOP, el SIPP
(`cgrweb.cgr.go.cr`) rechaza las conexiones que no vienen de una IP costarricense: se
comprobó con `curl` liso (sin Playwright de por medio) que ni los runners de GitHub
Actions ni el espacio de trabajo de Claude logran ni siquiera conectarse — el tiempo se
agota antes de que el servidor responda nada, lo que indica un bloqueo de red, no de la
aplicación. Por eso `.github/workflows/radar_sipp.yml` no tiene todavía un `schedule`
(fallaría siempre) y queda solo con disparo manual, a la espera de correrlo desde algo
con IP de Costa Rica: la propia computadora del usuario, o el servidor que le presta su
hermano para el repositorio central de datos. El bajador de SICOP
(`radar_adquisiciones.py`) no tiene este problema.

```
radar/datos/sipp/bajadas/<fecha>/<página>_<año>.csv   el CSV tal cual vino — NUNCA se sobrescribe
radar/datos/sipp/sipp.json                             manifiesto: metadatos, cantones
                                                        y el índice de dónde está cada
                                                        archivo (planificación pesa
                                                        demasiado para ir en uno solo —
                                                        va partida por año)
radar/datos/sipp/planificacion/<año>.json              momento 1 (y el gastado de cada
                                                        línea, momento 3), un archivo
                                                        por año
radar/datos/sipp/liquidacion.json                      superávit/déficit, todo junto
radar/datos/sipp/aprobaciones.json                     momento 0, todo junto
```

## La Gaceta — momento 4

La Gaceta publica el acto oficial: el reglamento, la convocatoria a audiencia pública,
la tarifa aprobada, la concesión otorgada. Es el único momento que prueba que algo
llegó a ser público de verdad — que no aparezca acá no prueba que no se hizo, prueba
que no se publicó ahí.

A diferencia del SIPP, no hace falta sesión ni navegador: la página del día
(`https://www.imprentanacional.go.cr/gaceta/?date=DD/MM/AAAA`) es HTML público servido
con un `GET` simple, ya estructurado (encabezados de nivel 1 = sección, de nivel 2 y 3
= la municipalidad). `scripts/radar_gaceta.py` recorre esos encabezados y reutiliza el
mismo reconocedor de municipalidades que usa `radar_adquisiciones.py`. Los Alcances
(las ediciones con los reglamentos completos, de cientos de páginas) se listan por
número y enlace al PDF, sin minar su texto: su HTML no tiene la misma estructura de
encabezados.

Dos cuidados que costó encontrar: Word (de donde sale este HTML) a veces envuelve una
sola letra acentuada en su propio `<span>` pegado a la palabra, y convertirlo a texto
plano con un espacio de más partía el nombre ("POÁS" → "PO Á S"); y cuando no hay
edición un día (fin de semana, feriado), el sitio no devuelve una página vacía, repite
el PDF de la última edición — se detecta comparando la fecha del nombre del PDF contra
la fecha pedida.

```sh
python3 scripts/radar_gaceta.py                                   # el día de hoy
python3 scripts/radar_gaceta.py --fecha 17/12/2026                # un día puntual
python3 scripts/radar_gaceta.py --desde 01/01/2025 --hasta 31/12/2026   # backfill
python3 scripts/radar_gaceta.py --solo-consolidar                 # rearma gaceta.json sin bajar
```

En automático lo corre `.github/workflows/radar_gaceta.yml`, todos los días.

```
radar/datos/gaceta/dias/<fecha>.json   lo que se encontró ese día — NUNCA se sobrescribe
radar/datos/gaceta/gaceta.json         lo consolidado que lee la app
```

## La ficha por municipalidad — Fase C

`scripts/radar_ficha.py` junta los cinco momentos ya consolidados (SIPP + SICOP +
Gaceta) y los parte en un archivo liviano por cantón
(`radar/datos/ficha/<cod>.json`), para que la pestaña "Ficha por municipalidad" no
tenga que bajar los 30+ MB de las tres fuentes solo para mostrar una municipalidad.

El cruce entre fuentes es por **nombre de programa presupuestario** (normalizado, sin
el número que lo antecede) y por **palabra clave** (la misma lista de atajos del
buscador de SICOP: plan regulador, estudio tarifario, catastro, zona marítimo
terrestre…). Los dos se marcan siempre como *posible correspondencia*, nunca como
hecho probado: no hay un identificador común entre las tres fuentes.

```sh
python3 scripts/radar_ficha.py
```

Se corre automáticamente al final de los tres bajadores (SICOP, SIPP y Gaceta), para
que la ficha nunca quede desactualizada respecto a lo último que bajó cualquiera de
las tres.
