#!/usr/bin/env python3
"""Arma la fuente del Índice de Precios de la Construcción (IPCONS) del INEC,
para OBSERVA.

A diferencia de todos los demás indicadores de OBSERVA, este NO viene
desglosado por cantón/distrito: el INEC publica un único valor nacional cada
mes. Aun así se guarda el mismo valor en cada zona (cantón y distrito), para
que el indicador aparezca en el selector normal, en la ficha y en el
historial de cualquier zona — el mapa se pinta de un solo color, porque el
dato genuinamente no varía por territorio. La descripción del indicador en
app.js debe dejar esto explícito.

Fuente: INEC, "Unidad de Índices de Precios" — boletín mensual "IPCONS.
Cuadros de resultados mensuales de los Índices de Precios de la Construcción"
(reemplaza el enfoque anterior de extraer datos del PDF trimestral del CFIA,
que no trae tabla extraíble, solo gráficas).

Para agregar un mes nuevo:
  1. Entrar a https://inec.cr → Buscar → "índices de precios de la
     construcción" → filtrar por tipo "Resultado" → el más reciente trae
     "Cuadros de resultados mensuales ... Formatos: XLSX".
  2. Descargarlo a scripts/ref/inec_ipcons_<MM><YYYY>.xlsx (mes y año del
     dato, no de publicación — el INEC publica con ~1 mes de rezago).
  3. Agregar la tupla correspondiente a ARCHIVOS abajo.
  4. Volver a correr este script y luego build_indicador_zona.py.

La hoja "Cuadro 1" de cada boletín trae el nivel del índice (columna
"Nivel <mes> <año>"), ya con base y metodología oficiales — nunca se
recalcula ni se re-escala aquí. IMPORTANTE: el INEC cambió el formato de esa
hoja a mitad de la serie (desde marzo-2025 hasta ~enero-2026 trae una columna
en blanco al inicio y DOS columnas "Nivel" —la del mes anterior y la del mes
actual—; desde ~marzo-2026 en adelante no trae columna en blanco y solo una
"Nivel"). leer_boletin() no asume una posición fija de columna: busca la fila
de encabezados, ubica la columna "Nivel" cuyo texto nombra el mes y año del
periodo pedido, y lee cada fila de dato buscando el nombre del índice en
cualquier columna. El primer boletín bajo la base febrero 2025 es el de
marzo-2025 (fecha reference de la base ella misma no lleva nivel propio, por
eso no hay archivo "022025": ese mes es un boletín de la base anterior,
febrero 2012, y no es comparable con esta serie — nunca se debe mezclar).
"""
import csv
import json
import unicodedata
import re
from pathlib import Path

import openpyxl

RAIZ = Path(__file__).resolve().parent.parent
REF = RAIZ / "scripts" / "ref"
FUENTES = RAIZ / "observa" / "datos" / "fuentes"

FUENTE_IPCONS = ("INEC — Unidad de Índices de Precios, boletín mensual IPCONS "
                  "(Índices de Precios de la Construcción)")

# (archivo en scripts/ref/, periodo "YYYY-MM" del dato que contiene). La base
# febrero 2025 arranca en marzo 2025 (ver nota arriba sobre por qué no hay
# febrero 2025 en esta lista).
ARCHIVOS = [
    ("inec_ipcons_032025.xlsx", "2025-03"),
    ("inec_ipcons_042025.xlsx", "2025-04"),
    ("inec_ipcons_052025.xlsx", "2025-05"),
    ("inec_ipcons_062025.xlsx", "2025-06"),
    ("inec_ipcons_072025.xlsx", "2025-07"),
    ("inec_ipcons_082025.xlsx", "2025-08"),
    ("inec_ipcons_092025.xlsx", "2025-09"),
    ("inec_ipcons_102025.xlsx", "2025-10"),
    ("inec_ipcons_112025.xlsx", "2025-11"),
    ("inec_ipcons_122025.xlsx", "2025-12"),
    ("inec_ipcons_012026.xlsx", "2026-01"),
    ("inec_ipcons_022026.xlsx", "2026-02"),
    ("inec_ipcons_032026.xlsx", "2026-03"),
    ("inec_ipcons_042026.xlsx", "2026-04"),
    ("inec_ipcons_052026.xlsx", "2026-05"),
    ("inec_ipcons_062026.xlsx", "2026-06"),
    ("inec_ipcons_072026.xlsx", "2026-07"),
    ("inec_ipcons_082026.xlsx", "2026-08"),
    ("inec_ipcons_092026.xlsx", "2026-09"),
    ("inec_ipcons_102026.xlsx", "2026-10"),
    ("inec_ipcons_112026.xlsx", "2026-11"),
]

# Fila de "Cuadro 1" (nombre del índice tal como lo escribe el INEC) -> clave
# de indicador en OBSERVA.
INDICE_A_CLAVE = {
    "Índice de Precios de Edificios": "indice_precios_edificios",
    "Índice de Precios de Viviendas de Interés Social": "indice_precios_vivienda_interes_social",
}


def norm(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    s = re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()
    return s


INDICE_A_CLAVE_NORM = {norm(k): v for k, v in INDICE_A_CLAVE.items()}

MESES = {
    1: "enero", 2: "febrero", 3: "marzo", 4: "abril", 5: "mayo", 6: "junio",
    7: "julio", 8: "agosto", 9: "setiembre", 10: "octubre", 11: "noviembre",
    12: "diciembre",
}


def leer_boletin(ruta, periodo):
    """Devuelve {clave_indicador: nivel} para un boletín mensual.

    No asume una posición fija de columna: el INEC cambió el formato de
    "Cuadro 1" a mitad de la serie (ver nota al inicio del archivo). En su
    lugar busca la fila de encabezados, ubica la columna "Nivel <mes> <año>"
    que nombra el periodo pedido, y para cada fila de dato busca el nombre
    del índice en cualquier columna de esa misma fila.
    """
    anio, mes = periodo.split("-")
    mes_nombre = MESES[int(mes)]
    objetivo = norm(f"nivel {mes_nombre} {anio}")

    wb = openpyxl.load_workbook(ruta, data_only=True)
    ws = wb["Cuadro 1"]
    filas = list(ws.iter_rows(values_only=True))

    col_nivel = None
    for row in filas:
        for i, celda in enumerate(row):
            if isinstance(celda, str) and norm(celda) == objetivo:
                col_nivel = i
                break
        if col_nivel is not None:
            break
    if col_nivel is None:
        raise ValueError(f"{ruta.name}: no se encontró la columna '{objetivo}' en Cuadro 1")

    out = {}
    for row in filas:
        clave = None
        for celda in row:
            if isinstance(celda, str):
                clave = INDICE_A_CLAVE_NORM.get(norm(celda))
                if clave is not None:
                    break
        if clave is None or col_nivel >= len(row):
            continue
        valor = row[col_nivel]
        if isinstance(valor, (int, float)):
            out[clave] = round(float(valor), 2)
    return out


def zonas_de(geojson_path, campo_codigo, campo_nombre, extra_nombre=None):
    geo = json.loads(geojson_path.read_text(encoding="utf-8"))
    zonas = {}
    for f in geo["features"]:
        p = f["properties"]
        nombre = p[campo_nombre]
        if extra_nombre:
            nombre = f"{nombre}, {p[extra_nombre]}"
        zonas[p[campo_codigo]] = nombre
    return zonas


def main():
    cantones = zonas_de(RAIZ / "data" / "cantones.geojson", "c", "k")
    distritos = zonas_de(RAIZ / "data" / "distritos.geojson", "c", "d", extra_nombre="k")

    filas_canton, filas_distrito = [], []
    for nombre_archivo, periodo in ARCHIVOS:
        ruta = REF / nombre_archivo
        if not ruta.exists():
            print(f"falta {ruta}, se omite {periodo}")
            continue
        valores = leer_boletin(ruta, periodo)
        if not valores:
            print(f"{nombre_archivo}: no se encontró ninguna fila reconocida en Cuadro 1")
            continue
        for clave, nivel in valores.items():
            for codigo, nombre in cantones.items():
                filas_canton.append((codigo, periodo, clave, nivel, nombre))
            for codigo, nombre in distritos.items():
                filas_distrito.append((codigo, periodo, clave, nivel, nombre))

    FUENTES.mkdir(parents=True, exist_ok=True)
    for archivo, filas in (("indice_construccion_cantonal.csv", filas_canton),
                           ("indice_construccion_distrital.csv", filas_distrito)):
        with (FUENTES / archivo).open("w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh)
            w.writerow(["codigo", "periodo", "indicador", "valor", "nombre"])
            w.writerows(sorted(filas))
        print(f"{archivo}: {len(filas)} filas "
              f"({len({(p, i) for _, p, i, *_ in filas})} periodo×indicador, "
              f"{len({c for c, *_ in filas})} zonas)")


if __name__ == "__main__":
    main()
