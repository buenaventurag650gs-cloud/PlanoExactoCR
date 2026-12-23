#!/usr/bin/env python3
"""Cuenta y mide las huellas de construccion (Google+Microsoft Open Buildings,
combinado por VIDA) por distrito y canton de Costa Rica.

Entrada:
  _insumos-observa/CRI.parquet   huellas de edificios detectadas por satelite
  data/distritos.geojson         poligonos de los 494 distritos (campos c,d,k)

Salida:
  atlas/datos/huella_construida.json

Metodologia (igual a la ficha de referencia): punto-en-poligono con el
centroide del bbox de cada huella contra los poligonos de distrito. Area de
distrito calculada geodesicamente (pyproj.Geod, elipsoide WGS84), no es un
area proyectada local como CRTM05, pero es consistente para todo el pais y
no requiere archivos de grilla adicionales.
"""
import json
import time
from pathlib import Path

import duckdb
import numpy as np
from pyproj import Geod
from shapely.geometry import shape, Point
from shapely.strtree import STRtree

RAIZ = Path(__file__).resolve().parent.parent
PARQUET = RAIZ / "_insumos-observa" / "CRI.parquet"
DISTRITOS_GEOJSON = RAIZ / "data" / "distritos.geojson"
SALIDA = RAIZ / "atlas" / "datos" / "huella_construida.json"

GEOD = Geod(ellps="WGS84")


def cargar_distritos():
    datos = json.loads(DISTRITOS_GEOJSON.read_text(encoding="utf-8"))
    distritos = []
    for f in datos["features"]:
        geom = shape(f["geometry"])
        area_m2, _ = GEOD.geometry_area_perimeter(geom)
        distritos.append({
            "codigo": f["properties"]["c"],
            "distrito": f["properties"]["d"],
            "canton": f["properties"]["k"],
            "geom": geom,
            "area_km2": abs(area_m2) / 1_000_000,
        })
    return distritos


def main():
    t0 = time.time()
    print("Cargando distritos...")
    distritos = cargar_distritos()
    print(f"  {len(distritos)} distritos, area total {sum(d['area_km2'] for d in distritos):.1f} km2")

    geoms = [d["geom"] for d in distritos]
    tree = STRtree(geoms)
    idx_a_distrito = {i: d for i, d in enumerate(distritos)}

    print("Leyendo huellas de construccion (parquet)...")
    con = duckdb.connect()
    df = con.execute(
        "SELECT (bbox.xmin + bbox.xmax) / 2 AS lon, "
        "(bbox.ymin + bbox.ymax) / 2 AS lat, "
        "area_in_meters FROM read_parquet(?)",
        [str(PARQUET)],
    ).fetchdf()
    print(f"  {len(df)} huellas leidas en {time.time() - t0:.1f}s")

    puntos = [Point(lon, lat) for lon, lat in zip(df["lon"].values, df["lat"].values)]
    print("Indexando puntos contra poligonos (STRtree)...")
    candidatos = tree.query(puntos, predicate="within")
    # candidatos: array 2xN, fila 0 = indice de punto, fila 1 = indice de poligono candidato
    punto_a_distrito = np.full(len(puntos), -1, dtype=np.int64)
    punto_a_distrito[candidatos[0]] = candidatos[1]

    asignados = int((punto_a_distrito >= 0).sum())
    sin_distrito = len(puntos) - asignados
    print(f"  asignadas {asignados}, sin distrito (fuera de limites) {sin_distrito}")

    areas = df["area_in_meters"].values
    agregados = {d["codigo"]: {"cantidad": 0, "huella_m2": 0.0} for d in distritos}
    for pidx, didx in zip(candidatos[0], candidatos[1]):
        d = idx_a_distrito[didx]
        agg = agregados[d["codigo"]]
        agg["cantidad"] += 1
        agg["huella_m2"] += float(areas[pidx])

    filas = []
    for d in distritos:
        agg = agregados[d["codigo"]]
        cantidad = agg["cantidad"]
        huella_m2 = agg["huella_m2"]
        area_km2 = d["area_km2"]
        filas.append({
            "codigo_distrito": d["codigo"],
            "distrito": d["distrito"],
            "canton": d["canton"],
            "area_km2": round(area_km2, 2),
            "cantidad_construcciones": cantidad,
            "construcciones_por_km2": round(cantidad / area_km2, 2) if area_km2 else None,
            "huella_ha": round(huella_m2 / 10_000, 2),
            "huella_promedio_m2": round(huella_m2 / cantidad, 2) if cantidad else None,
            "ocupacion_pct": round(huella_m2 / (area_km2 * 1_000_000) * 100, 3) if area_km2 else None,
        })

    salida = {
        "fuente": "Google-Microsoft Open Buildings (combinado por VIDA, source.coop), huellas detectadas por satelite",
        "fecha_descarga": "2026-12-07",
        "metodologia": (
            "Punto-en-poligono: centroide del bbox de cada huella contra los poligonos de "
            "distrito (data/distritos.geojson). Area de distrito geodesica (pyproj, WGS84). "
            "No verifica uso, legalidad ni fecha real de construccion -- es inventario fisico "
            "detectado por imagen satelital, no actividad ni permisos."
        ),
        "total_huellas_pais": int(len(puntos)),
        "asignadas": asignados,
        "sin_distrito": int(sin_distrito),
        "generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "distritos": filas,
    }
    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    SALIDA.write_text(json.dumps(salida, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Escrito {SALIDA} ({time.time() - t0:.1f}s total)")


if __name__ == "__main__":
    main()
