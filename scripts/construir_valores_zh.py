#!/usr/bin/env python3
"""Arma y mantiene M2.3.03 (Valores de suelo) a partir de datos ya existentes en
PlanoExactoCR — pero como un ARCHIVO propio, desvinculado de los remates activos.

No hay un geoservicio nacional del ONT/Hacienda con los valores de terreno por zonas
homogéneas: esos mapas los aprueba el ONT pero se publican cantón por cantón, casi
siempre como PDF estático de cada municipalidad (no como WFS/WMS en el SNIT).

Lo que SÍ tenemos ya armado: cada remate judicial en data/remates.json trae, cuando el
expediente lo informa, la zona homogénea ONT de su finca (ent.zh: código, clase, tipo de
vía, valor unitario en colones/m2) y su punto (ll). Es un dato real y oficial del ONT,
georreferenciado — pero data/remates.json es un listado VIVO: los remates ya rematados
o suspendidos salen de ahí con el tiempo. Si este mapa se generara de cero cada vez
leyendo solo el remates.json del momento, iría PERDIENDO puntos conforme esos remates
se retiran del listado, aunque el valor ONT de esa zona siga siendo válido.

Por eso esto no "genera" el archivo de salida: lo ARCHIVA. Cada corrida LEE lo que ya
hay en muni/datos/valores_suelo_zh.geojson (si existe) y le SUMA los puntos nuevos que
encuentre en el remates.json de hoy, sin tocar ni borrar los que ya estaban (identificados
por "exp", el expediente judicial, que no se repite). El archivo de salida queda como un
histórico que solo crece, independiente de qué remates sigan activos en este momento.

Uso: python3 -I scripts/construir_valores_zh.py
"""
import json
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ORIGEN = RAIZ / "data" / "remates.json"
ARCHIVO = RAIZ / "muni" / "datos" / "valores_suelo_zh.geojson"


def cargar_archivo():
    if not ARCHIVO.exists():
        return {"type": "FeatureCollection", "features": []}
    return json.loads(ARCHIVO.read_text(encoding="utf-8"))


def construir():
    remates = json.loads(ORIGEN.read_text(encoding="utf-8"))
    fc = cargar_archivo()
    ya_vistos = {f["properties"].get("exp") for f in fc["features"] if f["properties"].get("exp")}

    nuevos = 0
    for r in remates:
        exp = r.get("exp")
        if not exp or exp in ya_vistos:
            continue
        zh = (r.get("ent") or {}).get("zh")
        ll = r.get("ll")
        if not zh or not zh.get("v") or not ll or len(ll) != 2:
            continue
        fc["features"].append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [ll[0], ll[1]]},
            "properties": {
                "valor": zh.get("v"),
                "codigo_zona": zh.get("c"),
                "nombre_zona": zh.get("n"),
                "clase": zh.get("k"),
                "tipo_via": zh.get("u"),
                "canton": r.get("cn"),
                "exp": exp,
            },
        })
        ya_vistos.add(exp)
        nuevos += 1

    ARCHIVO.parent.mkdir(parents=True, exist_ok=True)
    ARCHIVO.write_text(json.dumps(fc, ensure_ascii=False), encoding="utf-8")
    print(f"+{nuevos} puntos nuevos; archivo acumulado: {len(fc['features'])} en total -> {ARCHIVO}")


if __name__ == "__main__":
    construir()
