#!/usr/bin/env python3
"""Pega siniestros_distrital.csv e infracciones_distrital.csv a la geometría de
los 494 distritos, para la capa coroplética del Atlas.

Salida: atlas/datos/siniestralidad_distrital.geojson. Mismo patrón que
build_plusvalia_distrital_geojson.py: se resuelve el cruce una sola vez acá
contra data/distritos_liviano.geojson, en vez de unir tablas en vivo por nombre.

Las dos entradas traen un periodo (año) por distrito, no una serie completa
pareja -- se usa el año MÁS RECIENTE con dato de cada distrito (igual que el
valor vigente del ONT), porque el Atlas pinta un solo valor por zona, no un
selector de periodos como OBSERVA.
"""
import csv
import json
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
FUENTES = RAIZ / "observa" / "datos" / "fuentes"
SINIESTROS = FUENTES / "siniestros_distrital.csv"
INFRACCIONES = FUENTES / "infracciones_distrital.csv"
DISTRITOS = RAIZ / "data" / "distritos_liviano.geojson"
SALIDA = RAIZ / "atlas" / "datos" / "siniestralidad_distrital.geojson"


def ultimo_por_zona(ruta, clave):
    if not ruta.exists():
        print(f"  falta {ruta.relative_to(RAIZ)}, se omite")
        return {}
    out = {}
    with ruta.open(encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            codigo = int(r[clave])
            previo = out.get(codigo)
            if previo is None or r["periodo"] >= previo["periodo"]:
                out[codigo] = r
    return out


def main():
    sin = ultimo_por_zona(SINIESTROS, "codigo_distrito")
    inf = ultimo_por_zona(INFRACCIONES, "codigo_distrito")

    geo = json.loads(DISTRITOS.read_text(encoding="utf-8"))
    con_sin = con_inf = 0
    for f in geo["features"]:
        codigo = f["properties"]["c"]
        props = {"codigo": codigo, "distrito": f["properties"]["d"], "canton": f["properties"]["k"]}

        r = sin.get(codigo)
        if r:
            con_sin += 1
            props.update({
                "siniestros_por_km2": float(r["siniestros_por_km2"]),
                "siniestros_con_victimas": int(r["siniestros_con_victimas"]),
                "area_km2": float(r["area_km2"]),
                "periodo_siniestros": r["periodo"],
            })

        v = inf.get(codigo)
        if v:
            con_inf += 1
            props["infracciones"] = int(v["infracciones"])
            props["periodo_infracciones"] = v["periodo"]

        f["properties"] = props

    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    SALIDA.write_text(json.dumps(geo, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    kb = SALIDA.stat().st_size / 1024
    print(f"{SALIDA.relative_to(RAIZ)}: {len(geo['features'])} distritos, "
          f"{con_sin} con siniestros, {con_inf} con infracciones, {kb:,.0f} kB")


if __name__ == "__main__":
    main()
