#!/usr/bin/env python3
"""Descarga el histórico de permisos del CFIA (APC) y arma la serie cantonal real.

Fuente: estadísticas APC del CFIA (https://cfia.or.cr/site/estadisticas-e-informes-tecnicos/estadisticas-apc/),
un Excel por año con el detalle de cada permiso: cantón, distrito, fecha, tipo de
obra y área en m². Esto reemplaza la transcripción manual de la lámina de
"Perspectivas de la construcción" (un solo año, 2025): aquí se agregan los mismos
m² de intención de construcción, pero por cantón y por año, 2014-2026 (el 2026
viene parcial, enero-octubre, porque el CFIA todavía no cierra el año).

Verificado: sumar la columna Area del Excel de 2025 por cantón reproduce
exactamente los m² ya publicados por el CFIA en su lámina 2026 (ej. San José
533 880 m², Escazú 253 329 m²) -- no es un cálculo propio, es la misma fuente
desagregada.

Escribe observa/datos/fuentes/cfia_m2_cantonal.csv con columnas
codigo_canton,canton,periodo,m2_cfia -- el mismo formato que ya leía
scripts/build_indicador_zona.py, solo que con 13 periodos en vez de uno.
"""
import csv
import json
import unicodedata
import urllib.request
from collections import defaultdict
from pathlib import Path

import openpyxl

RAIZ = Path(__file__).resolve().parent.parent
CANTONES_GEOJSON = RAIZ / "data" / "cantones.geojson"
SALIDA = RAIZ / "observa" / "datos" / "fuentes" / "cfia_m2_cantonal.csv"
CACHE = RAIZ / ".cache" / "cfia_apc"

# Años completos: archivo "{año}.xlsx". El año en curso se publica parcial bajo
# otro nombre -- hay que revisar la página del CFIA si este patrón cambia.
ANIOS_COMPLETOS = list(range(2014, 2026))
URL_ANIO = "https://cfia.or.cr/site/wp-content/uploads/2026/08/{anio}.xlsx"
URL_PARCIAL = "https://cfia.or.cr/site/wp-content/uploads/2026/11/2026Ene-Oct.xlsx"
PERIODO_PARCIAL = "2026 (parcial, ene-oct)"


def normalizar(s):
    s = s.strip().upper()
    s = "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")
    return ALIAS.get(s, s)


# El CFIA usa nombres de cantón más cortos que el nombre oficial completo en
# data/cantones.geojson. Verificado contra los 84 cantones: este es el único caso.
ALIAS = {
    "LEON CORTES": "LEON CORTES CASTRO",
}


def mapa_cantones():
    datos = json.loads(CANTONES_GEOJSON.read_text(encoding="utf-8"))
    return {normalizar(f["properties"]["k"]): (f["properties"]["c"], f["properties"]["k"]) for f in datos["features"]}


def descargar(url, destino):
    if destino.exists():
        return destino
    destino.parent.mkdir(parents=True, exist_ok=True)
    print(f"Descargando {url} ...")
    urllib.request.urlretrieve(url, destino)
    return destino


def sumar_por_canton(ruta_xlsx):
    wb = openpyxl.load_workbook(ruta_xlsx, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    filas = ws.iter_rows(values_only=True)
    encabezado = next(filas)
    idx = {c: i for i, c in enumerate(encabezado)}
    suma = defaultdict(float)
    for fila in filas:
        canton = fila[idx["Canton"]]
        area = fila[idx["Area"]] or 0
        suma[normalizar(canton)] += float(area)
    wb.close()
    return suma


def main():
    cantones = mapa_cantones()
    registros = []  # (codigo, canton, periodo, m2)

    for anio in ANIOS_COMPLETOS:
        ruta = descargar(URL_ANIO.format(anio=anio), CACHE / f"{anio}.xlsx")
        suma = sumar_por_canton(ruta)
        for clave, m2 in suma.items():
            if clave not in cantones:
                print(f"  aviso: cantón '{clave}' ({anio}) no está en cantones.geojson, se omite")
                continue
            codigo, nombre = cantones[clave]
            registros.append((codigo, nombre, str(anio), round(m2, 1)))
        print(f"{anio}: {len(suma)} cantones, {sum(suma.values()):,.0f} m2 totales")

    ruta_parcial = descargar(URL_PARCIAL, CACHE / "2026-parcial.xlsx")
    suma = sumar_por_canton(ruta_parcial)
    for clave, m2 in suma.items():
        if clave not in cantones:
            print(f"  aviso: cantón '{clave}' (2026 parcial) no está en cantones.geojson, se omite")
            continue
        codigo, nombre = cantones[clave]
        registros.append((codigo, nombre, PERIODO_PARCIAL, round(m2, 1)))
    print(f"2026 (parcial): {len(suma)} cantones, {sum(suma.values()):,.0f} m2 totales")

    registros.sort(key=lambda r: (r[2], r[0]))

    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    with SALIDA.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["codigo_canton", "canton", "periodo", "m2_cfia"])
        for codigo, canton, periodo, m2 in registros:
            w.writerow([codigo, canton, periodo, m2])

    print(f"\n{len(registros)} filas escritas en {SALIDA}")


if __name__ == "__main__":
    main()
