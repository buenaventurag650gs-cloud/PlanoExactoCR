#!/usr/bin/env python3
"""Arma atlas/datos/siniestros_segmentos.geojson: la Red Vial Nacional (MOPT)
cortada en segmentos de ~200 m, cada uno con su conteo de accidentes con
víctimas -- el detalle de cuadra que diferencia a OBSERVA del mapa distrital.

ALCANCE (decisión deliberada, no un olvido): solo la Red Vial Nacional (rutas
nacionales, servicio WFS del MOPT), no toda vias_5000 (que también trae calles
cantonales, líneas férreas y puentes -- ver atlas/capas.json, capa "Red vial
cantonal"). Razones:
  1. Es donde se concentra la mayoría de los accidentes graves y con muerto que
     reporta COSEVI (literatura y los propios boletines de COSEVI lo confirman).
  2. La red cantonal completa son centenares de miles de tramos sueltos, sin
     limpieza topológica -- segmentarla entera de forma confiable es un trabajo
     aparte, no algo para resolver de paso en este cambio.
Ampliar a la red cantonal queda pendiente como una siguiente fase, si los datos
de este primer corte muestran que vale la pena.

CÓMO SEGMENTA
-------------
1. Baja la Red Vial Nacional del MOPT (WFS, servicio ya catalogado en
   data/base/fuentes.json como "mopt-red-vial-nacional"), la reproyecta a
   CRTM05 (metros) y corta cada tramo en pedazos de ~200 m (el último pedazo de
   cada tramo puede quedar más corto; nunca se bota).
2. Lee el caché de puntos crudos que deja scripts/descargar_siniestralidad.py
   (.cache/cosevi/accidentes_crudos.csv, ya en CRTM05) y asigna cada accidente
   con víctimas al segmento más cercano, con un radio máximo de 80 m (más
   allá de eso, se descarta: es más probable que sea una calle cantonal fuera
   de esta red que un error de GPS).
3. Sin el accidente 2019-2020 (no existe ese dato, ver descargar_siniestralidad.py),
   así que el conteo por segmento es la suma de 2014-2018 + 2021-2025 -- un
   acumulado de varios años, no una serie anual (a esta escala, un segmento con
   un solo accidente por año sería demasiado ruidoso para colorear año por año).

Requiere que scripts/descargar_siniestralidad.py ya haya corrido en esta misma
sesión (deja el caché de puntos). Si no existe, este script avisa y no truena
el resto del pipeline de OBSERVA.
"""
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
CRUDOS_ACCIDENTES = RAIZ / ".cache" / "cosevi" / "accidentes_crudos.csv"
SALIDA = RAIZ / "atlas" / "datos" / "siniestros_segmentos.geojson"

WFS_MOPT = "https://dservices8.arcgis.com/ZqXGDrsqPTc7VmWp/arcgis/services/Mapa/WFSServer"
CAPA_MOPT = "Mapa:Red_Vial_Nacional_MOPT"

LARGO_SEGMENTO_M = 200
RADIO_ASIGNACION_M = 80


def descargar(url, timeout=120):
    req = urllib.request.Request(url, headers={"User-Agent": "PlanoExactoCR-OBSERVA/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def bajar_red_vial_nacional():
    """GeoJSON de la Red Vial Nacional en WGS84 (se reproyecta después)."""
    campos = urllib.parse.quote("Ruta,Jerarquia,Descripcio")
    url = (f"{WFS_MOPT}?service=WFS&version=2.0.0&request=GetFeature&typeName={CAPA_MOPT}"
           f"&outputFormat=application/json&srsName=EPSG:4326&propertyName={campos}")
    datos = json.loads(descargar(url))
    rasgos = datos.get("features", [])
    print(f"  {len(rasgos)} tramos de la Red Vial Nacional (MOPT)")
    return rasgos


def segmentar(rasgos):
    """Devuelve una lista de (segmento_id, ruta, LineString en CRTM05)."""
    from pyproj import Transformer
    from shapely.geometry import shape
    from shapely.ops import substring, transform as shp_transform

    transformer = Transformer.from_crs("EPSG:4326", "EPSG:5367", always_xy=True)
    segmentos = []
    for i, r in enumerate(rasgos):
        geom = r.get("geometry")
        if not geom:
            continue
        linea = shp_transform(transformer.transform, shape(geom))
        if linea.geom_type == "MultiLineString":
            partes = list(linea.geoms)
        elif linea.geom_type == "LineString":
            partes = [linea]
        else:
            continue
        ruta = (r.get("properties") or {}).get("Ruta") or "s/r"
        for j, parte in enumerate(partes):
            largo = parte.length
            if largo <= 0:
                continue
            n_pedazos = max(1, round(largo / LARGO_SEGMENTO_M))
            paso = largo / n_pedazos
            for k in range(n_pedazos):
                ini, fin = k * paso, min((k + 1) * paso, largo)
                pedazo = substring(parte, ini, fin)
                if pedazo.length <= 0:
                    continue
                segmentos.append({
                    "segmento_id": f"{ruta}-{i:05d}-{j:03d}-{k:03d}",
                    "ruta": str(ruta),
                    "geom": pedazo,
                })
    print(f"  {len(segmentos)} segmentos de ~{LARGO_SEGMENTO_M} m")
    return segmentos


def leer_puntos_accidentes():
    import csv
    if not CRUDOS_ACCIDENTES.exists():
        print(f"  AVISO: no existe {CRUDOS_ACCIDENTES.relative_to(RAIZ)} -- corra primero "
              "scripts/descargar_siniestralidad.py. Se omite esta capa.")
        return []
    with CRUDOS_ACCIDENTES.open(encoding="utf-8") as fh:
        filas = list(csv.DictReader(fh))
    puntos = []
    for r in filas:
        if r["con_victimas"] not in ("True", "1", "true"):
            continue
        try:
            puntos.append((float(r["xcrtm05"]), float(r["ycrtm05"])))
        except (TypeError, ValueError):
            continue
    print(f"  {len(puntos)} accidentes con víctimas (de {len(filas)} puntos crudos)")
    return puntos


def asignar(segmentos, puntos):
    from shapely.geometry import Point
    from shapely.strtree import STRtree

    if not segmentos or not puntos:
        return {s["segmento_id"]: 0 for s in segmentos}
    arbol = STRtree([s["geom"] for s in segmentos])
    conteo = {s["segmento_id"]: 0 for s in segmentos}
    asignados, descartados = 0, 0
    for x, y in puntos:
        p = Point(x, y)
        idx = arbol.query_nearest(p, max_distance=RADIO_ASIGNACION_M)
        if len(idx) == 0:
            descartados += 1
            continue
        conteo[segmentos[int(idx[0])]["segmento_id"]] += 1
        asignados += 1
    print(f"  {asignados} accidentes asignados a un segmento, {descartados} descartados "
          f"(a más de {RADIO_ASIGNACION_M} m de la Red Vial Nacional)")
    return conteo


def main():
    print("Bajando Red Vial Nacional (MOPT)...")
    try:
        rasgos = bajar_red_vial_nacional()
    except (urllib.error.URLError, TimeoutError) as e:
        print(f"  ERROR: no se pudo bajar la Red Vial Nacional ({e}); se aborta sin tocar la salida existente")
        return 1

    print("Segmentando en tramos de ~200 m...")
    segmentos = segmentar(rasgos)

    print("Leyendo accidentes con víctimas (caché de descargar_siniestralidad.py)...")
    puntos = leer_puntos_accidentes()
    if not puntos:
        return 0  # sin puntos no hay nada que cruzar; no se sobrescribe con ceros

    print("Asignando accidentes al segmento más cercano...")
    conteo = asignar(segmentos, puntos)

    from shapely.geometry import mapping
    from pyproj import Transformer
    from shapely.ops import transform as shp_transform

    a_wgs84 = Transformer.from_crs("EPSG:5367", "EPSG:4326", always_xy=True)
    features = []
    for s in segmentos:
        geom_wgs84 = shp_transform(a_wgs84.transform, s["geom"])
        features.append({
            "type": "Feature",
            "geometry": mapping(geom_wgs84),
            "properties": {
                "segmento_id": s["segmento_id"],
                "ruta": s["ruta"],
                "siniestros_con_victimas": conteo.get(s["segmento_id"], 0),
            },
        })
    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    SALIDA.write_text(json.dumps({"type": "FeatureCollection", "features": features},
                                  separators=(",", ":")), encoding="utf-8")
    con_dato = sum(1 for f in features if f["properties"]["siniestros_con_victimas"] > 0)
    print(f"  {SALIDA.relative_to(RAIZ)}: {len(features)} segmentos, {con_dato} con al menos un accidente")
    return 0


if __name__ == "__main__":
    sys.exit(main())
