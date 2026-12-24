#!/usr/bin/env python3
"""Ingesta de un plan regulador a ORDENA: shapefile + tabla de equivalencias -> capa normalizada.

PARA QUÉ SIRVE

El objetivo de ORDENA no es rastrear municipalidad por municipalidad: es recibir en lote los
shapefiles de los planes reguladores (el INVU los exige para revisar cualquier plan, así que
existen aunque no estén publicados). Este script es la puerta de entrada de esos archivos.

Agregar un cantón tiene que ser LLENAR UNA TABLA, no programar. Por eso son dos pasos:

  Paso 1 — sacar la plantilla del shapefile (lo hace la computadora):

      python3 scripts/ingesta_ordena.py plantilla \\
          --entrada entradas/liberia_2023.shp \\
          --campo-codigo ZONA --campo-nombre NOMBRE \\
          --salida entradas/liberia_2023_equivalencias.csv

      Sale un CSV con una fila por zona, con el código y el nombre YA puestos y la columna
      de equivalencia vacía. Eso es lo que se llena a mano (una persona que sepa urbanismo).

  Paso 2 — ingresar el shapefile con la tabla llena:

      python3 scripts/ingesta_ordena.py ingresar \\
          --entrada entradas/liberia_2023.shp \\
          --tabla entradas/liberia_2023_equivalencias.csv \\
          --plan liberia-2023

      Esto escribe las filas en ordena/datos/zonas.json y guarda la capa normalizada
      (GeoJSON en WGS84) en ordena/datos/capas/<plan>.geojson.

QUÉ RESPETA

  - El código y el nombre originales se copian tal cual y nunca se reemplazan.
  - Una zona puede quedar SIN equivalencia (columna vacía): es un resultado válido.
  - Un parámetro vacío, con guión o con texto ("PP", "según ficha") NO se convierte en cero:
    queda como "no determinado" o "remite", con el texto original guardado al lado.
  - No sobrescribe vigencias: si ya hay filas de ese plan, se niega a seguir salvo que se le
    pase --reemplazar-vigencia a propósito.

QUÉ NECESITA

    pip install pyshp pyproj      # solo para leer shapefiles; con GeoJSON no hace falta nada

Si el shapefile no trae .prj, hay que decirle la proyección con --epsg (los planes de Costa Rica
suelen venir en CRTM05, que es EPSG:5367).
"""

import argparse
import csv
import json
import os
import re
import sys
from collections import OrderedDict

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ZONAS_JSON = os.path.join(RAIZ, "ordena", "datos", "zonas.json")
PLANES_JSON = os.path.join(RAIZ, "ordena", "datos", "planes.json")
TRANSECTO_JSON = os.path.join(RAIZ, "ordena", "datos", "transecto.json")
DIR_CAPAS = os.path.join(RAIZ, "ordena", "datos", "capas")

# Columnas de la tabla que se llena a mano. Las dos primeras ya vienen llenas desde el shapefile.
COLUMNAS = [
    "codigo", "nombre",                 # originales: NO se tocan
    "transecto",                        # T0, T1, T2a, T2b, T3, NR, T4, T5, T6, ZE o vacío
    "clasificaciones",                  # separadas por ; (proteccion, zmt, patrimonio, riesgo, …)
    "altura_max", "cobertura_max", "area_min_lote", "densidad",
    "retiro_frontal", "retiro_lateral", "retiro_posterior",
    "uso_predominante", "nota",
]

# Cómo se guarda cada parámetro en zonas.json: nombre de columna -> (llave, unidad)
PARAMETROS = OrderedDict([
    ("altura_max", ("alturaMax", "m")),
    ("cobertura_max", ("coberturaMax", "%")),
    ("area_min_lote", ("areaMinLote", "m2")),
    ("densidad", ("densidad", None)),
    ("retiro_frontal", ("retiroFrontal", "m")),
    ("retiro_lateral", ("retiroLateral", "m")),
    ("retiro_posterior", ("retiroPosterior", "m")),
    ("uso_predominante", ("usoPredominante", None)),
])

# Textos que significan "acá no hay dato", no "cero".
VACIOS = {"", "-", "--", "---", "n/a", "na", "nd", "s/d", "sin dato", "no aplica", "null", "none", "0-0"}
# Textos que significan "el plan manda a leer otra cosa".
REMITE = re.compile(r"^(pp|plan parcial|ficha|seg[uú]n ficha|art\.?\s*\d+|ver\s|remite)", re.I)


def normalizar(valor, unidad=None):
    """Convierte lo que venga en el shapefile a {v, txt, u, estado}.

    Esta es la pieza que evita inventar certeza: un guión no es un cero, y '33 m' es 33 metros.
    """
    crudo = "" if valor is None else str(valor).strip()
    if crudo.lower() in VACIOS:
        return {"v": None, "u": unidad, "txt": crudo or None, "estado": "no_determinado"}
    if REMITE.match(crudo):
        return {"v": None, "u": unidad, "txt": crudo, "estado": "remite"}
    # Primer número que aparezca en el texto ("33 m" -> 33; "1.000 m2" -> 1000; "2,5" -> 2.5)
    limpio = crudo.replace(".", "") if re.search(r"\d\.\d{3}\b", crudo) else crudo
    m = re.search(r"-?\d+(?:[.,]\d+)?", limpio)
    if not m:
        # Es texto con contenido (por ejemplo un uso predominante): se guarda como texto.
        return {"v": None, "u": unidad, "txt": crudo, "estado": "ok" if unidad is None else "remite"}
    num = float(m.group(0).replace(",", "."))
    if num == int(num):
        num = int(num)
    return {"v": num, "u": unidad, "txt": crudo, "estado": "ok"}


# ---------------------------------------------------------------- lectura de la geometría

def leer_entidades(ruta, epsg=None):
    """Devuelve (lista de {props, geometry}, epsg_origen). Acepta .shp y .geojson/.json."""
    ext = os.path.splitext(ruta)[1].lower()
    if ext in (".geojson", ".json"):
        with open(ruta, encoding="utf-8") as f:
            d = json.load(f)
        ents = [{"props": x.get("properties") or {}, "geometry": x.get("geometry")}
                for x in d.get("features", [])]
        return ents, epsg or 4326
    if ext != ".shp":
        sys.exit("Solo sé leer .shp y .geojson. Recibí: " + ext)

    try:
        import shapefile  # pyshp
    except ImportError:
        sys.exit("Falta la librería para leer shapefiles. Instalala con:  pip install pyshp pyproj")

    sf = shapefile.Reader(ruta)
    campos = [c[0] for c in sf.fields[1:]]
    ents = []
    for sr in sf.shapeRecords():
        ents.append({
            "props": dict(zip(campos, list(sr.record))),
            "geometry": sr.shape.__geo_interface__,
        })

    origen = epsg
    if origen is None:
        prj = os.path.splitext(ruta)[0] + ".prj"
        if os.path.exists(prj):
            texto = open(prj, encoding="utf-8", errors="ignore").read()
            if "CRTM05" in texto or "5367" in texto:
                origen = 5367
            elif "WGS_1984" in texto and "UTM" not in texto:
                origen = 4326
        if origen is None:
            sys.exit("No pude deducir la proyección del shapefile. Pasala con --epsg "
                     "(los planes de Costa Rica suelen ser --epsg 5367).")
    return ents, origen


def a_wgs84(entidades, epsg_origen):
    """Reproyecta a WGS84 (lo que entienden los mapas del navegador)."""
    if int(epsg_origen) == 4326:
        return entidades
    try:
        from pyproj import Transformer
    except ImportError:
        sys.exit("Falta pyproj para reproyectar. Instalalo con:  pip install pyproj")
    tr = Transformer.from_crs("EPSG:%d" % int(epsg_origen), "EPSG:4326", always_xy=True)

    def punto(c):
        x, y = tr.transform(c[0], c[1])
        return [round(x, 6), round(y, 6)]

    def rec(coords, prof):
        if prof == 0:
            return punto(coords)
        return [rec(c, prof - 1) for c in coords]

    prof = {"Point": 0, "LineString": 1, "Polygon": 2, "MultiPolygon": 3, "MultiLineString": 2}
    for e in entidades:
        g = e.get("geometry")
        if not g or g.get("type") not in prof:
            continue
        g["coordinates"] = rec(g["coordinates"], prof[g["type"]])
    return entidades


# ---------------------------------------------------------------- paso 1: plantilla

def cmd_plantilla(a):
    ents, _ = leer_entidades(a.entrada, a.epsg)
    if not ents:
        sys.exit("El archivo no trae ninguna entidad.")

    disponibles = sorted(ents[0]["props"].keys())
    if a.campo_codigo not in disponibles:
        sys.exit("El campo de código '%s' no existe. Campos disponibles:\n  %s"
                 % (a.campo_codigo, "\n  ".join(disponibles)))
    if a.campo_nombre and a.campo_nombre not in disponibles:
        sys.exit("El campo de nombre '%s' no existe. Campos disponibles:\n  %s"
                 % (a.campo_nombre, "\n  ".join(disponibles)))

    # Una fila por combinación distinta de código + nombre: así no se pierde el caso de un
    # mismo código con dos clasificaciones (pasa de verdad, por ejemplo con ZIHA en Cartago).
    vistas = OrderedDict()
    for e in ents:
        cod = str(e["props"].get(a.campo_codigo, "")).strip()
        nom = str(e["props"].get(a.campo_nombre, "")).strip() if a.campo_nombre else ""
        llave = (cod, nom)
        if llave in vistas:
            vistas[llave]["n"] += 1
            continue
        fila = {c: "" for c in COLUMNAS}
        fila["codigo"] = cod
        fila["nombre"] = nom
        # Si el shapefile ya trae columnas de parámetros, se copian como pista para quien llena.
        for col, campo in (a.mapa or {}).items():
            if col in fila and campo in e["props"]:
                fila[col] = str(e["props"][campo]).strip()
        vistas[llave] = {"fila": fila, "n": 1}

    with open(a.salida, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNAS)
        w.writeheader()
        for v in vistas.values():
            w.writerow(v["fila"])

    print("Plantilla escrita en %s" % a.salida)
    print("%d zonas distintas, de %d polígonos." % (len(vistas), len(ents)))
    print()
    print("Ahora hay que llenar a mano la columna 'transecto' de cada fila, con uno de:")
    print("  " + ", ".join(ids_transecto()))
    print("Se puede dejar VACÍA: eso significa 'sin equivalencia', y es una respuesta válida.")


def ids_transecto():
    with open(TRANSECTO_JSON, encoding="utf-8") as f:
        t = json.load(f)
    return [z["id"] for z in t["zonas"]]


# ---------------------------------------------------------------- paso 2: ingresar

def cmd_ingresar(a):
    with open(TRANSECTO_JSON, encoding="utf-8") as f:
        transecto = json.load(f)
    validos = {z["id"] for z in transecto["zonas"]}
    clas_validas = {c["id"] for c in transecto["clasificaciones"]}

    with open(PLANES_JSON, encoding="utf-8") as f:
        planes = json.load(f)
    plan = next((p for p in planes["planes"] if p["id"] == a.plan), None)
    if not plan:
        sys.exit("El plan '%s' no está en ordena/datos/planes.json. Agregalo primero: ahí van "
                 "la vigencia, la publicación en La Gaceta, la licencia y la tolerancia." % a.plan)

    with open(ZONAS_JSON, encoding="utf-8") as f:
        zonas = json.load(f)
    ya = [z for z in zonas["zonas"] if z["plan"] == a.plan]
    if ya and not a.reemplazar_vigencia:
        sys.exit("Ya hay %d filas del plan '%s'. Las vigencias NO se sobrescriben: si el plan se "
                 "modificó, agregá una vigencia nueva en planes.json y usá ese id. Si de verdad "
                 "querés rehacer ESTA vigencia, pasá --reemplazar-vigencia." % (len(ya), a.plan))

    # --- tabla llena a mano
    with open(a.tabla, encoding="utf-8-sig", newline="") as f:
        filas = list(csv.DictReader(f))
    if not filas:
        sys.exit("La tabla de equivalencias está vacía.")

    nuevas, problemas, sin_equiv = [], [], 0
    for i, fila in enumerate(filas, start=2):  # 2 = primera fila de datos del CSV
        cod = (fila.get("codigo") or "").strip()
        nom = (fila.get("nombre") or "").strip()
        if not cod:
            problemas.append("fila %d: sin código" % i)
            continue

        t = (fila.get("transecto") or "").strip()
        if t and t not in validos:
            problemas.append("fila %d (%s): '%s' no es un escalón de la escala" % (i, cod, t))
            continue
        if not t:
            sin_equiv += 1

        cls = [c.strip() for c in (fila.get("clasificaciones") or "").split(";") if c.strip()]
        malas = [c for c in cls if c not in clas_validas]
        if malas:
            problemas.append("fila %d (%s): clasificación desconocida %s" % (i, cod, ", ".join(malas)))
            continue

        params = {}
        for col, (llave, unidad) in PARAMETROS.items():
            crudo = fila.get(col)
            if crudo is None or str(crudo).strip() == "":
                continue
            params[llave] = normalizar(crudo, unidad)

        nuevas.append(OrderedDict([
            ("plan", plan["id"]),
            ("canton", plan["canton"]),
            ("cantonCod", plan["cantonCod"]),
            ("codigo", cod),
            ("nombre", nom),
            ("transecto", t or None),
            ("clasificaciones", cls),
            ("revisado", False),
            ("nota", (fila.get("nota") or "").strip() or None),
            ("parametros", params),
        ]))

    if problemas:
        print("No se ingresó nada. Hay que arreglar esto en la tabla:", file=sys.stderr)
        for p in problemas:
            print("  - " + p, file=sys.stderr)
        sys.exit(1)

    # --- geometría normalizada
    ents, epsg = leer_entidades(a.entrada, a.epsg)
    ents = a_wgs84(ents, epsg)
    campo_cod = a.campo_codigo or (plan.get("campos") or {}).get("codigo")
    campo_nom = a.campo_nombre or (plan.get("campos") or {}).get("nombre")
    if not campo_cod:
        sys.exit("No sé en qué campo del shapefile está el código de zona: pasalo con --campo-codigo.")

    rasgos, huerfanos = [], set()
    indice = {(z["codigo"].upper(), (z["nombre"] or "").upper()) for z in nuevas}
    solo_cod = {z["codigo"].upper() for z in nuevas}
    for e in ents:
        cod = str(e["props"].get(campo_cod, "")).strip()
        nom = str(e["props"].get(campo_nom, "")).strip() if campo_nom else ""
        if (cod.upper(), nom.upper()) not in indice and cod.upper() not in solo_cod:
            huerfanos.add(cod)
        rasgos.append({
            "type": "Feature",
            "properties": {"codigo": cod, "nombre": nom},
            "geometry": e["geometry"],
        })

    os.makedirs(DIR_CAPAS, exist_ok=True)
    destino = os.path.join(DIR_CAPAS, plan["id"] + ".geojson")
    with open(destino, "w", encoding="utf-8") as f:
        json.dump({
            "type": "FeatureCollection",
            "plan": plan["id"],
            "canton": plan["canton"],
            "vigencia": plan["vigencia"],
            "gaceta": plan["gaceta"],
            "proyeccion": "EPSG:4326 (reproyectado desde EPSG:%s)" % epsg,
            "toleranciaM": plan.get("toleranciaM"),
            "licencia": {"publicable": (plan.get("licencia") or {}).get("publicable", False),
                         "verificado": (plan.get("licencia") or {}).get("verificado", False)},
            "features": rasgos,
        }, f, ensure_ascii=False, separators=(",", ":"))

    # --- guardar las filas
    zonas["zonas"] = [z for z in zonas["zonas"] if z["plan"] != a.plan] + nuevas
    with open(ZONAS_JSON, "w", encoding="utf-8") as f:
        json.dump(zonas, f, ensure_ascii=False, indent=1)
        f.write("\n")

    print("Listo.")
    print("  %d zonas ingresadas al plan '%s' (%s)." % (len(nuevas), plan["id"], plan["canton"]))
    print("  %d quedaron sin equivalencia a propósito." % sin_equiv)
    print("  Capa normalizada: %s (%d polígonos)." % (destino, len(rasgos)))
    if huerfanos:
        print("  OJO: %d códigos están en el shapefile pero no en la tabla: %s"
              % (len(huerfanos), ", ".join(sorted(huerfanos)[:12])))
    if not (plan.get("licencia") or {}).get("publicable"):
        print("  La licencia de este plan NO está marcada como publicable: la capa queda para uso")
        print("  interno y no se debe mostrar al público hasta aclararla.")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    p1 = sub.add_parser("plantilla", help="Sacar del shapefile la tabla de equivalencias vacía")
    p1.add_argument("--entrada", required=True, help="Archivo .shp o .geojson")
    p1.add_argument("--campo-codigo", required=True, help="Campo con el código de zona (por ejemplo ZONA o SIMBOLOGIA)")
    p1.add_argument("--campo-nombre", help="Campo con el nombre de la zona")
    p1.add_argument("--salida", required=True, help="CSV de salida, para llenar a mano")
    p1.add_argument("--epsg", type=int, help="Proyección de origen si el .prj no está o no se entiende")
    p1.set_defaults(func=cmd_plantilla, mapa=None)

    p2 = sub.add_parser("ingresar", help="Ingresar el shapefile con la tabla ya llena")
    p2.add_argument("--entrada", required=True, help="Archivo .shp o .geojson")
    p2.add_argument("--tabla", required=True, help="CSV de equivalencias ya llenado")
    p2.add_argument("--plan", required=True, help="id del plan, tal como está en planes.json")
    p2.add_argument("--campo-codigo", help="Campo con el código de zona (si no, se toma de planes.json)")
    p2.add_argument("--campo-nombre", help="Campo con el nombre de la zona")
    p2.add_argument("--epsg", type=int, help="Proyección de origen si el .prj no está o no se entiende")
    p2.add_argument("--reemplazar-vigencia", action="store_true",
                    help="Rehacer las filas de ESTA vigencia (no es lo normal: una modificación es una vigencia nueva)")
    p2.set_defaults(func=cmd_ingresar)

    a = ap.parse_args()
    a.func(a)


if __name__ == "__main__":
    main()
