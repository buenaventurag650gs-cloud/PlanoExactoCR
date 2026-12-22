#!/usr/bin/env python3
"""Chequeo de cordura tras reconstruir observa/datos/indicador_*.json.

No valida que los NÚMEROS sean correctos (eso ya lo hace cada script que arma
el CSV de entrada) — valida que la reconstrucción no haya roto la ESTRUCTURA:
que ningún indicador que antes tenía datos se haya quedado en cero, y que el
archivo no haya encogido de forma brusca e inexplicada. Pensado para correr
en el workflow de GitHub Actions, antes del commit: si este script termina
con error, el workflow no publica.

Uso: python3 scripts/validar_indicador_zona.py <anterior.json> <nuevo.json>
Sale con código 1 (y detalle en stdout) si encuentra algo sospechoso.
"""
import json
import sys

# Cuánto puede caer el total de filas de un indicador de una corrida a la
# siguiente antes de considerarlo sospechoso (y no una caída real, como un
# periodo que efectivamente trae menos zonas con dato).
CAIDA_MAXIMA = 0.5


def filas_por_indicador(d):
    cI = d["columnas"].index("indicador")
    out = {}
    for f in d["filas"]:
        clave = d["claves_indicador"][f[cI]]
        out[clave] = out.get(clave, 0) + 1
    return out


def main():
    if len(sys.argv) != 3:
        print("uso: validar_indicador_zona.py <anterior.json> <nuevo.json>")
        return 2
    ruta_anterior, ruta_nueva = sys.argv[1], sys.argv[2]

    with open(ruta_nueva, encoding="utf-8") as fh:
        nuevo = json.load(fh)

    problemas = []

    if not nuevo.get("filas"):
        problemas.append("el archivo nuevo no tiene ninguna fila")

    zonas_total = len({f[nuevo["columnas"].index("codigo_zona")] for f in nuevo["filas"]})
    if nuevo["nivel"] == "canton" and zonas_total < 80:
        problemas.append(f"solo {zonas_total} cantones con algún dato (se esperaban ~84)")
    if nuevo["nivel"] == "distrito" and zonas_total < 470:
        problemas.append(f"solo {zonas_total} distritos con algún dato (se esperaban ~494)")

    try:
        with open(ruta_anterior, encoding="utf-8") as fh:
            anterior = json.load(fh)
        antes = filas_por_indicador(anterior)
        ahora = filas_por_indicador(nuevo)
        for indicador, n_antes in antes.items():
            n_ahora = ahora.get(indicador, 0)
            if n_ahora == 0:
                problemas.append(f"{indicador}: tenía {n_antes} filas y ahora tiene 0")
            elif n_ahora < n_antes * CAIDA_MAXIMA:
                problemas.append(f"{indicador}: cayó de {n_antes} a {n_ahora} filas (más de la mitad)")
    except FileNotFoundError:
        print(f"(sin {ruta_anterior}, se omite la comparación contra la corrida anterior)")

    if problemas:
        print(f"VALIDACIÓN FALLIDA — {ruta_nueva}:")
        for p in problemas:
            print(f"  - {p}")
        return 1

    print(f"OK — {ruta_nueva}: {zonas_total} zonas, {len(nuevo['filas'])} filas, "
          f"{sum(1 for v in nuevo['indicadores'].values() if v['estado'] == 'con datos')} indicadores con dato")
    return 0


if __name__ == "__main__":
    sys.exit(main())
