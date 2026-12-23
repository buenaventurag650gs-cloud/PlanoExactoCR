#!/usr/bin/env python3
"""Pega los indicadores distritales del CFIA a la geometría de los 494 distritos.

Salida: atlas/datos/cfia_distrital.geojson, que el Atlas municipal carga como un
archivo local más (igual que datos/suelos_ordenes_cr_2015.geojson). Se arma así, y
no uniendo tablas en vivo por nombre de distrito, porque las fuentes escriben los
nombres distinto entre sí ("Varablanca" contra "Vara Blanca", "Pejibaye" contra
"Pejivalle", "León Cortés" contra "León Cortés Castro"): el cruce se resuelve una
sola vez acá, contra el mismo data/distritos.geojson que ya usa todo el repo, y el
visor recibe la geometría con los valores adentro.

Ventana: los cinco años completos más recientes (2021-2025). No se usa 2026 porque
va parcial (enero-octubre) y arrastraría los totales hacia abajo sin que se note en
el mapa. Cinco años en vez de uno porque a nivel de distrito un solo año es ruidoso:
hay distritos con dos o tres proyectos al año.
"""
import csv
import json
from collections import defaultdict
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ENTRADA = RAIZ / "observa" / "datos" / "fuentes" / "cfia_distrital.csv"
DISTRITOS = RAIZ / "data" / "distritos.geojson"
SALIDA = RAIZ / "atlas" / "datos" / "cfia_distrital.geojson"

VENTANA = [str(a) for a in range(2021, 2026)]
MIN_PROYECTOS_NIVELES = 5


def main():
    acum = defaultdict(lambda: defaultdict(float))
    with ENTRADA.open(encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            if r["periodo"] not in VENTANA:
                continue
            a = acum[int(r["codigo"])]
            for campo in ("m2_total", "m2_habitacional", "m2_interes_social", "m2_nuevo",
                          "proyectos", "proyectos_con_niveles", "niveles_suma"):
                a[campo] += float(r[campo])

    geo = json.loads(DISTRITOS.read_text(encoding="utf-8"))
    con_dato = 0
    for f in geo["features"]:
        codigo = f["properties"]["c"]
        a = acum.get(codigo)
        props = {
            "codigo": codigo,
            "distrito": f["properties"]["d"],
            "canton": f["properties"]["k"],
            "periodo": f"{VENTANA[0]}-{VENTANA[-1]}",
        }
        if a and a["m2_total"] > 0:
            con_dato += 1
            props["m2_total"] = round(a["m2_total"])
            props["m2_interes_social"] = round(a["m2_interes_social"])
            props["proyectos"] = int(a["proyectos"])
            props["pct_habitacional"] = round(100 * a["m2_habitacional"] / a["m2_total"], 1)
            props["pct_obra_nueva"] = round(100 * a["m2_nuevo"] / a["m2_total"], 1)
            if a["proyectos_con_niveles"] >= MIN_PROYECTOS_NIVELES:
                props["pisos_prom"] = round(a["niveles_suma"] / a["proyectos_con_niveles"], 2)
        f["properties"] = props

    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    SALIDA.write_text(json.dumps(geo, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    kb = SALIDA.stat().st_size / 1024
    print(f"{SALIDA.relative_to(RAIZ)}: {len(geo['features'])} distritos, {con_dato} con dato, {kb:,.0f} kB")

    # Cuantiles, para elegir los cortes de color con la distribución real y no a ojo.
    for campo in ("m2_total", "m2_interes_social", "pct_habitacional", "pisos_prom"):
        vals = sorted(f["properties"][campo] for f in geo["features"] if campo in f["properties"])
        if not vals:
            continue
        q = [vals[int(p * (len(vals) - 1))] for p in (0, .2, .4, .6, .8, .95, 1)]
        print(f"  {campo:20s} n={len(vals):3d}  min/p20/p40/p60/p80/p95/max = " +
              " ".join(f"{v:,.4g}" for v in q))


if __name__ == "__main__":
    main()
