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
recalcula ni se re-escala aquí.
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

# (archivo en scripts/ref/, periodo "YYYY-MM" del dato que contiene)
ARCHIVOS = [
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


def leer_boletin(ruta):
    """Devuelve {clave_indicador: nivel} para un boletín mensual."""
    wb = openpyxl.load_workbook(ruta, data_only=True)
    ws = wb["Cuadro 1"]
    out = {}
    for row in ws.iter_rows(values_only=True):
        if not row or row[0] is None or not isinstance(row[1], str):
            continue
        clave = INDICE_A_CLAVE_NORM.get(norm(row[1]))
        if clave is not None:
            out[clave] = round(float(row[2]), 2)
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
        valores = leer_boletin(ruta)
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
