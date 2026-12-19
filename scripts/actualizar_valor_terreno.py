#!/usr/bin/env python3
"""Descarga las referencias de valor de terreno del ONT y arma la serie cantonal histórica.

Fuente: dos servicios ArcGIS REST del Órgano de Normalización Técnica (ONT),
Ministerio de Hacienda, con puntos de muestra individuales (no los polígonos de
zonas homogéneas, que no tienen año): cada punto trae provincia, cantón,
distrito, año y valor de terreno en dólares.

  - Referencias_Valor_2007_2009 -- 33 350 puntos, años 2007-2009
  - Referencias_Valor_terreno (capa "Muestras_Total") -- 35 954 puntos, años
    2015-2022

No cubre 2010-2014, 2019 ni 2023-2026 -- esos huecos quedan "pendiente", no se
rellenan ni se interpolan.

Agrega la mediana de $/m2 por cantón y año (mediana, no promedio: el rango va
de ~$0.24 a ~$14 000/m2 por zonas comerciales atípicas, y la mediana no se
deja arrastrar por esos extremos). Escribe
observa/datos/fuentes/valor_terreno_cantonal.csv con columnas
codigo_canton,canton,periodo,valor_usd_m2,muestras.
"""
import csv
import json
import statistics
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
CANTONES_GEOJSON = RAIZ / "data" / "cantones.geojson"
SALIDA = RAIZ / "observa" / "datos" / "fuentes" / "valor_terreno_cantonal.csv"

SERVIDOR = "https://sig.hacienda.go.cr/server/rest/services"
PAGINA = 2000

# Cada entrada: (url de la capa, campo de año, campo de provincia, campo de
# cantón, campo de valor)
FUENTES = [
    (f"{SERVIDOR}/Referencias_Valor_2007_2009/MapServer/0",
     "ANNO", "CODIGO_PRO", "CODIGO_CAN", "Valor_dola"),
    (f"{SERVIDOR}/Referencias_Valor_terreno/MapServer/2",
     "A\u00d1O", "PROVINCIA", "CANTON", "Valor_Dolare"),
]


def cantones():
    datos = json.loads(CANTONES_GEOJSON.read_text(encoding="utf-8"))
    return {f["properties"]["c"]: f["properties"]["k"] for f in datos["features"]}


def paginar(url_capa, campos):
    offset = 0
    out_fields = urllib.parse.quote(",".join(campos))
    while True:
        url = (f"{url_capa}/query?where=1=1&outFields={out_fields}"
               f"&resultOffset={offset}&resultRecordCount={PAGINA}"
               f"&returnGeometry=false&f=json")
        with urllib.request.urlopen(url, timeout=60) as r:
            datos = json.load(r)
        feats = datos.get("features", [])
        if not feats:
            break
        for f in feats:
            yield f["attributes"]
        if len(feats) < PAGINA:
            break
        offset += PAGINA


def main():
    mapa_cantones = cantones()
    # (codigo, periodo) -> lista de valores
    valores = defaultdict(list)

    for url_capa, campo_anio, campo_prov, campo_canton, campo_valor in FUENTES:
        n = 0
        for attrs in paginar(url_capa, [campo_anio, campo_prov, campo_canton, campo_valor]):
            anio = attrs.get(campo_anio)
            prov = attrs.get(campo_prov)
            cant = attrs.get(campo_canton)
            valor = attrs.get(campo_valor)
            if not anio or not prov or not cant or valor is None or valor <= 0:
                continue
            try:
                codigo = int(prov) * 100 + int(cant)
            except (TypeError, ValueError):
                continue
            if codigo not in mapa_cantones:
                continue
            valores[(codigo, str(anio))].append(float(valor))
            n += 1
        print(f"{url_capa.rsplit('/', 2)[-2]}: {n} puntos usables")

    filas = []
    for (codigo, periodo), lista in valores.items():
        filas.append({
            "codigo_canton": codigo,
            "canton": mapa_cantones[codigo],
            "periodo": periodo,
            "valor_usd_m2": round(statistics.median(lista), 2),
            "muestras": len(lista),
        })
    filas.sort(key=lambda r: (r["periodo"], r["codigo_canton"]))

    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    with SALIDA.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=["codigo_canton", "canton", "periodo", "valor_usd_m2", "muestras"])
        w.writeheader()
        for fila in filas:
            w.writerow(fila)

    periodos = sorted({f["periodo"] for f in filas})
    print(f"\n{len(filas)} filas (cantón x periodo) escritas en {SALIDA}")
    print(f"Periodos con datos: {periodos}")
    print(f"Cantones distintos cubiertos: {len({f['codigo_canton'] for f in filas})}")


if __name__ == "__main__":
    main()
