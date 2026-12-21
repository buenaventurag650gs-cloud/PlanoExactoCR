#!/usr/bin/env python3
"""Arma observa/datos/fuentes/deficit_mivah_cantonal.csv y _distrital.csv desde
.cache/mivah/deficit_canton_distrito_2011.xls (MIVAH, con datos del Censo 2011/INEC).

El archivo NO es una tabla normal: cada hoja de provincia es un cuadro ancho donde,
para cada cantón, la primera columna trae el TOTAL del cantón y las siguientes N
columnas traen sus distritos (N = cantidad real de distritos de ese cantón), sin
ningún separador ni encabezado que lo distinga de un distrito más -- hay que saber
cuántos distritos tiene cada cantón para poder cortar correctamente. Eso lo da
data/distritos.geojson, ordenando por código (los dos últimos dígitos son el número
de distrito dentro del cantón, que es el mismo orden en que aparecen en la hoja).

Es una sola foto del año 2011 (Censo), no una serie -- es el dato más reciente con
desagregación oficial a nivel de distrito para déficit habitacional.
"""
import csv
import json
import unicodedata
from pathlib import Path

import xlrd

RAIZ = Path(__file__).resolve().parent.parent
ARCHIVO = RAIZ / ".cache" / "mivah" / "deficit_canton_distrito_2011.xls"
FUENTES = RAIZ / "observa" / "datos" / "fuentes"
PERIODO = "2011"

PROVINCIAS = {
    1: "San José", 2: "Alajuela", 3: "Cartago", 4: "Heredia",
    5: "Guanacaste", 6: "Puntarenas", 7: "Limón",
}

# Fila (0-indexada) -> campo de salida, para cada hoja de provincia.
FILAS_VARIABLE = {
    13: "dh",
    14: "peso_dh",
    16: "cuantitativo",
    17: "total_viviendas",
    18: "total_hogares",
    20: "cualitativo",
    21: "mal_estado",
    22: "regular_hacinamiento",
    23: "bueno_hacinamiento",
}

FILA_NOMBRES = 11
COL_INICIO = 6


ALIAS_CANTON = {
    "LEON CORTES": "LEON CORTES CASTRO",
    "ALFARO RUIZ": "ZARCERO",
    "VALVERDE VEGA": "SARCHI",
    "AGUIRRE": "QUEPOS",
}

# Con cantón, porque "Pejibaye" es el nombre real de un distrito de Pérez Zeledón Y,
# a la vez, el nombre viejo/mal escrito de un distrito distinto de Jiménez -- un alias
# global lo confundiría con el de Pérez Zeledón.
ALIAS_DISTRITO = {
    (304, "PEJIBAYE"): "PEJIVALLE",                        # Jiménez
    (401, "VARABLANCA"): "VARA BLANCA",                    # Heredia
    (409, "RINCON SABANILLA"): "RINCON DE SABANILLA",      # San Pablo
    (503, "VEINTISIETE DE ABRL"): "VEINTISIETE DE ABRIL",  # Santa Cruz (typo en la fuente)
    (511, "PUENTE CARRILLO"): "PUERTO CARRILLO",           # Hojancha (typo en la fuente)
}

# Cantones que no existían todavía en 2011 (se crearon después, separándose de su
# cantón madre): el Censo 2011 no tiene columna propia para ellos, así que no se
# espera su nombre en la hoja -- su territorio queda contado dentro del cantón madre.
CANTONES_SIN_2011 = {216, 612, 613}  # Río Cuarto, Monteverde, Puerto Jiménez


def normalizar(s):
    s = " ".join(str(s).strip().upper().split())
    s = "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")
    return ALIAS_CANTON.get(s, s)


def cargar_geografia():
    cantones = json.loads((RAIZ / "data" / "cantones.geojson").read_text())
    distritos = json.loads((RAIZ / "data" / "distritos.geojson").read_text())
    por_provincia = {}
    for f in cantones["features"]:
        p = f["properties"]
        prov = p["c"] // 100
        por_provincia.setdefault(prov, []).append((p["c"], p["k"]))
    for prov in por_provincia:
        por_provincia[prov].sort()

    distritos_por_canton = {}
    for f in distritos["features"]:
        p = f["properties"]
        codigo_canton = p["c"] // 100
        distritos_por_canton.setdefault(codigo_canton, []).append((p["c"], p["d"]))
    for cc in distritos_por_canton:
        distritos_por_canton[cc].sort()

    return por_provincia, distritos_por_canton


def main():
    por_provincia, distritos_por_canton = cargar_geografia()
    wb = xlrd.open_workbook(ARCHIVO)

    filas_canton = []
    filas_distrito = []

    for prov_num, hoja in PROVINCIAS.items():
        ws = wb.sheet_by_name(hoja)
        nombres = [ws.cell_value(FILA_NOMBRES, c) for c in range(COL_INICIO, ws.ncols)]
        valores = {
            campo: [ws.cell_value(fila, c) for c in range(COL_INICIO, ws.ncols)]
            for fila, campo in FILAS_VARIABLE.items()
        }

        # No se puede usar la cantidad de distritos de HOY por cantón: entre 2011 y hoy
        # se crearon distritos nuevos (ej. Jaris, en Mora, no existía en el Censo 2011),
        # así que el archivo trae menos columnas de las que data/distritos.geojson
        # listaría para ese cantón. En vez de eso, se corta cada grupo de columnas al
        # encontrar el nombre del SIGUIENTE cantón (mirando hacia adelante), que es lo
        # único que el propio archivo garantiza.
        cantones_prov = [(c, n) for c, n in por_provincia[prov_num] if c not in CANTONES_SIN_2011]
        col = 0
        for i, (codigo_canton, nombre_canton) in enumerate(cantones_prov):
            if col >= len(nombres):
                raise ValueError(f"{hoja}: se acabaron las columnas antes de terminar los cantones")
            nombre_hoja = nombres[col].strip()
            if normalizar(nombre_hoja) != normalizar(nombre_canton):
                raise ValueError(f"{hoja}: esperaba cantón '{nombre_canton}' en columna {col}, "
                                  f"encontré '{nombre_hoja}'")
            fila_c = {"codigo_canton": codigo_canton, "canton": nombre_canton, "periodo": PERIODO}
            for campo, serie in valores.items():
                fila_c[campo] = serie[col]
            filas_canton.append(fila_c)
            col += 1

            siguiente_canton = normalizar(cantones_prov[i + 1][1]) if i + 1 < len(cantones_prov) else None
            distritos_hoy = {normalizar(n): c for c, n in distritos_por_canton[codigo_canton]}
            while col < len(nombres):
                nombre_hoja_d = nombres[col].strip()
                if siguiente_canton is not None and normalizar(nombre_hoja_d) == siguiente_canton:
                    break  # empezó el siguiente cantón
                clave_d = normalizar(nombre_hoja_d)
                clave_d = ALIAS_DISTRITO.get((codigo_canton, clave_d), clave_d)
                codigo_distrito = distritos_hoy.get(clave_d)
                if codigo_distrito is None:
                    print(f"  sin calzar: distrito '{nombre_hoja_d}' de {nombre_canton} "
                          f"no existe (con ese nombre) en data/distritos.geojson -- se omite")
                else:
                    fila_d = {"codigo_distrito": codigo_distrito, "distrito": nombre_hoja_d,
                              "codigo_canton": codigo_canton, "canton": nombre_canton,
                              "periodo": PERIODO}
                    for campo, serie in valores.items():
                        fila_d[campo] = serie[col]
                    filas_distrito.append(fila_d)
                col += 1

    campos_canton = ["codigo_canton", "canton", "periodo"] + list(FILAS_VARIABLE.values())
    campos_distrito = ["codigo_distrito", "distrito", "codigo_canton", "canton", "periodo"] + list(FILAS_VARIABLE.values())

    ruta_c = FUENTES / "deficit_mivah_cantonal.csv"
    with ruta_c.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=campos_canton)
        w.writeheader()
        w.writerows(filas_canton)

    ruta_d = FUENTES / "deficit_mivah_distrital.csv"
    with ruta_d.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=campos_distrito)
        w.writeheader()
        w.writerows(filas_distrito)

    print(f"{ruta_c.relative_to(RAIZ)}: {len(filas_canton)} cantones")
    print(f"{ruta_d.relative_to(RAIZ)}: {len(filas_distrito)} distritos")

    # Verificación: la suma de los distritos de cada cantón debe calzar con su total.
    por_canton_suma = {}
    for f in filas_distrito:
        por_canton_suma.setdefault(f["codigo_canton"], 0.0)
        por_canton_suma[f["codigo_canton"]] += float(f["dh"])
    peor = 0
    for f in filas_canton:
        suma = por_canton_suma.get(f["codigo_canton"], 0.0)
        dif = abs(suma - float(f["dh"]))
        peor = max(peor, dif)
    print(f"Verificación DH: mayor diferencia cantón-vs-suma-de-distritos = {peor}")


if __name__ == "__main__":
    main()
