#!/usr/bin/env python3
"""Cruce COSEVI para PULSO VIAL -> agrega "contexto_cosevi" a cada
pulso/datos/puntos/<id>.json.

Un TPD medido no dice nada por si solo si no se compara con la siniestralidad
del mismo tramo. Esto agrega, por punto de medicion de PULSO:

  accidentes_cercanos          conteo de accidentes COSEVI (fuente A) dentro de
                                 300 m del punto, con cuantos traian coordenada
                                 exacta vs. cuantos no.
  infracciones_distrito_anual  serie anual de infracciones del distrito donde
                                 cae el punto (fuente B).
  siniestros_por_mil_vehiculos accidentes_cercanos / (TPD medido x dias del
                                 periodo) x 1000 -- solo si el punto tiene al
                                 menos una medicion de TPD; si no, no se calcula
                                 ni se guarda la llave.

FUENTE A -- accidentes georreferenciados (WFS, sin llave)
-----------------------------------------------------------------------------
No hace falta un cliente nuevo: el mismo geoservicio que ya cataloga
data/base/fuentes.json como "cosevi-siniestralidad" (GeoServer de COSEVI,
https://mapas.csv.go.cr/Geoservicios/wfs, capas cosevi_historico_2021..2025)
es, en el fondo, el dato puntual que pide el usuario -- cada fila es UN
accidente con su propia ubicacion. El lector generico data/base/pe-base.js
(leerWfs) descarta la geometria porque el atlas solo necesita la tabla
agregada por canton; este script pide la MISMA capa pero se queda con
feature.geometry (point) para poder contar cuantos caen a <= 300 m de cada
punto de PULSO. No se toca pe-base.js ni fuentes.json.

El rango real de la capa es 2021-2025 (no 2018-2024 como dice el dataset del
portal Junar que menciono el usuario, datosabiertos.csv.go.cr/datasets/174350)
-- es la misma clase de dato (accidentes con victima, georreferenciados por
COSEVI) pero publicada como geoservicio en vez de via el portal Junar; se usa
esta porque YA esta probada en produccion (el atlas la consume hace rato) y
porque el portal Junar no publica una capa de puntos para este dataset, solo
el SOAP/CSV agregado. El alcance real (2021-2025, no 2018-2024) queda anotado
en la nota metodologica de la pagina.

FUENTE B -- infracciones por distrito (API Junar, necesita llave)
-----------------------------------------------------------------------------
https://datosabiertos.csv.go.cr/datasets/198781/cantidad-de-infracciones-por-ano-segun-distrito/
Portal: https://cosevi.portal.vor-tex.io (Junar). Dataviews publicados del
dataset 198781: 263037 y 263135 (no hay un GUID de datastream documentado en
la pagina publica; Junar v2 tambien acepta el id numerico del dataview en
/api/v2/dataviews/<id>/data.json). Hace falta un auth_key gratuito:

  1. Registrarse en https://cosevi.portal.vor-tex.io
  2. Guardar la llave como secreto de Cloudflare Worker, NUNCA en el repo:
       cd pulso && wrangler secret put COSEVI_API_KEY
     (o la variable de entorno COSEVI_API_KEY al correr este script a mano)

Sin la llave, este script sigue corriendo: completa accidentes_cercanos para
todos los puntos y deja infracciones_distrito_anual en null con el motivo.

Distrito de cada punto
-----------------------------------------------------------------------------
Punto-en-poligono contra data/distritos.geojson (capa oficial IGN 1:5 mil,
494 distritos, propiedades {c: codigo distrito a 5 digitos, d: nombre,
k: canton}) -- la misma capa que ya usan muni/ATLAS y OBSERVA. El codigo de
canton (3 digitos, el que pide el filtro WFS "codigocanton") es simplemente
los primeros 3 digitos del codigo de distrito.

Uso:
  python3 scripts/descargar_cosevi.py                 # usa cache si existe
  python3 scripts/descargar_cosevi.py --url            # fuerza red (CI/prod)
  COSEVI_API_KEY=xxxx python3 scripts/descargar_cosevi.py --url
"""
import argparse, json, math, os, pathlib, sys, urllib.error, urllib.parse, urllib.request
from xml.sax.saxutils import escape

from shapely.geometry import Point, shape
from shapely.strtree import STRtree

RAIZ = pathlib.Path(__file__).resolve().parent.parent
PUNTOS_DIR = RAIZ / 'pulso' / 'datos' / 'puntos'
INDICE = RAIZ / 'pulso' / 'datos' / 'indice.json'
DISTRITOS = RAIZ / 'data' / 'distritos.geojson'
CACHE_DIR = RAIZ / 'scripts' / '_cache_cosevi'

WFS_URL = 'https://mapas.csv.go.cr/Geoservicios/wfs'
CAPAS_ACCIDENTES = [f'COSEVI_OBSERVATORIO:cosevi_historico_{a}' for a in range(2021, 2026)]
RANGO_ACCIDENTES = '2021-2025'  # alcance real de la capa (ver nota en el docstring)
RADIO_M = 300.0

PORTAL_JUNAR = 'https://cosevi.portal.vor-tex.io'
DATAVIEWS_INFRACCIONES = [263037, 263135]  # dataset 198781, los dos dataviews publicados


# ---------------------------------------------------------------- utilidades

def red(url, tiempo=30):
    req = urllib.request.Request(url, headers={'User-Agent': 'PlanoExactoCR-PULSO/1.0'})
    with urllib.request.urlopen(req, timeout=tiempo) as r:
        return r.read()


def haversine_m(lat1, lng1, lat2, lng2):
    R = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(min(1, math.sqrt(a)))


# --------------------------------------------------------- distrito de cada punto

def cargar_distritos():
    datos = json.loads(DISTRITOS.read_text(encoding='utf-8'))
    geoms, props = [], []
    for f in datos['features']:
        geoms.append(shape(f['geometry']))
        props.append(f['properties'])
    tree = STRtree(geoms)
    return geoms, props, tree


def ubicar_distrito(lat, lng, geoms, props, tree):
    p = Point(lng, lat)
    for i in tree.query(p, predicate='intersects'):
        pr = props[i]
        cod_distrito = str(pr['c'])
        return {
            'cod_distrito': cod_distrito,
            'nombre_distrito': pr['d'],
            'nombre_canton': pr['k'],
            'cod_canton': cod_distrito[:3],
        }
    return None


# --------------------------------------------------- fuente A: accidentes (WFS)

def pedir_capa_wfs(capa, cod_canton, usar_red, cache_dir):
    cache_dir.mkdir(parents=True, exist_ok=True)
    archivo_cache = cache_dir / f'{capa.split(":")[-1]}_{cod_canton}.json'
    if not usar_red and archivo_cache.exists():
        return json.loads(archivo_cache.read_text(encoding='utf-8'))
    filtro = ('<Filter><PropertyIsEqualTo><ValueReference>codigocanton</ValueReference>'
              f'<Literal>{escape(cod_canton)}</Literal></PropertyIsEqualTo></Filter>')
    url = (f'{WFS_URL}?service=WFS&version=2.0.0&request=GetFeature'
           f'&typeName={urllib.parse.quote(capa)}&outputFormat=application/json'
           f'&srsName=EPSG:4326&filter={urllib.parse.quote(filtro)}')
    try:
        datos = json.loads(red(url))
    except Exception as e:
        print(f'  [aviso] no se pudo consultar {capa} para canton {cod_canton}: {e}', file=sys.stderr)
        return {'features': []}
    archivo_cache.write_text(json.dumps(datos, ensure_ascii=False), encoding='utf-8')
    return datos


def accidentes_del_canton(cod_canton, usar_red, cache_dir):
    """Todas las features de las 5 capas anuales para un canton, con geometria."""
    out = []
    for capa in CAPAS_ACCIDENTES:
        datos = pedir_capa_wfs(capa, cod_canton, usar_red, cache_dir)
        out.extend(datos.get('features', []))
    return out


def contar_accidentes_cercanos(lat, lng, features, radio_m=RADIO_M):
    con_coord, sin_coord, cercanos = 0, 0, 0
    for f in features:
        geom = f.get('geometry')
        if not geom or not geom.get('coordinates'):
            sin_coord += 1
            continue
        con_coord += 1
        lon_a, lat_a = geom['coordinates'][0], geom['coordinates'][1]
        if haversine_m(lat, lng, lat_a, lon_a) <= radio_m:
            cercanos += 1
    return {
        'cercanos': cercanos,
        'con_coordenada_exacta': con_coord,
        'sin_coordenada_exacta': sin_coord,
        'radio_m': int(radio_m),
        'rango_anos': RANGO_ACCIDENTES,
        # El geoservicio no respondio o el canton no trajo ni una fila en las 5 capas:
        # no es que el canton tenga 0 accidentes en 5 anos, es que no se pudo consultar
        # (p. ej. este script corrio sin salida a mapas.csv.go.cr). El reporte debe
        # mostrar "sin datos" y no "0 accidentes" en ese caso.
        'datos_disponibles': (con_coord + sin_coord) > 0,
    }


# -------------------------------------------- fuente B: infracciones (Junar)

def infracciones_distrito(cod_distrito, nombre_distrito, api_key, usar_red, cache_dir):
    if not api_key:
        return None, 'falta COSEVI_API_KEY (registrarse en https://cosevi.portal.vor-tex.io)'
    cache_dir.mkdir(parents=True, exist_ok=True)
    por_ano = {}
    algo = False
    for dv in DATAVIEWS_INFRACCIONES:
        archivo_cache = cache_dir / f'infracciones_dv{dv}.json'
        if not usar_red and archivo_cache.exists():
            datos = json.loads(archivo_cache.read_text(encoding='utf-8'))
        else:
            url = f'{PORTAL_JUNAR}/api/v2/dataviews/{dv}/data.json?auth_key={urllib.parse.quote(api_key)}'
            try:
                datos = json.loads(red(url, tiempo=45))
            except Exception as e:
                print(f'  [aviso] no se pudo consultar el dataview {dv} de Junar: {e}', file=sys.stderr)
                continue
            archivo_cache.write_text(json.dumps(datos, ensure_ascii=False), encoding='utf-8')
        filas = datos.get('data') or datos.get('filas') or []
        for fila in filas:
            # Nombres de campo no verificados en vivo (no hay llave disponible en este
            # entorno); se intentan variantes razonables y se ignora lo que no calce.
            nombre = str(fila.get('distrito') or fila.get('nombredistrito') or fila.get('Distrito') or '').strip()
            if nombre.upper() != nombre_distrito.upper():
                continue
            ano = fila.get('ano') or fila.get('anio') or fila.get('Ano') or fila.get('Año')
            cantidad = fila.get('cantidad') or fila.get('infracciones') or fila.get('Cantidad')
            if ano is None or cantidad is None:
                continue
            try:
                por_ano[int(ano)] = por_ano.get(int(ano), 0) + float(cantidad)
            except (TypeError, ValueError):
                continue
            algo = True
    if not algo:
        return None, 'sin filas para este distrito en los dataviews publicados (revisar nombres de campo con la llave real)'
    serie = [{'ano': a, 'infracciones': int(v)} for a, v in sorted(por_ano.items())]
    return serie, None


# --------------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', action='store_true', help='forzar red en vez de usar la cache')
    ap.add_argument('--api-key', default=os.environ.get('COSEVI_API_KEY'),
                     help='llave Junar (si no, se lee COSEVI_API_KEY del entorno)')
    args = ap.parse_args()

    geoms, props, tree = cargar_distritos()
    indice = json.loads(INDICE.read_text(encoding='utf-8'))

    con_accidentes, sin_distrito, sin_accidentes_en_radio = [], [], []
    con_infracciones, sin_infracciones = [], []

    for resumen in indice:
        pid = resumen['id']
        archivo_punto = PUNTOS_DIR / f'{pid}.json'
        punto = json.loads(archivo_punto.read_text(encoding='utf-8'))
        ubic = punto.get('ubicacion', {})
        lat, lng = ubic.get('lat'), ubic.get('lng')

        loc = ubicar_distrito(lat, lng, geoms, props, tree)
        if not loc:
            sin_distrito.append(pid)
            print(f'{pid}: sin distrito identificado (punto fuera de la capa IGN) -- se omite COSEVI')
            continue

        # Distrito exacto segun la capa oficial IGN (punto-en-poligono), en vez del
        # estimado anterior; corrige ubicacion.distrito/distrito_estimado si hacia falta.
        if ubic.get('distrito') != loc['nombre_distrito'] or ubic.get('distrito_estimado'):
            ubic['distrito'] = loc['nombre_distrito']
            ubic['canton'] = loc['nombre_canton']
            ubic['distrito_estimado'] = False
            punto['ubicacion'] = ubic
            resumen['distrito'] = loc['nombre_distrito']
            resumen['canton'] = loc['nombre_canton']

        features = accidentes_del_canton(loc['cod_canton'], args.url, CACHE_DIR)
        acc = contar_accidentes_cercanos(lat, lng, features)
        if acc['cercanos'] > 0:
            con_accidentes.append(pid)
        else:
            sin_accidentes_en_radio.append(pid)

        serie_inf, motivo_inf = infracciones_distrito(
            loc['cod_distrito'], loc['nombre_distrito'], args.api_key, args.url, CACHE_DIR)
        if serie_inf:
            con_infracciones.append(pid)
        else:
            sin_infracciones.append(pid)

        contexto = {
            'distrito': {
                'nombre': loc['nombre_distrito'],
                'canton': loc['nombre_canton'],
                'cod_distrito': loc['cod_distrito'],
                'cod_canton': loc['cod_canton'],
            },
            'accidentes_cercanos': acc,
            'infracciones_distrito_anual': serie_inf,
            'infracciones_distrito_motivo': motivo_inf,
        }

        # Indicador derivado: solo si hay al menos una medicion de TPD en el punto
        # Y se pudo consultar de verdad el geoservicio de accidentes (ver datos_disponibles).
        mediciones = punto.get('mediciones') or []
        tpd = resumen.get('tpda_estimado')
        if mediciones and tpd and acc['datos_disponibles']:
            dias_periodo = {
                '2021-2025': (5 * 365),
            }.get(RANGO_ACCIDENTES, 365)
            vehiculos_periodo = tpd * dias_periodo
            if vehiculos_periodo > 0:
                contexto['siniestros_por_mil_vehiculos'] = round(
                    acc['cercanos'] / vehiculos_periodo * 1000, 4)

        punto['contexto_cosevi'] = contexto
        archivo_punto.write_text(json.dumps(punto, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        print(f'{pid}: distrito {loc["nombre_distrito"]} ({loc["cod_distrito"]}) -- '
              f'{acc["cercanos"]} accidente(s) en {int(RADIO_M)} m, '
              f'infracciones: {"ok" if serie_inf else "pendiente (" + str(motivo_inf) + ")"}')

    INDICE.write_text(json.dumps(indice, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

    total = len(indice)
    print()
    print('--- resumen COSEVI -> PULSO ---')
    print(f'Puntos totales: {total}')
    print(f'Con distrito identificado: {total - len(sin_distrito)} / sin distrito: {len(sin_distrito)} {sin_distrito or ""}')
    print(f'Con accidentes dentro de {int(RADIO_M)} m: {len(con_accidentes)} / sin accidentes en el radio: {len(sin_accidentes_en_radio)} {sin_accidentes_en_radio or ""}')
    print(f'Con infracciones por distrito enlazadas: {len(con_infracciones)} / pendientes: {len(sin_infracciones)} {sin_infracciones or ""}')
    if not args.api_key:
        print('Nota: COSEVI_API_KEY no esta configurada -- infracciones_distrito_anual queda en null para todos los puntos hasta que se registre la llave.')


if __name__ == '__main__':
    main()
