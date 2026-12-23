#!/usr/bin/env python3
"""Pega las capas de valor de suelo del ONT a la geometría de los 494 distritos.

Salida: atlas/datos/plusvalia_distrital.geojson, que el Atlas municipal carga como
un archivo local más (igual que datos/cfia_distrital.geojson). Un solo archivo
alimenta cuatro capas del catálogo, porque las cuatro se leen sobre la misma
geometría y se responden mejor juntas:

  cambio_anual_pct     cuánto subió por año el valor del terreno (plusvalía)
  cambio_relativo_pp   cuánto subió de MÁS que la mediana del país (divergente)
  valor_base_usd_m2    de cuánto partía (sin esto, el porcentaje engaña)
  valor_ont_crc_m2     cuánto vale hoy, según las zonas homogéneas vigentes

Se arma así, y no uniendo tablas en vivo por nombre de distrito, porque las
fuentes escriben los nombres distinto entre sí: el cruce se resuelve una sola vez
acá contra el mismo data/distritos.geojson que usa todo el repo.

Las dos entradas las arman otros scripts, cada uno con su propia fuente:
  observa/datos/fuentes/plusvalia_distrital.csv        scripts/construir_plusvalia.py
  observa/datos/fuentes/valor_terreno_ont_distrital.csv scripts/historizar_zonas_homogeneas.py

OJO con mezclar las dos en un mismo mapa: la plusvalía va en US$ (muestras
puntuales del ONT, 2007-2009 contra 2015-2022) y el valor vigente va en ₡ (zonas
homogéneas de hoy). No se convierte una a la otra ni se calcula plusvalía contra
el valor vigente: son levantamientos distintos, con metodología distinta.
"""
import csv
import json
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
FUENTES = RAIZ / "observa" / "datos" / "fuentes"
PLUSVALIA = FUENTES / "plusvalia_distrital.csv"
ONT_VIGENTE = FUENTES / "valor_terreno_ont_distrital.csv"
# Se usa el trazo liviano (simplificado a ~100 m), no data/distritos.geojson: es un
# coroplético que se lee a escala de país, y el archivo preciso del IGN pesa 4,3 MB
# contra 685 kB del liviano -- seis veces más para un borde que a esa escala no se ve.
DISTRITOS = RAIZ / "data" / "distritos_liviano.geojson"
SALIDA = RAIZ / "atlas" / "datos" / "plusvalia_distrital.geojson"


def leer(ruta, clave):
    if not ruta.exists():
        print(f"  falta {ruta.relative_to(RAIZ)}, se omite")
        return {}
    with ruta.open(encoding="utf-8") as fh:
        return {int(r[clave]): r for r in csv.DictReader(fh)}


def ultimo_por_zona(ruta, clave):
    """El valor vigente trae un periodo por cada cambio detectado; para el mapa
    se usa el más reciente de cada distrito."""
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
    pv = leer(PLUSVALIA, "codigo_distrito")
    ont = ultimo_por_zona(ONT_VIGENTE, "codigo_distrito")

    geo = json.loads(DISTRITOS.read_text(encoding="utf-8"))
    con_pv = con_ont = 0
    for f in geo["features"]:
        codigo = f["properties"]["c"]
        props = {
            "codigo": codigo,
            "distrito": f["properties"]["d"],
            "canton": f["properties"]["k"],
        }

        r = pv.get(codigo)
        if r:
            con_pv += 1
            props.update({
                "cambio_anual_pct": float(r["cambio_anual_pct"]),
                "cambio_relativo_pp": float(r["cambio_relativo_pp"]),
                "valor_base_usd_m2": float(r["valor_base_usd_m2"]),
                "valor_final_usd_m2": float(r["valor_final_usd_m2"]),
                "anio_base": int(r["anio_base"]),
                "anio_final": int(r["anio_final"]),
                "lapso_anios": int(r["lapso_anios"]),
                "muestras": min(int(r["muestras_base"]), int(r["muestras_final"])),
            })

        v = ont.get(codigo)
        if v:
            con_ont += 1
            props["valor_ont_crc_m2"] = round(float(v["valor_crc_m2"]))
            props["zonas_ont"] = int(v["muestras"])
            props["periodo_ont"] = v["periodo"]

        f["properties"] = props

    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    SALIDA.write_text(json.dumps(geo, ensure_ascii=False, separators=(",", ":")),
                      encoding="utf-8")
    kb = SALIDA.stat().st_size / 1024
    print(f"{SALIDA.relative_to(RAIZ)}: {len(geo['features'])} distritos, "
          f"{con_pv} con plusvalía, {con_ont} con valor vigente, {kb:,.0f} kB")

    # Cuantiles, para elegir los cortes de color con la distribución real y no a ojo.
    for campo in ("cambio_anual_pct", "cambio_relativo_pp", "valor_base_usd_m2",
                  "valor_ont_crc_m2"):
        vals = sorted(f["properties"][campo] for f in geo["features"]
                      if campo in f["properties"])
        if not vals:
            continue
        q = [vals[int(p * (len(vals) - 1))] for p in (0, .2, .4, .5, .6, .8, .95, 1)]
        print(f"  {campo:20s} n={len(vals):3d}  min/p20/p40/p50/p60/p80/p95/max = " +
              " ".join(f"{v:,.4g}" for v in q))


if __name__ == "__main__":
    main()
