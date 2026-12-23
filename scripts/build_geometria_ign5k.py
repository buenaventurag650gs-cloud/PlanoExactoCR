#!/usr/bin/env python3
"""Reconstruye data/distritos.geojson y data/cantones.geojson a partir de la
capa oficial del IGN a escala 1:5.000 (DTA — Límite Distrital / Límite
Cantonal), descargada por WFS del geoportal del SNIT
(https://www.snitcr.go.cr, nodo "IGN Cartografía 1:5mil CO"):

  limitedistrital_5k  -> scripts/ref/ign_5k/ign_limitedistrital_5k.geojson
  limitecantonal_5k   -> scripts/ref/ign_5k/ign_limitecantonal_5k.geojson

Esos dos crudos (63 MB y 35 MB) no se versionan (ver .gitignore); se vuelven a
bajar del WFS público del SNIT, sin autenticación, con:

  https://geos.snitcr.go.cr/be/IGN_5_CO/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=IGN_5_CO:limitedistrital_5k&outputFormat=application/json&srsName=EPSG:4326
  https://geos.snitcr.go.cr/be/IGN_5_CO/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=IGN_5_CO:limitecantonal_5k&outputFormat=application/json&srsName=EPSG:4326

(nodo "IGN Cartografía 1:5mil CO" del geoportal, buscador de capas del SNIT:
https://www.snitcr.go.cr → "Búsqueda de capas" → "límite distrital"/"límite
cantonal" → capa marcada "¿Capa oficial? Sí" → "Ir al nodo" → botones "Copiar
WFS"/"Copiar WMS" dan la URL base; el typeName de cada capa sale del listado
"DIRECTORIO DE CAPAS" de esa misma página).

Reemplaza al pipeline anterior (scripts/ref/distritos_ign.json, ~111 m de
cuadrícula, más dos simplificaciones encadenadas para armar cantones por
disolución de distritos) por las dos capas oficiales tal cual las publica el
IGN, cada una simplificada una sola vez a un detalle mucho más fino
(TOLERANCIA_GRADOS, ~10 m) — visible sobre todo al hacer zoom, que era
exactamente el reclamo.

Los dos niveles ya existen como capas propias del IGN (no uno disuelto del
otro), así que los límites de cantón no heredan el ruido de disolver 494
polígonos de distrito.

Mismo esquema de propiedades que ya consume planoexactocr.com/atlas/observa:
  distritos: {"c": código de distrito (5 díg.), "d": nombre, "k": cantón}
  cantones:  {"c": código de cantón (3 díg.), "k": nombre}
"""
import json
from pathlib import Path

from shapely.geometry import mapping, shape

RAIZ = Path(__file__).resolve().parent.parent
REF = RAIZ / "scripts" / "ref" / "ign_5k"
DATOS = RAIZ / "data"

# Tolerancia de simplificación, en grados (~10 m). El pipeline anterior usaba
# 0.0012 (~130 m) y lo aplicaba dos veces (distrito y otra vez al disolver
# cantón); acá se aplica una sola vez, por capa, a una décima parte de eso.
TOLERANCIA_GRADOS = 0.0001
DECIMALES = 5  # ~1.1 m; antes 4 (~11 m)


def redondear(geom):
    def fix(coords):
        if isinstance(coords[0], (int, float)):
            return [round(c, DECIMALES) for c in coords]
        return [fix(c) for c in coords]
    g = mapping(geom)
    g["coordinates"] = fix(g["coordinates"])
    return g


def procesar(archivo_entrada, campos, archivo_salida):
    datos = json.loads((REF / archivo_entrada).read_text(encoding="utf-8"))
    features = []
    for f in datos["features"]:
        p = f["properties"]
        geom = shape(f["geometry"]).simplify(TOLERANCIA_GRADOS, preserve_topology=True)
        props = {destino: p[origen] for destino, origen in campos.items()}
        features.append({"type": "Feature", "properties": props, "geometry": redondear(geom)})

    salida = {"type": "FeatureCollection", "features": features}
    destino = DATOS / archivo_salida
    destino.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    kb = destino.stat().st_size / 1024
    print(f"{archivo_salida}: {len(features)} zonas, {kb:,.0f} kB")


def main():
    procesar(
        "ign_limitedistrital_5k.geojson",
        {"c": "CÓDIGO_DTA", "d": "DISTRITO", "k": "CANTÓN"},
        "distritos.geojson",
    )
    procesar(
        "ign_limitecantonal_5k.geojson",
        {"c": "CÓDIGO_CANTÓN", "k": "CANTÓN"},
        "cantones.geojson",
    )


if __name__ == "__main__":
    main()
