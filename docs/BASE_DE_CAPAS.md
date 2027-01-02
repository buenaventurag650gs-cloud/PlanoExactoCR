# La base propia de capas

Nuestra copia de las capas oficiales, con su historial. Sirve para dos cosas: que el Atlas
siga dibujando aunque el servidor del gobierno esté caído, y poder ver cómo cambió una capa
con el tiempo (la mancha urbana de hace tres años, por ejemplo).

## Por qué existe

El 1 de enero de 2027, `geos.snitcr.go.cr` estuvo caído el día entero (error 520) y
`geos1pne.sirefor.go.cr` contestaba con el texto `ERROR :(`. Ese día no salió completa ni la
lámina más simple de Alajuelita: hasta el mapa de división político-administrativa depende de
los límites distritales, que venían de ahí.

El problema de fondo no era la caída —eso va a volver a pasar— sino que el Atlas le pedía
cada capa al gobierno **en el momento exacto de dibujar**, y además **cantón por cantón**: la
misma capa nacional se bajaba hasta 82 veces y nunca se tenía completa.

## Cómo funciona

Un robot corre **el día 1 de cada mes** (`.github/workflows/recolectar_capas.yml`) y, para
cada capa de `data/capas_nacionales.json`:

1. La baja **completa**, de todo el país, de tanda en tanda (los servidores del SNIT se
   atoran con pedidos grandes).
2. La ordena siempre igual y le calcula una huella digital.
3. Compara esa huella con la de la versión que ya teníamos:
   - **Igual** → no hay nada nuevo. Solo anota que revisó. No escribe ni un byte.
   - **Distinta** → es versión nueva: pasa a ser la vigente y **la anterior se va al
     historial**, fechada con el día en que se detectó el cambio.
   - **El servidor falla** → no toca nada. La vigente sigue siendo la vigente.

La mayoría de los meses no va a encontrar cambios, y eso es lo correcto.

> **Ojo con las fechas:** la fecha que se guarda es el día en que el robot **detectó** el
> cambio, no el día en que la institución lo publicó (eso no viene en el servicio). Corriendo
> una vez al mes, el margen es de hasta un mes.

## Dónde queda todo

En el balde R2 `planoexactocr-capas`, que ya existía para las copias por cantón:

```
nacional/catalogo.json                             índice de todo
nacional/<capa>/actual.geojson.gz                  la versión vigente
nacional/<capa>/historial/<AAAA-MM-DD>.geojson.gz  las anteriores
```

## Cómo lo usa el Atlas

Al arrancar pide `/capas/catalogo` y se fija qué capas ya están recolectadas. Para esas, las
pide a la base propia; para el resto sigue pidiéndolas en vivo, igual que siempre. **No hay
que tocar nada cuando se recolecta una capa nueva**: el Atlas la empieza a usar solo.

Si la base propia contesta que no tiene una capa, el Atlas se va al camino de siempre sin que
el usuario note nada.

Puntos de lectura (en `atlas/geoproxy.js`):

| Para qué | Dirección |
|---|---|
| Ver qué hay guardado | `/capas/catalogo` |
| La versión vigente de una capa | `/capas/nacional?capa=red-hidrica` |
| Solo un pedazo (un cantón) | `/capas/nacional?capa=red-hidrica&bbox=-84.2,9.8,-84.0,10.0` |
| Una versión vieja | `/capas/nacional?capa=red-hidrica&fecha=2026-12-01` |

## Por qué el robot pasa por nuestro propio Worker

`geos.snitcr.go.cr` —de donde salen seis de las nueve capas— **no atiende tráfico que venga
de servidores en la nube**: corta la conexión sin contestar nada. Comprobado desde el runner
de GitHub el 2 de enero de 2027, y no se arregla mandando un user-agent propio.

Por eso el robot, cuando el camino directo no funciona, reintenta a través de
`atlas.planoexactocr.com/geoproxy`, que es por donde el Atlas consulta esos mismos servidores
todos los días. Conviene tenerlo presente: si alguna vez se quiere mover este robot a otro
lado, ese rodeo tiene que seguir existiendo.

## Lo único que hay que hacer a mano: las llaves de R2

El robot corre en GitHub y necesita permiso para escribir en R2. Hay que crear esa llave una
sola vez.

**En Cloudflare:**

1. Entrar al panel → **R2** → **Manage R2 API Tokens** → **Create API token**.
2. Permiso: **Object Read & Write**.
3. Limitarlo al balde `planoexactocr-capas` (no a toda la cuenta).
4. Al crearlo muestra tres datos **una sola vez**. Copiarlos antes de cerrar:
   - **Access Key ID**
   - **Secret Access Key**
   - El **Account ID** (también aparece en la página principal de R2)

**En GitHub** (el repositorio → Settings → Secrets and variables → Actions → New repository
secret), crear tres secretos con estos nombres exactos:

| Nombre | Qué se pega |
|---|---|
| `R2_ACCOUNT_ID` | el Account ID |
| `R2_ACCESS_KEY_ID` | el Access Key ID |
| `R2_SECRET_ACCESS_KEY` | el Secret Access Key |

Sin esos tres, el robot falla al intentar guardar (descarga y compara bien, pero no puede
escribir).

## Cómo dispararlo a mano

En GitHub → pestaña **Actions** → **Recolectar capas oficiales** → **Run workflow**. Acepta
dos cosas:

- **capa**: para recolectar una sola (por ejemplo `red-hidrica`). Vacío = todas.
- **ensayo**: descarga y compara, pero no escribe nada. Sirve para probar sin riesgo.

Desde la terminal es lo mismo:

```bash
python3 scripts/recolectar_capas.py --ensayo              # probar sin escribir
python3 scripts/recolectar_capas.py --capa red-hidrica    # una sola
python3 scripts/recolectar_capas.py                       # todas
```

## Qué capas están adentro

Las nueve de la primera tanda están en `data/capas_nacionales.json`: límites distritales, uso
urbano, cultivos, red hídrica, vías, edificaciones, áreas silvestres protegidas, humedales y
cobertura forestal 2023.

Dos quedaron fuera a propósito, anotadas en ese mismo archivo:

- **Curvas de nivel 10m** — a escala nacional es de lejos la más pesada del catálogo. Hay que
  medirla antes y decidir si se guarda entera o partida por provincia; meterla en la primera
  tanda arriesgaba que se cayera la corrida completa.
- **Cobertura y usos de la tierra 2021 (REDD)** — ese servicio solo entrega imagen, no los
  polígonos. No se puede guardar como datos sin conseguir el archivo fuente por otra vía.

Para agregar una capa: copiar un bloque en `data/capas_nacionales.json`. El `slug` es el
nombre de la carpeta y **no se cambia nunca** una vez creado, porque es lo que une la capa
con su historial.

## Cuánto va a costar

R2 cobra por lo guardado, no por lo que se lee. Las nueve capas comprimidas deberían andar
por debajo de 1 GB; guardando una versión nueva cada vez que cambie algo, diez años de
historial se mantienen en el orden de unos pocos dólares al mes. Como el robot solo escribe
cuando hay cambios de verdad, el historial crece despacio.
