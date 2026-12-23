#!/usr/bin/env python3
"""Mide el tamaño real (a escala nacional) de las capas IGN 1:5.000 que el Atlas hoy pide
en vivo por cantón, para decidir si conviene tener un archivo nacional propio de cada una
en vez de seguir pidiéndolas al SNIT cada vez.

No corre en el sandbox de Claude: ese entorno no tiene salida de red hacia dominios .go.cr.
Corre en el runner de GitHub Actions (.github/workflows/medir_capas.yml), que sí llega a
estos servidores — es el mismo runner que ya consulta el catastro todos los días.

Para cada capa:
  1. resultType=hits  -> cuántos elementos tiene a escala nacional (sin bajar nada).
  2. Una muestra de 200 elementos -> bytes reales por elemento, para estimar el archivo
     completo (en vez de asumir un tamaño parejo para las 6).
"""
import json
import time

import requests

# Mismo user-agent que ya usa scripts/actualizar.py contra el catastro del SNIT todos los
# días: sin él, geos.snitcr.go.cr corta la conexión sin responder (confirmado: la primera
# corrida de este script, con urllib y sin user-agent, falló así en las 6 capas).
UA = {"user-agent": "PlanoExactoCR/1.0 (medicion puntual de capas)"}

BASE = "https://geos.snitcr.go.cr/be/IGN_5/wfs"

CAPAS = {
    "urbano_5000": "Uso urbano 1:5mil",
    "cultivos2017_5k": "Cultivos 1:5mil",
    "curvas_5000": "Curvas de nivel 10m",
    "hidrografia_5000": "Red hídrica",
    "edificaciones2017_5k": "Edificaciones",
    "vias_5000": "Red vial (cantonal + nacional + puentes + vía férrea, un solo WFS)",
}


def pedir(url, timeout=120):
    r = requests.get(url, headers=UA, timeout=timeout)
    r.raise_for_status()
    return r.content


def contar(typename):
    url = (f"{BASE}?service=WFS&version=2.0.0&request=GetFeature&typeName={typename}"
           f"&resultType=hits")
    xml = pedir(url).decode("utf-8", "replace")
    # La respuesta de "hits" es un FeatureCollection vacío con el total en un atributo
    # (numberMatched en WFS 2.0, totalFeatures en implementaciones más viejas de GeoServer).
    import re
    m = re.search(r'numberMatched="(\d+)"', xml) or re.search(r'totalFeatures="(\d+)"', xml)
    return int(m.group(1)) if m else None


def muestra_bytes_por_elemento(typename, n=200):
    url = (f"{BASE}?service=WFS&version=2.0.0&request=GetFeature&typeName={typename}"
           f"&outputFormat=application/json&count={n}")
    datos = pedir(url)
    fc = json.loads(datos)
    n_real = len(fc.get("features", []))
    if not n_real:
        return None, len(datos)
    return len(datos) / n_real, len(datos)


def main():
    print(f"{'capa':<22} {'elementos (país)':>17} {'bytes/elem':>11} {'estimado nacional':>18}")
    print("-" * 75)
    resultados = {}
    for typename, nombre in CAPAS.items():
        try:
            total = contar(typename)
            time.sleep(1)  # no golpear el servidor de un tirón
            bpe, muestra_bytes = muestra_bytes_por_elemento(typename)
            time.sleep(1)
        except Exception as e:
            print(f"{typename:<22} ERROR: {e}")
            resultados[typename] = {"nombre": nombre, "error": str(e)}
            continue
        estimado = int(total * bpe) if (total and bpe) else None
        resultados[typename] = {
            "nombre": nombre, "elementos": total,
            "bytes_por_elemento": round(bpe, 1) if bpe else None,
            "estimado_bytes": estimado,
        }
        est_mb = f"{estimado / 1_048_576:.1f} MB" if estimado else "?"
        print(f"{typename:<22} {total or '?':>17} {round(bpe) if bpe else '?':>11} {est_mb:>18}")

    with open("medidas_capas_pesadas.json", "w", encoding="utf-8") as f:
        json.dump(resultados, f, ensure_ascii=False, indent=1)
    print("\nEscrito medidas_capas_pesadas.json")


if __name__ == "__main__":
    main()
