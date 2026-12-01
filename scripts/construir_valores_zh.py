#!/usr/bin/env python3
"""Arma M2.3.03 (Valores de suelo) a partir de datos ya existentes en PlanoExactoCR.

No hay un geoservicio nacional del ONT/Hacienda con los valores de terreno por zonas
homogéneas: esos mapas los aprueba el ONT pero se publican cantón por cantón, casi
siempre como PDF estático de cada municipalidad (no como WFS/WMS en el SNIT).

Lo que SÍ tenemos ya armado: cada remate judicial en data/remates.json trae, cuando el
expediente lo informa, la zona homogénea ONT de su finca (ent.zh: código, clase, tipo de
vía, valor unitario en colones/m2) y su punto (ll). Esto no es la plataforma de valores
completa (no cubre el cantón entero, solo donde hubo un remate), pero es un dato real y
oficial del ONT, georreferenciado, lista para usar hoy mismo en vez de esperar a
conseguir el archivo de cada municipalidad una por una.

Genera muni/datos/valores_zh_remates.geojson: un punto por remate con zona homogénea.
"""
import json
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ORIGEN = RAIZ / "data" / "remates.json"
DESTINO = RAIZ / "muni" / "datos" / "valores_zh_remates.geojson"


def construir():
    remates = json.loads(ORIGEN.read_text(encoding="utf-8"))
    features = []
    for r in remates:
        zh = (r.get("ent") or {}).get("zh")
        ll = r.get("ll")
        if not zh or not zh.get("v") or not ll or len(ll) != 2:
            continue
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [ll[0], ll[1]]},
            "properties": {
                "valor": zh.get("v"),
                "codigo_zona": zh.get("c"),
                "nombre_zona": zh.get("n"),
                "clase": zh.get("k"),
                "tipo_via": zh.get("u"),
                "canton": r.get("cn"),
                "exp": r.get("exp"),
            },
        })
    fc = {"type": "FeatureCollection", "features": features}
    DESTINO.parent.mkdir(parents=True, exist_ok=True)
    DESTINO.write_text(json.dumps(fc, ensure_ascii=False), encoding="utf-8")
    print(f"{len(features)} puntos con zona homogénea ONT (de {len(remates)} remates) -> {DESTINO}")


if __name__ == "__main__":
    construir()
