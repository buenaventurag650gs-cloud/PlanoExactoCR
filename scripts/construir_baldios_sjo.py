#!/usr/bin/env python3
"""Lotes baldíos del cantón San José (Municipalidad de San José, corte 2024) y
su cruce contra los barrios de la Rectoría Distrital Urbana (RDU) 2023.

QUÉ PROBLEMA RESUELVE
----------------------
El valor real de esta capa no es la foto de 2024 en sí (cuántos baldíos hay
hoy) sino la comparación entre cortes: la DESAPARICIÓN de un baldío entre una
foto y la siguiente es la señal más limpia de que esa zona se activó (alguien
construyó). Hoy solo existe un corte (2024), así que este script deja lista
la misma mecánica de vigente/histórico que ya usa
scripts/historizar_zonas_homogeneas.py, para que el día que la Municipalidad
publique un segundo corte, el cambio quede registrado automáticamente.

FUENTES
-------
A) Baldios_2024_SJO (Municipalidad de San José), FeatureServer, polígonos,
   932 lotes a la fecha en que se armó este script. Trae AREA (m²) y
   PERIMETRO ya calculados, ID_DISTRITO (código de distrito del cantón SJO,
   1-11), PROPIETARIO y TIPO_PROPIETARIO -- pero NINGÚN campo de barrio: la
   fuente llega solo a nivel de distrito.
B) SIG_SER_Barrios_Estimaciones_Población (MSJ20260619_Barrios_Est_Población_VF),
   FeatureServer, polígonos de barrio con NOMBRE, DISTRITO (nombre) y
   proyecciones de población 2020-2050 del cantón. El barrio de cada baldío
   se resuelve por cruce espacial (centroide del baldío dentro del polígono
   del barrio) contra esta capa -- no viene en la fuente A. De paso, esta
   misma descarga se guarda entera como capa de población por barrio (ver
   atlas/datos/poblacion_barrio_sjo.geojson abajo): cubre, SOLO para San
   José, el hueco de población actualizada que el resto de OBSERVA no tiene
   (su única fuente censal con desglose distrital es el Censo 2011 -- ver
   "Déficit habitacional" en metodologia.html). Son proyecciones propias de
   la Municipalidad, no un censo: no se mezclan con poblacion_adscrita (CCSS)
   ni entran a OBSERVA como indicador nacional, quedan como capa aparte del
   Atlas, de ámbito municipal.

QUÉ ESCRIBE
-----------
  observa/datos/fuentes/baldios_vigente.csv      Un lote por fila, con su
                                                    barrio y distrito ya
                                                    resueltos (se sobrescribe
                                                    entero cada corrida).
  observa/datos/fuentes/baldios_historico.csv     Bitácora que SOLO crece: una
                                                    fila cada vez que un
                                                    ID_BALDIO deja de aparecer
                                                    en el corte vigente
                                                    (probable activación) o
                                                    aparece uno nuevo. Vacío
                                                    hasta que exista un
                                                    segundo corte real.
  observa/datos/fuentes/baldios_distrital.csv     baldios_densidad_distrito:
                                                    cantidad y área de baldíos
                                                    por distrito del cantón SJO
                                                    (nivel que sí entra al mapa
                                                    de OBSERVA vía
                                                    build_indicador_zona.py).
  atlas/datos/baldios_barrio.geojson               Polígonos de barrio de San
                                                    José con cantidad, área y
                                                    % de superficie en baldío
                                                    -- el detalle real que pidió
                                                    el usuario, a nivel de
                                                    barrio, que OBSERVA no
                                                    puede mostrar (su nivel
                                                    mínimo es distrito).
  atlas/datos/poblacion_barrio_sjo.geojson         Los mismos polígonos de
                                                    barrio, con sus
                                                    proyecciones de población
                                                    2020/2025/2030/2050,
                                                    densidad 2025 y
                                                    clasificación 2025 tal
                                                    cual las publica la
                                                    Municipalidad -- capa
                                                    aparte, de solo San José.

CUIDADOS
--------
- "Baldío" es la clasificación de la Municipalidad de San José a la fecha del
  corte (2024): un lote sin construcción visible en su levantamiento, no un
  registro legal ni catastral de "terreno sin uso".
- El cruce baldío-barrio es espacial (centroide dentro de polígono), no por
  código: la fuente A no trae ID de barrio. Un baldío cuyo centroide caiga
  fuera de todos los polígonos de barrio (borde del cantón, geometría con
  holgura) queda "sin barrio resuelto" y se descarta del agregado por barrio,
  pero sigue contando en el agregado por distrito (que sí viene de la propia
  fuente A, vía ID_DISTRITO).
- Solo cubre el cantón de San José (Distritos_MSJ / RDU 2023): no es un dato
  nacional, a diferencia del resto de indicadores de OBSERVA.
"""
import csv
import json
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DISTRITOS_GEOJSON = RAIZ / "data" / "distritos.geojson"
FUENTES = RAIZ / "observa" / "datos" / "fuentes"
SALIDA_ATLAS = RAIZ / "atlas" / "datos" / "baldios_barrio.geojson"
SALIDA_POBLACION = RAIZ / "atlas" / "datos" / "poblacion_barrio_sjo.geojson"

BASE = "https://services5.arcgis.com/0ZvuJDanWVJc4vYr/arcgis/rest/services"
SERVICIO_BALDIOS = f"{BASE}/Baldios_2024_SJO/FeatureServer/53"
SERVICIO_BARRIOS = f"{BASE}/SIG_SER_Barrios_Estimaciones_Poblaci%C3%B3n/FeatureServer/0"
PAGINA = 1000

VIGENTE = FUENTES / "baldios_vigente.csv"
HISTORICO = FUENTES / "baldios_historico.csv"
SALIDA_DISTRITAL = FUENTES / "baldios_distrital.csv"

COLUMNAS_VIGENTE = ["id_baldio", "codigo_distrito_sjo", "barrio", "area_m2",
                     "tipo_propietario"]
COLUMNAS_HISTORICO = ["fecha_deteccion", "id_baldio", "evento", "barrio",
                       "area_m2"]


def descargar_geojson(url_capa, campos):
    """Pagina con f=geojson (no f=json + rings): así shapely recibe geometría
    ya orientada en convención GeoJSON, sin tener que resolver a mano el
    sentido de los anillos de ESRI."""
    offset = 0
    out_fields = urllib.parse.quote(",".join(campos)) if campos else "*"
    features = []
    while True:
        url = (f"{url_capa}/query?where=1=1&outFields={out_fields}"
               f"&resultOffset={offset}&resultRecordCount={PAGINA}"
               f"&returnGeometry=true&outSR=4326&f=geojson")
        with urllib.request.urlopen(url, timeout=90) as r:
            datos = json.load(r)
        rasgos = datos.get("features", [])
        if not rasgos:
            break
        features.extend(rasgos)
        if len(rasgos) < PAGINA:
            break
        offset += PAGINA
    return features


def indice_distritos_sjo():
    """{numero_sjo: codigo_distrito} -- el ID_DISTRITO de la Municipalidad de
    San José es el correlativo interno del cantón (1-11, en el orden del
    plano regulador), NO el código nacional de data/distritos.geojson. Como
    no hay tabla de equivalencia publicada, se resuelve por POSICIÓN dentro
    de los 11 distritos de San José (código 101xx), ordenados por su propio
    código nacional -- es el único criterio estable y verificable con lo que
    ya tenemos, y se imprime la tabla resuelta para que se revise a mano antes
    de confiar en ella."""
    datos = json.loads(DISTRITOS_GEOJSON.read_text(encoding="utf-8"))
    distritos_sjo = sorted(
        (int(f["properties"]["c"]), f["properties"]["d"])
        for f in datos["features"] if int(f["properties"]["c"]) // 100 == 101
    )
    return {i + 1: (codigo, nombre) for i, (codigo, nombre) in enumerate(distritos_sjo)}


def main():
    from pyproj import Transformer  # noqa: F401  (no se usa: todo en WGS84, solo point-in-polygon)
    from shapely.geometry import shape

    print("Resolviendo distritos del cantón San José...")
    mapa_distritos = indice_distritos_sjo()
    if len(mapa_distritos) != 11:
        print(f"  AVISO: se esperaban 11 distritos en San José (101xx), se encontraron {len(mapa_distritos)}")
    for num, (codigo, nombre) in sorted(mapa_distritos.items()):
        print(f"  distrito municipal {num} -> {codigo} {nombre}")

    print("Bajando barrios (SIG_SER_Barrios_Estimaciones_Población)...")
    rasgos_barrios = descargar_geojson(SERVICIO_BARRIOS, [])
    barrios = []
    for f in rasgos_barrios:
        p = f["properties"]
        nombre = p.get("NOMBRE")
        if not nombre or f.get("geometry") is None:
            continue
        try:
            geom = shape(f["geometry"])
        except (ValueError, TypeError):
            continue
        barrios.append({
            "nombre": nombre,
            "distrito_nombre": p.get("DISTRITO") or "",
            "km2": p.get("Km2"),
            "poblacion_2020": p.get("Población_por_año_2020"),
            "poblacion_2025": p.get("Población_por_año_2025"),
            "poblacion_2030": p.get("Población_por_año2030"),
            "poblacion_2050": p.get("Población_por_año_2050"),
            "densidad_2025": p.get("Densidad_de_población_por_Km2_2025"),
            "clasificacion_2025": p.get("CLASIFICACIÓN_2025") or "",
            "geom": geom,
        })
    print(f"  {len(barrios)} barrios con geometría usable")

    features_poblacion = [{
        "type": "Feature",
        "geometry": json.loads(json.dumps(b["geom"].__geo_interface__)),
        "properties": {k: v for k, v in b.items() if k != "geom"},
    } for b in barrios]
    SALIDA_POBLACION.parent.mkdir(parents=True, exist_ok=True)
    SALIDA_POBLACION.write_text(
        json.dumps({"type": "FeatureCollection", "features": features_poblacion}, ensure_ascii=False),
        encoding="utf-8")
    print(f"  {SALIDA_POBLACION.relative_to(RAIZ)}: {len(features_poblacion)} barrios, "
          f"{SALIDA_POBLACION.stat().st_size / 1024:.0f} kB")

    print("Bajando lotes baldíos (Baldios_2024_SJO)...")
    rasgos_baldios = descargar_geojson(SERVICIO_BALDIOS, [])
    print(f"  {len(rasgos_baldios)} lotes bajados")

    vigente = {}
    sin_barrio = 0
    sin_distrito = 0
    for f in rasgos_baldios:
        p = f["properties"]
        id_baldio = p.get("ID_BALDIO")
        area = p.get("AREA")
        if id_baldio is None or f.get("geometry") is None:
            continue
        try:
            geom = shape(f["geometry"])
            centro = geom.centroid
        except (ValueError, TypeError):
            continue
        barrio = None
        for b in barrios:
            if b["geom"].contains(centro):
                barrio = b["nombre"]
                break
        if barrio is None:
            sin_barrio += 1
        num_distrito_sjo = p.get("ID_DISTRITO")
        codigo_distrito = None
        if num_distrito_sjo in mapa_distritos:
            codigo_distrito = mapa_distritos[num_distrito_sjo][0]
        else:
            sin_distrito += 1
        vigente[str(id_baldio)] = {
            "id_baldio": id_baldio,
            "codigo_distrito_sjo": codigo_distrito or "",
            "barrio": barrio or "",
            "area_m2": round(float(area), 1) if area else "",
            "tipo_propietario": p.get("TIPO_PROPIETARIO") or "",
        }
    print(f"  {sin_barrio} lotes sin barrio resuelto (centroide fuera de todo polígono de barrio), "
          f"{sin_distrito} sin distrito resuelto (ID_DISTRITO fuera de 1-11)")

    # ---- historización: comparar contra la corrida anterior ----
    anteriores = {}
    if VIGENTE.exists():
        with VIGENTE.open(encoding="utf-8") as fh:
            anteriores = {r["id_baldio"]: r for r in csv.DictReader(fh)}
    es_primera_corrida = not anteriores

    hoy = date.today().isoformat()
    cambios = []
    for id_baldio in set(anteriores) - set(vigente):
        previo = anteriores[id_baldio]
        cambios.append({"fecha_deteccion": hoy, "id_baldio": id_baldio,
                         "evento": "desaparecio (posible activacion)",
                         "barrio": previo.get("barrio", ""), "area_m2": previo.get("area_m2", "")})
    if not es_primera_corrida:
        for id_baldio in set(vigente) - set(anteriores):
            fila = vigente[id_baldio]
            cambios.append({"fecha_deteccion": hoy, "id_baldio": id_baldio, "evento": "nuevo",
                             "barrio": fila["barrio"], "area_m2": fila["area_m2"]})

    if es_primera_corrida:
        print(f"  Primera corrida: {len(vigente)} lotes quedan como punto de partida")
    else:
        print(f"  {len(cambios)} cambios detectados desde la corrida anterior")
    if cambios:
        existe = HISTORICO.exists()
        HISTORICO.parent.mkdir(parents=True, exist_ok=True)
        with HISTORICO.open("a", encoding="utf-8", newline="") as fh:
            w = csv.DictWriter(fh, fieldnames=COLUMNAS_HISTORICO)
            if not existe:
                w.writeheader()
            for c in cambios:
                w.writerow(c)
        print(f"  {HISTORICO.relative_to(RAIZ)}: +{len(cambios)} filas")

    FUENTES.mkdir(parents=True, exist_ok=True)
    with VIGENTE.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=COLUMNAS_VIGENTE)
        w.writeheader()
        for fila in vigente.values():
            w.writerow(fila)
    print(f"  {VIGENTE.relative_to(RAIZ)}: {len(vigente)} filas (sobrescrito)")

    # ---- agregado por distrito (para OBSERVA) ----
    por_distrito = defaultdict(lambda: {"cantidad": 0, "area_m2": 0.0})
    for fila in vigente.values():
        if not fila["codigo_distrito_sjo"]:
            continue
        d = por_distrito[fila["codigo_distrito_sjo"]]
        d["cantidad"] += 1
        d["area_m2"] += float(fila["area_m2"]) if fila["area_m2"] else 0.0

    nombres_distrito = {codigo: nombre for codigo, nombre in mapa_distritos.values()}
    filas_distrito = []
    for codigo, d in sorted(por_distrito.items()):
        filas_distrito.append({
            "codigo_distrito": codigo, "distrito": nombres_distrito.get(int(codigo), ""),
            "periodo": "2024", "cantidad_baldios": d["cantidad"],
            "area_baldios_m2": round(d["area_m2"], 1),
        })
    with SALIDA_DISTRITAL.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["codigo_distrito", "distrito", "periodo",
                                           "cantidad_baldios", "area_baldios_m2"])
        w.writeheader()
        for f in filas_distrito:
            w.writerow(f)
    print(f"  {SALIDA_DISTRITAL.relative_to(RAIZ)}: {len(filas_distrito)} filas")

    # ---- GeoJSON por barrio (para el Atlas) ----
    conteo_barrio = defaultdict(lambda: {"cantidad": 0, "area_m2": 0.0})
    for fila in vigente.values():
        if not fila["barrio"]:
            continue
        b = conteo_barrio[fila["barrio"]]
        b["cantidad"] += 1
        b["area_m2"] += float(fila["area_m2"]) if fila["area_m2"] else 0.0

    features_salida = []
    con_baldios = 0
    for b in barrios:
        nombre = b["nombre"]
        c = conteo_barrio.get(nombre, {"cantidad": 0, "area_m2": 0.0})
        km2 = b["km2"]
        pct = None
        if km2 and km2 > 0:
            pct = round((c["area_m2"] / 1_000_000) / km2 * 100, 2)
        if c["cantidad"]:
            con_baldios += 1
        features_salida.append({
            "type": "Feature",
            "geometry": json.loads(json.dumps(b["geom"].__geo_interface__)),
            "properties": {
                "barrio": nombre,
                "distrito": b["distrito_nombre"],
                "cantidad_baldios": c["cantidad"],
                "area_baldios_m2": round(c["area_m2"], 1),
                "area_barrio_km2": km2,
                "pct_area_baldia": pct,
                "poblacion_2025": b["poblacion_2025"],
            },
        })
    SALIDA_ATLAS.parent.mkdir(parents=True, exist_ok=True)
    SALIDA_ATLAS.write_text(
        json.dumps({"type": "FeatureCollection", "features": features_salida}, ensure_ascii=False),
        encoding="utf-8")
    print(f"  {SALIDA_ATLAS.relative_to(RAIZ)}: {len(features_salida)} barrios, "
          f"{con_baldios} con al menos un baldío, "
          f"{SALIDA_ATLAS.stat().st_size / 1024:.0f} kB")

    return 0


if __name__ == "__main__":
    sys.exit(main())
