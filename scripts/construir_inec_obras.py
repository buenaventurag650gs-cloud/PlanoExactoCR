#!/usr/bin/env python3
"""Arma observa/datos/fuentes/inec_obras_cantonal.csv desde el Compendio Estadístico
de Vivienda del MIVAH (que a su vez cita como fuente las Estadísticas de Construcción
del INEC).

El Compendio no trae un histórico único: cada edición anual publica, por cantón, un
SOLO cuadro de "construcción residencial" (obras nuevas, no remodelación ni
ampliación) para el año que le corresponde. El histórico cantonal se arma juntando
las ediciones disponibles. El MIVAH no publicó compendio todos los años; el hueco
2019-2022 es real, no un error de descarga.

Ediciones usadas y el año que cada una reporta a nivel cantonal:
  Compendio 2016 -> año 2016  (Tabla 2.2, "millones de colones")
  Compendio 2017 -> año 2017  (Tabla 2.2, "millones de colones")
  Compendio 2018 -> año 2018  (Cuadro 7,  "miles de colones")
  Compendio 2024 -> año 2023  (Cuadro 7,  "miles de colones")
  Compendio 2025 -> año 2024  (Cuadro 7,  "miles de colones")

Geografía: a diferencia del CFIA, aquí NO se fuerza la geografía de hoy. Si en un año
el MIVAH todavía no separaba Monteverde/Puerto Jiménez/Río Cuarto de su cantón
madre, simplemente no aparecen como fila propia ese año -- se deja sin dato, nunca
en cero ni fusionado a la fuerza.

Columnas de salida: codigo_canton,canton,periodo,obras,area_m2,valor_colones,
m2_aprobados (igual a area_m2; nombre que espera build_indicador_zona.py).
"""
import csv
import re
import unicodedata
from pathlib import Path

import openpyxl

RAIZ = Path(__file__).resolve().parent.parent
CANTONES_GEOJSON = RAIZ / "data" / "cantones.geojson"
FUENTES = RAIZ / "observa" / "datos" / "fuentes"
CACHE = RAIZ / ".cache" / "mivah"

ALIAS_CANTON = {
    "LEON CORTES": "LEON CORTES CASTRO",
    "VASQUEZ DE CORONADO": "VAZQUEZ DE CORONADO",
    "MONTE VERDE": "MONTEVERDE",
    # Cantones que cambiaron de nombre oficial entre la edición del Compendio y hoy; el
    # MIVAH nunca actualizó el rótulo de la tabla aunque el cantón (mismo código) es el
    # mismo: "Valverde Vega" es el nombre antiguo del cantón 212, hoy "Sarchí"; "Aguirre"
    # el del cantón 606, hoy "Quepos"; y "Alfaro Ruiz" el del cantón 211, hoy "Zarcero".
    "VALVERDE VEGA": "SARCHI",
    "AGUIRRE": "QUEPOS",
    "ALFARO RUIZ": "ZARCERO",
}

# (archivo, hoja, periodo, divisor_a_colones, formato)
#   formato "flat"    = Cuadro 7, una sola lista de 84 (o menos) cantones, sin subtotales.
#   formato "anidado" = Tabla 2.2, con subtotal de provincia repetido antes de sus cantones.
EDICIONES = [
    ("compendio_2016.xlsx", "c2_2", "2016", 1_000_000, "anidado"),
    ("compendio_2017.xlsx", "c2_2", "2017", 1_000_000, "anidado"),
    ("compendio_2018.xlsx", "c7", "2018", 1_000, "flat"),
    ("compendio_2024.xlsx", "c7", "2023", 1_000, "flat"),
    ("compendio_2025.xlsx", "c7", "2024", 1_000, "flat"),
]


def normalizar(s):
    s = " ".join(str(s).strip().upper().split())
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def cargar_cantones():
    import json
    d = json.loads(CANTONES_GEOJSON.read_text())
    cantones = {}
    for f in d["features"]:
        p = f["properties"]
        clave = ALIAS_CANTON.get(normalizar(p["k"]), normalizar(p["k"]))
        cantones[clave] = (p["c"], p["k"])
    return cantones


def num(v):
    """Convierte '    46 362' / 1234 / '1 035' a float. '-' o vacío -> None."""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace(" ", "").replace("\xa0", "")
    if s in ("", "-"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _celdas(row):
    """Valores no vacíos de una fila (descarta None y celdas en blanco espurias:
    hay al menos una fila -- Puerto Jiménez en el Cuadro 7 de 2025 -- con una celda
    vacía de más al inicio por un error de formato de origen)."""
    return [v for v in row if v is not None and not (isinstance(v, str) and v.strip() == "")]


def leer_flat(ws, cantones):
    """Cuadro 7: una lista plana, sin subtotales ni duplicados."""
    filas = []
    for row in ws.iter_rows(values_only=True):
        vals = _celdas(row)
        if len(vals) != 5 or not isinstance(vals[0], str):
            continue
        nombre = vals[0].strip()
        if nombre in ("Cantón", "Total país") or nombre.startswith("Fuente"):
            continue
        clave = ALIAS_CANTON.get(normalizar(nombre), normalizar(nombre))
        if clave not in cantones:
            continue
        obras, area, valor = num(vals[1]), num(vals[2]), num(vals[3])
        if area is None or valor is None:
            continue
        filas.append((clave, obras, area, valor))
    return filas


def leer_anidado(ws, cantones):
    """Tabla 2.2: subtotal de provincia repetido justo antes de su lista de cantones."""
    crudos = []
    for row in ws.iter_rows(values_only=True):
        vals = _celdas(row)
        if len(vals) != 5 or not isinstance(vals[0], str):
            continue
        nombre = vals[0].strip()
        if nombre in ("Cantón", "Costa Rica") or nombre.startswith("Tabla") or nombre.startswith("Fuente"):
            continue
        permisos, obras, area, valor = num(vals[1]), num(vals[2]), num(vals[3]), num(vals[4])
        if area is None or valor is None:
            continue
        crudos.append((nombre, obras, area, valor))

    # Descarta el subtotal de provincia: cuando un nombre se repite justo después de sí
    # mismo, el primero era el subtotal (se descarta) y se queda el segundo (el cantón
    # real). Un subtotal sin repetición (solo pasa con "Guanacaste", cuya capital es
    # Liberia) se descarta después, al no calzar con ningún cantón real.
    filas = []
    for i, (nombre, obras, area, valor) in enumerate(crudos):
        if i + 1 < len(crudos) and crudos[i + 1][0] == nombre:
            continue  # este es el subtotal; el siguiente es el cantón real
        clave = ALIAS_CANTON.get(normalizar(nombre), normalizar(nombre))
        if clave not in cantones:
            continue
        filas.append((clave, obras, area, valor))
    return filas


def main():
    cantones = cargar_cantones()
    filas_salida = []
    for archivo, hoja, periodo, divisor, formato in EDICIONES:
        ruta = CACHE / archivo
        wb = openpyxl.load_workbook(ruta, read_only=True, data_only=True)
        ws = wb[hoja]
        lector = leer_flat if formato == "flat" else leer_anidado
        filas = lector(ws, cantones)
        vistos = set()
        for clave, obras, area, valor in filas:
            if clave in vistos:
                continue  # por si acaso; no debería repetirse
            vistos.add(clave)
            codigo, nombre_oficial = cantones[clave]
            filas_salida.append({
                "codigo_canton": codigo,
                "canton": nombre_oficial,
                "periodo": periodo,
                "obras": int(obras) if obras is not None else "",
                "area_m2": round(area, 1),
                "valor_colones": round(valor * divisor, 0),
                "m2_aprobados": round(area, 1),
            })
        print(f"{archivo} ({periodo}): {len(vistos)} cantones")

    faltantes = {c for c in cantones} - {ALIAS_CANTON.get(normalizar(f["canton"]), normalizar(f["canton"])) for f in filas_salida}
    filas_salida.sort(key=lambda f: (f["periodo"], f["codigo_canton"]))
    ruta_salida = FUENTES / "inec_obras_cantonal.csv"
    with ruta_salida.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(filas_salida[0].keys()))
        w.writeheader()
        w.writerows(filas_salida)
    print(f"\n{ruta_salida.relative_to(RAIZ)}: {len(filas_salida)} filas, "
          f"periodos {sorted(set(f['periodo'] for f in filas_salida))}")


if __name__ == "__main__":
    main()
