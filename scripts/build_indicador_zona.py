#!/usr/bin/env python3
"""Calcula los indicadores propios de OBSERVA y escribe observa/datos/indicador_zona.json.

intencion_construccion = m2 CFIA (intencion de construccion), solo por canton. Indicador
                          preliminar: usa unicamente el CFIA, mientras no haya INEC con
                          que cruzarlo. Real, no fabricado -- solo mas parcial que los otros dos.
fuga_constructiva      = m2 CFIA (intencion) - m2 INEC (obras aprobadas), por canton y periodo.
costo_m2_construccion  = valor de construccion declarado / area edificada, por canton (INEC).
valor_terreno_mercado  = mediana de $/m2 de terreno (referencias de muestra del ONT), por
                          canton y año. Historico real pero discontinuo: 2007-2009 y
                          2015-2022, nada mas -- ver scripts/actualizar_valor_terreno.py.

Entrada (ver observa/datos/fuentes/LEEME.md — se transcriben a mano de los PDF del CFIA
y del INEC, o se agregan de los servicios ArcGIS del ONT; nunca se inventan):
  observa/datos/fuentes/cfia_m2_cantonal.csv       codigo_canton,canton,periodo,m2_cfia
  observa/datos/fuentes/inec_obras_cantonal.csv    codigo_canton,canton,periodo,valor_colones,area_m2,m2_aprobados
  observa/datos/fuentes/valor_terreno_cantonal.csv codigo_canton,canton,periodo,valor_usd_m2,muestras

Si el CSV correspondiente todavia no existe, el indicador queda con valor=None y
estado="pendiente" para ese canton/periodo — nunca se calcula con un numero
inventado ni se deja en cero.
"""
import csv
import json
from datetime import date, datetime, timezone
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
FUENTES = RAIZ / "observa" / "datos" / "fuentes"
SALIDA = RAIZ / "observa" / "datos" / "indicador_zona.json"
CANTONES_GEOJSON = RAIZ / "data" / "cantones.geojson"

FUENTE_CFIA = "CFIA — Perspectivas de la construcción (intención de construcción, m2 por cantón)"
FUENTE_INEC = "INEC — Estadísticas de la Construcción (valor y área declarados por cantón)"
FUENTE_ONT = "ONT, Ministerio de Hacienda — referencias de valor de terreno (muestras georreferenciadas)"

# Periodos de las fuentes no coinciden en formato: CFIA usa el año de la publicación
# (ej. "2025"), INEC publicaria por trimestre (ej. "2026-Q3"). intencion_construccion
# es el unico indicador que depende solo de CFIA, asi que se calcula sobre los
# periodos propios de CFIA, no sobre la union con INEC.


def leer_csv(ruta):
    if not ruta.exists():
        return {}
    filas = {}
    with ruta.open(encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            clave = (int(row["codigo_canton"]), row["periodo"])
            filas[clave] = row
    return filas


def cantones():
    datos = json.loads(CANTONES_GEOJSON.read_text(encoding="utf-8"))
    return [(f["properties"]["c"], f["properties"]["k"]) for f in datos["features"]]


def main():
    hoy = date.today().isoformat()
    ahora = datetime.now(timezone.utc).isoformat()

    cfia = leer_csv(FUENTES / "cfia_m2_cantonal.csv")
    inec = leer_csv(FUENTES / "inec_obras_cantonal.csv")
    ont = leer_csv(FUENTES / "valor_terreno_cantonal.csv")

    periodos = sorted({p for (_, p) in cfia} | {p for (_, p) in inec} | {p for (_, p) in ont}) or ["2026-Q3"]

    filas = []
    for codigo, canton in cantones():
        for periodo in periodos:
            fila_cfia = cfia.get((codigo, periodo))
            fila_inec = inec.get((codigo, periodo))
            fila_ont = ont.get((codigo, periodo))

            # --- intencion_construccion (solo CFIA; preliminar) ---
            if fila_cfia:
                filas.append({
                    "codigo_zona": codigo, "canton": canton, "periodo": periodo,
                    "indicador": "intencion_construccion",
                    "valor": round(float(fila_cfia["m2_cfia"]), 1),
                    "cobertura": 1, "fuente": FUENTE_CFIA,
                    "fecha_captura": hoy, "estado": "calculado",
                })
            else:
                filas.append({
                    "codigo_zona": codigo, "canton": canton, "periodo": periodo,
                    "indicador": "intencion_construccion", "valor": None, "cobertura": 0,
                    "fuente": None, "fecha_captura": None, "estado": "pendiente",
                })

            # --- fuga_constructiva ---
            if fila_cfia and fila_inec:
                m2_cfia = float(fila_cfia["m2_cfia"])
                m2_aprobados = float(fila_inec["m2_aprobados"])
                filas.append({
                    "codigo_zona": codigo, "canton": canton, "periodo": periodo,
                    "indicador": "fuga_constructiva",
                    "valor": round(m2_cfia - m2_aprobados, 1),
                    "cobertura": 1, "fuente": f"{FUENTE_CFIA}; {FUENTE_INEC}",
                    "fecha_captura": hoy, "estado": "calculado",
                })
            else:
                filas.append({
                    "codigo_zona": codigo, "canton": canton, "periodo": periodo,
                    "indicador": "fuga_constructiva", "valor": None, "cobertura": 0,
                    "fuente": None, "fecha_captura": None, "estado": "pendiente",
                })

            # --- costo_m2_construccion ---
            if fila_inec and float(fila_inec.get("area_m2") or 0) > 0:
                costo = float(fila_inec["valor_colones"]) / float(fila_inec["area_m2"])
                filas.append({
                    "codigo_zona": codigo, "canton": canton, "periodo": periodo,
                    "indicador": "costo_m2_construccion",
                    "valor": round(costo, 0),
                    "cobertura": 1, "fuente": FUENTE_INEC,
                    "fecha_captura": hoy, "estado": "calculado",
                })
            else:
                filas.append({
                    "codigo_zona": codigo, "canton": canton, "periodo": periodo,
                    "indicador": "costo_m2_construccion", "valor": None, "cobertura": 0,
                    "fuente": None, "fecha_captura": None, "estado": "pendiente",
                })

            # --- valor_terreno_mercado (ONT, discontinuo: 2007-2009 y 2015-2022) ---
            if fila_ont:
                filas.append({
                    "codigo_zona": codigo, "canton": canton, "periodo": periodo,
                    "indicador": "valor_terreno_mercado",
                    "valor": round(float(fila_ont["valor_usd_m2"]), 2),
                    "cobertura": 1, "fuente": f"{FUENTE_ONT} (mediana de {fila_ont['muestras']} muestras)",
                    "fecha_captura": hoy, "estado": "calculado",
                })
            else:
                filas.append({
                    "codigo_zona": codigo, "canton": canton, "periodo": periodo,
                    "indicador": "valor_terreno_mercado", "valor": None, "cobertura": 0,
                    "fuente": None, "fecha_captura": None, "estado": "pendiente",
                })

    salida = {
        "esquema": "codigo_zona, canton, periodo, indicador, valor, cobertura, fuente, fecha_captura, estado",
        "generado": ahora,
        "indicadores": {
            "intencion_construccion": "m2 CFIA (intencion de construccion), solo por canton -- preliminar, sin cruzar con INEC",
            "fuga_constructiva": "m2 CFIA (intencion) menos m2 INEC (obras aprobadas), por canton y periodo",
            "costo_m2_construccion": "valor de construccion declarado entre area edificada, INEC, por canton",
            "valor_terreno_mercado": "mediana de USD/m2 de terreno (muestras del ONT), por canton y año -- historico discontinuo 2007-2009 y 2015-2022",
        },
        "filas": filas,
    }
    SALIDA.write_text(json.dumps(salida, ensure_ascii=False, indent=2), encoding="utf-8")
    calculadas = sum(1 for f in filas if f["estado"] == "calculado")
    print(f"{len(filas)} filas escritas en {SALIDA} ({calculadas} calculadas, {len(filas) - calculadas} pendientes)")


if __name__ == "__main__":
    main()
