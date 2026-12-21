#!/usr/bin/env python3
"""Arma las fuentes de población adscrita (CCSS) para OBSERVA, a partir del
export del Dashboard de Población Adscrita de la Caja que el usuario ya tenía
en sus archivos base (scripts/ref/ccss_pob_serie.json).

Salidas (consumidas por build_indicador_zona.py):
  observa/datos/fuentes/poblacion_distrital.csv   codigo (5 díg.), periodo, valor, nombre
  observa/datos/fuentes/poblacion_cantonal.csv    codigo (3 díg.), periodo, valor, nombre
                                                   (suma de los distritos del cantón)

La fuente es una proyección 2019-2050 de población adscrita a EBAIS por distrito
(no un conteo real para cada año); se publica tal cual la entrega la CCSS, sin
inventar ni ajustar ningún valor.
"""
import csv
import json
import re
import unicodedata
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
REF = RAIZ / "scripts" / "ref" / "ccss_pob_serie.json"
FUENTES = RAIZ / "observa" / "datos" / "fuentes"

# Variantes de nombre entre el export de la CCSS y data/distritos.geojson (que sigue
# la nomenclatura oficial de la DTA). Se resuelven a mano porque son solo 3 de 495.
ALIAS_DISTRITO = {
    ("alajuela", "san isidro de alajuela"): ("alajuela", "san isidro"),
    ("jimenez", "pejibaye"): ("jimenez", "pejivalle"),
    ("heredia", "varablanca"): ("heredia", "vara blanca"),
}


def norm(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    s = re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()
    return s


def main():
    geo = json.loads((RAIZ / "data" / "distritos.geojson").read_text(encoding="utf-8"))
    por_nombre = {}
    nombre_de = {}
    for f in geo["features"]:
        p = f["properties"]
        clave = (norm(p["k"]), norm(p["d"]))
        por_nombre[clave] = p["c"]
        nombre_de[p["c"]] = f"{p['d']}, {p['k']}"

    datos = json.loads(REF.read_text(encoding="utf-8"))
    anios = [str(a) for a in datos["anios"]]

    filas_distrito = []
    canton_de = {}  # codigo_distrito -> codigo_canton
    sin_match = []
    for d in datos["distritos"]:
        clave = (norm(d["c"]), norm(d["d"]))
        clave = ALIAS_DISTRITO.get(clave, clave)
        codigo = por_nombre.get(clave)
        if codigo is None:
            sin_match.append((d["p"], d["c"], d["d"]))
            continue
        canton_de[codigo] = codigo // 100
        for anio in anios:
            valor = d["s"].get(anio)
            if valor is None:
                continue
            filas_distrito.append((codigo, anio, valor, nombre_de[codigo]))

    if sin_match:
        print("sin match (no se incluyen):", sin_match)

    # Agregado cantonal: suma de los distritos del cantón para cada año.
    por_canton = {}
    nombre_canton = {}
    for f in geo["features"]:
        p = f["properties"]
        nombre_canton[p["c"] // 100] = p["k"]
    for codigo, anio, valor, _ in filas_distrito:
        clave = (canton_de[codigo], anio)
        por_canton[clave] = por_canton.get(clave, 0) + valor

    filas_canton = sorted(
        (codigo_c, anio, valor, nombre_canton.get(codigo_c, ""))
        for (codigo_c, anio), valor in por_canton.items()
    )

    FUENTES.mkdir(parents=True, exist_ok=True)
    with (FUENTES / "poblacion_distrital.csv").open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["codigo", "periodo", "valor", "nombre"])
        w.writerows(sorted(filas_distrito))

    with (FUENTES / "poblacion_cantonal.csv").open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["codigo", "periodo", "valor", "nombre"])
        w.writerows(filas_canton)

    print(f"poblacion_distrital.csv: {len(filas_distrito)} filas, "
          f"{len({c for c, *_ in filas_distrito})} distritos")
    print(f"poblacion_cantonal.csv: {len(filas_canton)} filas, "
          f"{len({c for c, *_ in filas_canton})} cantones")


if __name__ == "__main__":
    main()
