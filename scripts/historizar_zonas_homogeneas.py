#!/usr/bin/env python3
"""Robot mensual: detecta cambios en las Zonas Homogéneas del ONT y los guarda.

QUÉ PROBLEMA RESUELVE
----------------------
Hacienda publica una sola foto VIGENTE de las 8 942 zonas homogéneas
(Zonas_Homogeneas_ONT): cuando actualiza el valor de un cantón, redibuja esa
zona encima de la anterior y no deja rastro de cuánto valía antes ni cuándo
cambió. construir_plusvalia.py ya resolvió el histórico HASTA HOY con los
puntos de muestra que el ONT publicó entre 2007 y 2022 (que sí traen año) --
pero esa fuente no se actualiza más allá de 2022.

Este script es el reemplazo hacia ADELANTE: en vez de depender de que
Hacienda publique puntos con año, este robot mismo construye el histórico,
comparando cada corrida contra la anterior y guardando una copia nueva SOLO
de lo que cambió. Se corre una vez al mes (ver
.github/workflows/actualizar_observa.yml); como Hacienda actualiza
cantón por cantón y sin calendario fijo (lo hace público vía La Gaceta,
cantón por cantón, en fechas distintas -- no hay una fecha nacional), la
mayoría de los meses no va a encontrar cambios, y eso es correcto: no escribe
nada si no hay nada nuevo.

QUÉ ESCRIBE
-----------
  zonas_homogeneas_vigente.csv     Estado actual de las 8 942 zonas (se
                                    sobrescribe entero cada corrida). Sirve
                                    para comparar la próxima vez Y para que
                                    git muestre, en su propio historial de
                                    commits, exactamente qué zona cambió y
                                    cuándo (git log -p de este archivo).
  zonas_homogeneas_historico.csv   Bitácora que SOLO crece: una fila por cada
                                    zona que cambió de valor respecto a la
                                    corrida anterior (o que es nueva), con la
                                    fecha en que este robot lo detectó. Nunca
                                    se borra ni se reescribe una fila vieja.
  valor_terreno_ont_cantonal.csv   Mediana de ₡/m2 por cantón, un periodo
  valor_terreno_ont_distrital.csv  (año-mes) por cada vez que esa mediana
                                    cambió -- esto es lo que entra al mapa de
                                    OBSERVA vía build_indicador_zona.py.

CUIDADOS
--------
- La fecha que se guarda es la fecha en que ESTE ROBOT detectó el cambio,
  no la fecha real en que Hacienda lo publicó (esa no viene en el servicio).
  Si el robot corre mensualmente, el margen de error es de hasta un mes.
- Es el valor VIGENTE para impuesto de bienes inmuebles (plataforma de
  valores del ONT), no un precio de venta observado.
- Son colones (₡/m2), a diferencia de valor_terreno_mercado/plusvalia_* (que
  vienen en US$/m2 de una fuente distinta, los puntos de muestra). No se
  mezclan ni se convierte una unidad a la otra.
- La primera corrida no tiene con qué comparar: toda zona cuenta como
  "primera captura", no como "cambio" (columna valor_anterior vacía).
"""
import csv
import json
import statistics
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timezone
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
CANTONES_GEOJSON = RAIZ / "data" / "cantones.geojson"
DISTRITOS_GEOJSON = RAIZ / "data" / "distritos.geojson"
FUENTES = RAIZ / "observa" / "datos" / "fuentes"

SERVICIO = "https://sig.hacienda.go.cr/server/rest/services/Zonas_Homogeneas_ONT/FeatureServer/0"
PAGINA = 2000
CAMPOS = ["PROVINCIA", "CANTON", "DISTRITO", "COD_ZONAH", "CONCATENADO",
          "VALOR", "NOMBRE_ZONAH", "TIPO_DE_USO", "CATEGORIZADA"]

VIGENTE = FUENTES / "zonas_homogeneas_vigente.csv"
HISTORICO = FUENTES / "zonas_homogeneas_historico.csv"
VALOR_CANTONAL = FUENTES / "valor_terreno_ont_cantonal.csv"
VALOR_DISTRITAL = FUENTES / "valor_terreno_ont_distrital.csv"

COLUMNAS_VIGENTE = ["concatenado", "codigo_distrito", "codigo_canton", "cod_zonah",
                    "nombre_zonah", "tipo_de_uso", "categorizada", "valor_crc_m2"]
COLUMNAS_HISTORICO = ["fecha_deteccion", "concatenado", "codigo_distrito", "codigo_canton",
                       "nombre_zonah", "tipo_de_uso", "categorizada",
                       "valor_anterior_crc_m2", "valor_nuevo_crc_m2"]


def nombres(ruta, clave_codigo, *claves_nombre):
    datos = json.loads(ruta.read_text(encoding="utf-8"))
    out = {}
    for f in datos["features"]:
        p = f["properties"]
        out[str(p[clave_codigo])] = ", ".join(str(p[k]) for k in claves_nombre)
    return out


def paginar():
    """El servidor de Hacienda rechaza los filtros con comillas (los confunde
    con SQL inyectado y responde con una página de error en HTML en vez de
    JSON), así que se trae todo con where=1=1 -- ver scripts/construir_plusvalia.py,
    que tiene el mismo truco."""
    offset = 0
    out_fields = urllib.parse.quote(",".join(CAMPOS))
    while True:
        url = (f"{SERVICIO}/query?where=1=1&outFields={out_fields}"
               f"&resultOffset={offset}&resultRecordCount={PAGINA}"
               f"&returnGeometry=false&f=json")
        with urllib.request.urlopen(url, timeout=90) as r:
            datos = json.load(r)
        rasgos = datos.get("features", [])
        if not rasgos:
            return
        for rasgo in rasgos:
            yield rasgo["attributes"]
        if len(rasgos) < PAGINA:
            return
        offset += PAGINA


def descargar_vigente():
    """Devuelve {concatenado: fila} con las 8 942 zonas actuales."""
    out = {}
    n_malas = 0
    for a in paginar():
        try:
            prov, cant, dist = int(a["PROVINCIA"]), int(a["CANTON"]), int(a["DISTRITO"])
            valor = float(a["VALOR"])
        except (TypeError, ValueError, KeyError):
            n_malas += 1
            continue
        if valor <= 0:
            n_malas += 1
            continue
        concatenado = a["CONCATENADO"]
        out[concatenado] = {
            "concatenado": concatenado,
            "codigo_distrito": f"{prov}{cant:02d}{dist:02d}",
            "codigo_canton": f"{prov}{cant:02d}",
            "cod_zonah": a.get("COD_ZONAH") or "",
            "nombre_zonah": a.get("NOMBRE_ZONAH") or "",
            "tipo_de_uso": a.get("TIPO_DE_USO") or "",
            "categorizada": a.get("CATEGORIZADA") or "",
            "valor_crc_m2": valor,
        }
    if n_malas:
        print(f"  {n_malas} filas descartadas (sin valor o campos incompletos)")
    return out


def leer_vigente_anterior():
    if not VIGENTE.exists():
        return {}
    with VIGENTE.open(encoding="utf-8") as fh:
        return {r["concatenado"]: r for r in csv.DictReader(fh)}


def escribir_csv(ruta, filas, columnas):
    ruta.parent.mkdir(parents=True, exist_ok=True)
    with ruta.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=columnas)
        w.writeheader()
        for f in filas:
            w.writerow(f)


def agregar_historico(nuevas_filas):
    """Añade filas al final de zonas_homogeneas_historico.csv sin tocar las
    que ya estaban (bitácora que solo crece)."""
    existe = HISTORICO.exists()
    HISTORICO.parent.mkdir(parents=True, exist_ok=True)
    with HISTORICO.open("a", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=COLUMNAS_HISTORICO)
        if not existe:
            w.writeheader()
        for f in nuevas_filas:
            w.writerow(f)


def leer_periodos_previos(ruta, columna_codigo):
    """{codigo: (ultimo_periodo, ultimo_valor)} -- para no repetir una fila si
    la mediana no cambió desde la última vez que se guardó."""
    if not ruta.exists():
        return {}
    ultimo = {}
    with ruta.open(encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            ultimo[r[columna_codigo]] = (r["periodo"], float(r["valor_crc_m2"]))
    return ultimo


def main():
    print("Bajando Zonas Homogéneas del ONT (vigente)...")
    actuales = descargar_vigente()
    print(f"  {len(actuales)} zonas con valor usable")

    anteriores = leer_vigente_anterior()
    es_primera_corrida = not anteriores

    cambios = []
    hoy = date.today().isoformat()
    for concatenado, fila in actuales.items():
        previa = anteriores.get(concatenado)
        valor_anterior = float(previa["valor_crc_m2"]) if previa else None
        if previa is None:
            if es_primera_corrida:
                continue  # primera captura: no es un "cambio", es la base
            valor_anterior = None  # zona nueva en una corrida posterior
        elif valor_anterior == fila["valor_crc_m2"]:
            continue  # sin cambio
        cambios.append({
            "fecha_deteccion": hoy,
            "concatenado": concatenado,
            "codigo_distrito": fila["codigo_distrito"],
            "codigo_canton": fila["codigo_canton"],
            "nombre_zonah": fila["nombre_zonah"],
            "tipo_de_uso": fila["tipo_de_uso"],
            "categorizada": fila["categorizada"],
            "valor_anterior_crc_m2": valor_anterior if valor_anterior is not None else "",
            "valor_nuevo_crc_m2": fila["valor_crc_m2"],
        })

    if es_primera_corrida:
        print(f"  Primera corrida: {len(actuales)} zonas quedan como punto de partida (sin fila en el histórico)")
    else:
        print(f"  {len(cambios)} zonas cambiaron de valor desde la corrida anterior")

    if cambios:
        agregar_historico(cambios)
        print(f"  {HISTORICO.relative_to(RAIZ)}: +{len(cambios)} filas")

    # El "vigente" se sobrescribe siempre: es la foto de hoy, no un acumulado.
    escribir_csv(VIGENTE, actuales.values(), COLUMNAS_VIGENTE)
    print(f"  {VIGENTE.relative_to(RAIZ)}: {len(actuales)} filas (sobrescrito)")

    # Medianas por cantón y distrito, un nuevo periodo SOLO si cambiaron desde
    # la última vez que se guardó una mediana para esa zona (no cada mes).
    periodo = datetime.now(timezone.utc).strftime("%Y-%m")
    n_canton = nombres(CANTONES_GEOJSON, "c", "k")
    n_distrito = nombres(DISTRITOS_GEOJSON, "c", "d", "k")

    for ruta, columna_codigo, columna_nombre, mapa_nombres, nombres_col in (
        (VALOR_CANTONAL, "codigo_canton", "canton", n_canton, "codigo_canton"),
        (VALOR_DISTRITAL, "codigo_distrito", "distrito", n_distrito, "codigo_distrito"),
    ):
        agrupado = defaultdict(list)
        for fila in actuales.values():
            agrupado[fila[columna_codigo]].append(fila["valor_crc_m2"])

        previos = leer_periodos_previos(ruta, nombres_col)
        filas_existentes = []
        if ruta.exists():
            with ruta.open(encoding="utf-8") as fh:
                filas_existentes = list(csv.DictReader(fh))
        # índice (codigo, periodo) -> posición, para poder corregir en vez de
        # duplicar si este robot ya corrió una vez este mismo mes.
        indice = {(f[nombres_col], f["periodo"]): i for i, f in enumerate(filas_existentes)}

        nuevas = 0
        for codigo, valores in agrupado.items():
            if codigo not in mapa_nombres:
                continue
            mediana = round(statistics.median(valores), 2)
            _, valor_previo = previos.get(codigo, (None, None))
            if valor_previo is not None and abs(valor_previo - mediana) < 0.005:
                continue  # la mediana no cambió, no se repite el periodo
            fila_nueva = {
                nombres_col: codigo,
                columna_nombre: mapa_nombres[codigo],
                "periodo": periodo,
                "valor_crc_m2": mediana,
                "muestras": len(valores),
            }
            pos = indice.get((codigo, periodo))
            if pos is not None:
                # Ya existía una fila de este mismo mes (el robot corrió más
                # de una vez este mes): se corrige esa fila, no se duplica.
                filas_existentes[pos] = fila_nueva
            else:
                filas_existentes.append(fila_nueva)
                indice[(codigo, periodo)] = len(filas_existentes) - 1
            nuevas += 1

        filas_existentes.sort(key=lambda f: (f[nombres_col], f["periodo"]))
        escribir_csv(ruta, filas_existentes,
                     [nombres_col, columna_nombre, "periodo", "valor_crc_m2", "muestras"])
        print(f"  {ruta.relative_to(RAIZ)}: {nuevas} {columna_nombre}(es) con mediana nueva este periodo "
              f"({len(filas_existentes)} filas en total)")

    return 0


if __name__ == "__main__":
    sys.exit(main())
