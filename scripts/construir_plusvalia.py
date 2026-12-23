#!/usr/bin/env python3
"""Arma la capa de cambio de valor del terreno (plusvalía) a partir del ONT.

QUÉ PROBLEMA RESUELVE
---------------------
Las zonas homogéneas del ONT (8 942 polígonos) son la foto VIGENTE, no una
serie: Hacienda las redibuja cuando actualiza la plataforma de cada cantón y
no guarda las versiones anteriores. El histórico está en otro lado: en los
~69 300 puntos de muestra georreferenciados que el ONT levantó para construir
esas zonas, cada uno con año, distrito y valor en US$/m2.

Este script usa esos puntos para responder "¿dónde está subiendo el valor del
suelo?", que es distinto de "¿dónde vale más?" (eso ya lo contesta
valor_terreno_mercado).

EL DETALLE QUE OBLIGA A ANUALIZAR
---------------------------------
El ONT no levanta el país entero cada año: lo hace cantón por cantón, en
fechas distintas. Por eso ningún año tiene cobertura nacional (2009 tiene 43
cantones, 2015 tiene 9, 2022 tiene 3). Pero cada cantón sí tiene su propio
par: un levantamiento viejo (2007-2009) y uno nuevo (2015-2022). La Unión es
2007→2020, Alvarado 2008→2016, Palmares 2009→2016.

Comparar un +228% de 13 años contra un +575% de 8 años no dice nada, así que
todo se convierte a VARIACIÓN ANUAL COMPUESTA: cuánto subió por año. Así los
cantones son comparables aunque sus lapsos sean distintos.

QUÉ ESCRIBE
-----------
  valor_terreno_distrital.csv  la misma serie por año que ya existe a nivel
                               cantón, pero por distrito (el ONT trae el
                               distrito en cada punto, solo no se estaba
                               usando)
  plusvalia_cantonal.csv       cambio anual por cantón
  plusvalia_distrital.csv      cambio anual por distrito

En los dos de plusvalía, cada fila trae el año y el valor de cada punta, para
que el mapa pueda mostrar el cambio Y el nivel: los distritos que más suben en
porcentaje son casi siempre los que arrancaron más baratos (hay uno que pasa
de $1,2 a $24,7/m2 = +35% anual, y sigue siendo terreno barato), así que el
porcentaje solo, sin el valor al lado, engaña.

CUIDADOS
--------
- Mediana, no promedio: el rango va de ~$0,24 a ~$14 000/m2 por zonas
  comerciales atípicas.
- Mínimo de muestras en CADA punta (MIN_MUESTRAS); lo que no llegue queda
  fuera del CSV, no se rellena ni se interpola.
- Es variación NOMINAL en dólares. Parte de ese cambio es inflación del propio
  dólar (entre 2008 y 2022 perdió cerca de un tercio de su poder de compra).
  Se declara en la ficha del indicador, no se descuenta aquí.
- Son valores de referencia del ONT para el impuesto de bienes inmuebles,
  levantados con muestras de mercado pero no son precios de venta.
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
DISTRITOS_GEOJSON = RAIZ / "data" / "distritos.geojson"
FUENTES = RAIZ / "observa" / "datos" / "fuentes"

SERVIDOR = "https://sig.hacienda.go.cr/server/rest/services"
PAGINA = 2000

# Mínimo de muestras en cada punta para que el distrito/cantón entre al CSV.
MIN_MUESTRAS = 10

# El corte entre "levantamiento viejo" y "levantamiento nuevo". No hay datos
# entre 2010 y 2014, así que cualquier año de ahí adentro sirve de frontera.
CORTE = 2012

# (url de la capa, campo de año, provincia, cantón, distrito, valor)
CAPAS = [
    (f"{SERVIDOR}/Referencias_Valor_2007_2009/MapServer/0",
     "ANNO", "CODIGO_PRO", "CODIGO_CAN", "CODIGO_DIS", "Valor_dola"),
    (f"{SERVIDOR}/Referencias_Valor_terreno/MapServer/2",
     "A\u00d1O", "PROVINCIA", "CANTON", "DISTRITO", "Valor_Dolare"),
]


def nombres(ruta, clave_codigo, *claves_nombre):
    datos = json.loads(ruta.read_text(encoding="utf-8"))
    out = {}
    for f in datos["features"]:
        p = f["properties"]
        out[str(p[clave_codigo])] = ", ".join(str(p[k]) for k in claves_nombre)
    return out


def paginar(url_capa, campos):
    """El servidor de Hacienda rechaza los filtros con comillas (parecen SQL
    inyectado), así que se trae todo con where=1=1 y se filtra aquí."""
    offset = 0
    out_fields = urllib.parse.quote(",".join(campos))
    while True:
        url = (f"{url_capa}/query?where=1=1&outFields={out_fields}"
               f"&resultOffset={offset}&resultRecordCount={PAGINA}"
               f"&returnGeometry=false&f=json")
        with urllib.request.urlopen(url, timeout=90) as r:
            datos = json.load(r)
        rasgos = datos.get("features", [])
        if not rasgos:
            return
        for rasgo in rasgos:
            yield rasgo["attributes"]
        if len(rasgos) < PAGINA:
            return
        offset += PAGINA


def descargar():
    """Devuelve [(codigo_distrito, año, valor), ...] de las dos capas."""
    out = []
    for url, c_anio, c_prov, c_cant, c_dist, c_valor in CAPAS:
        print(f"Bajando {url.rsplit('/', 3)[1]} ...")
        n = 0
        for a in paginar(url, [c_anio, c_prov, c_cant, c_dist, c_valor]):
            try:
                codigo = (f"{int(a[c_prov])}{int(a[c_cant]):02d}"
                          f"{int(a[c_dist]):02d}")
                anio = int(a[c_anio])
                valor = float(a[c_valor])
            except (TypeError, ValueError, KeyError):
                continue
            if valor <= 0 or not 1990 <= anio <= 2100:
                continue
            out.append((codigo, anio, valor))
            n += 1
        print(f"  {n} puntos utilizables")
    return out


def serie_por_zona(puntos, corta_codigo, nombres_zona):
    """Serie año a año: {(codigo, año): [valores]} -> filas de CSV."""
    agrupado = defaultdict(list)
    for codigo, anio, valor in puntos:
        agrupado[(corta_codigo(codigo), anio)].append(valor)
    filas = []
    for (codigo, anio), valores in sorted(agrupado.items()):
        if codigo not in nombres_zona:
            continue
        filas.append({
            "codigo": codigo,
            "zona": nombres_zona[codigo],
            "periodo": str(anio),
            "valor_usd_m2": round(statistics.median(valores), 2),
            "muestras": len(valores),
        })
    return filas


def plusvalia(puntos, corta_codigo, nombres_zona):
    """Para cada zona: mediana vieja vs mediana nueva, anualizada."""
    viejo, nuevo = defaultdict(list), defaultdict(list)
    anios_viejo, anios_nuevo = defaultdict(list), defaultdict(list)
    for codigo, anio, valor in puntos:
        z = corta_codigo(codigo)
        if anio < CORTE:
            viejo[z].append(valor)
            anios_viejo[z].append(anio)
        else:
            nuevo[z].append(valor)
            anios_nuevo[z].append(anio)

    filas = []
    for z in sorted(set(viejo) & set(nuevo)):
        if z not in nombres_zona:
            continue
        if len(viejo[z]) < MIN_MUESTRAS or len(nuevo[z]) < MIN_MUESTRAS:
            continue
        # Año representativo de cada punta: la mediana de los años de sus
        # muestras (un cantón se levanta en un año, pero puede quedar partido
        # entre dos si el trabajo de campo cruzó el cambio de año).
        a_base = int(statistics.median(anios_viejo[z]))
        a_final = int(statistics.median(anios_nuevo[z]))
        lapso = a_final - a_base
        if lapso <= 0:
            continue
        v_base = statistics.median(viejo[z])
        v_final = statistics.median(nuevo[z])
        cambio_anual = (v_final / v_base) ** (1 / lapso) - 1
        filas.append({
            "codigo": z,
            "zona": nombres_zona[z],
            "anio_base": a_base,
            "anio_final": a_final,
            "lapso_anios": lapso,
            "valor_base_usd_m2": round(v_base, 2),
            "valor_final_usd_m2": round(v_final, 2),
            "muestras_base": len(viejo[z]),
            "muestras_final": len(nuevo[z]),
            "cambio_anual_pct": round(cambio_anual * 100, 2),
        })

    # Plusvalía relativa: cuántos puntos porcentuales por año se movió esa zona
    # por encima (o por debajo) de la mediana del país en el mismo ejercicio.
    # Esto separa "subió porque todo subió" de "esta zona se valorizó".
    if filas:
        pais = statistics.median(f["cambio_anual_pct"] for f in filas)
        for f in filas:
            f["cambio_relativo_pp"] = round(f["cambio_anual_pct"] - pais, 2)
        print(f"  mediana nacional: {pais:+.2f}% por año")
    return filas


def escribir(ruta, filas, columnas, renombrar):
    if not filas:
        print(f"  (sin filas para {ruta.name}, no se escribe)")
        return
    ruta.parent.mkdir(parents=True, exist_ok=True)
    with ruta.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=columnas)
        w.writeheader()
        for f in filas:
            w.writerow({columnas[i]: f[k] for i, k in enumerate(renombrar)})
    print(f"  {ruta.relative_to(RAIZ)}: {len(filas)} filas")


def main():
    puntos = descargar()
    print(f"\nTotal: {len(puntos)} puntos\n")

    n_canton = nombres(CANTONES_GEOJSON, "c", "k")
    n_distrito = nombres(DISTRITOS_GEOJSON, "c", "d", "k")
    a_canton = lambda cod: cod[:-2]  # noqa: E731
    a_distrito = lambda cod: cod     # noqa: E731

    print("Serie de valor por distrito y año:")
    escribir(FUENTES / "valor_terreno_distrital.csv",
             serie_por_zona(puntos, a_distrito, n_distrito),
             ["codigo_distrito", "distrito", "periodo", "valor_usd_m2", "muestras"],
             ["codigo", "zona", "periodo", "valor_usd_m2", "muestras"])

    columnas_pv = ["anio_base", "anio_final", "lapso_anios", "valor_base_usd_m2",
                   "valor_final_usd_m2", "muestras_base", "muestras_final",
                   "cambio_anual_pct", "cambio_relativo_pp"]
    campos_pv = ["codigo", "zona"] + columnas_pv

    print("\nPlusvalía por cantón:")
    escribir(FUENTES / "plusvalia_cantonal.csv",
             plusvalia(puntos, a_canton, n_canton),
             ["codigo_canton", "canton"] + columnas_pv, campos_pv)

    print("\nPlusvalía por distrito:")
    escribir(FUENTES / "plusvalia_distrital.csv",
             plusvalia(puntos, a_distrito, n_distrito),
             ["codigo_distrito", "distrito"] + columnas_pv, campos_pv)


if __name__ == "__main__":
    main()
