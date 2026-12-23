#!/usr/bin/env python3
"""Pre-une el déficit habitacional CUANTITATIVO por distrito (Censo 2011, MIVAH) sobre
data/distritos.geojson, para llenar el hueco que M8.6 (Déficit de vivienda) del Atlas
documenta explícitamente: "Déficit cuantitativo (unidades nuevas): el INEC no lo
publica con geometría distrital." Esa capa cualitativo ya existente usa una fuente más
reciente (Estimaciones INEC 2022); esta es más vieja (Censo 2011) porque es la única
con el cuantitativo desagregado a distrito.

Salida: atlas/datos/deficit_cuantitativo_distrital.geojson
"""
import json
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
CSV_DISTRITAL = RAIZ / "observa" / "datos" / "fuentes" / "deficit_mivah_distrital.csv"
DISTRITOS_GEOJSON = RAIZ / "data" / "distritos.geojson"
SALIDA = RAIZ / "atlas" / "datos" / "deficit_cuantitativo_distrital.geojson"


def main():
    import csv
    datos = {}
    with CSV_DISTRITAL.open(encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            datos[int(r["codigo_distrito"])] = {
                "cuantitativo": float(r["cuantitativo"]),
                "total_viviendas": float(r["total_viviendas"]),
                "dh": float(r["dh"]),
                "peso_dh": float(r["peso_dh"]),
            }

    d = json.loads(DISTRITOS_GEOJSON.read_text())
    con_dato = 0
    for f in d["features"]:
        p = f["properties"]
        fila = datos.get(p["c"])
        if fila and fila["total_viviendas"] > 0:
            p["cuantitativo"] = round(fila["cuantitativo"])
            p["cuantitativo_pct"] = round(100 * fila["cuantitativo"] / fila["total_viviendas"], 1)
            con_dato += 1

    SALIDA.write_text(json.dumps(d, ensure_ascii=False))
    print(f"{SALIDA.relative_to(RAIZ)}: {len(d['features'])} distritos, {con_dato} con dato "
          f"({SALIDA.stat().st_size // 1024} kB)")

    valores = sorted(f["properties"]["cuantitativo_pct"] for f in d["features"]
                      if "cuantitativo_pct" in f["properties"])
    def pct(p):
        return valores[int(len(valores) * p)]
    print("Cuantiles cuantitativo_pct:", [round(pct(p), 2) for p in (0, 0.2, 0.4, 0.6, 0.8, 0.95)],
          "max", valores[-1])


if __name__ == "__main__":
    main()
