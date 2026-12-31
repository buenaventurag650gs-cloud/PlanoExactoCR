#!/usr/bin/env python3
"""Inventario vial municipal para PULSO -> agrega "inventario_vial" a cada
pulso/datos/puntos/<id>.json.

PULSO mide CUÁNTO pasa por una vía (TPD). El inventario vial dice CÓMO es esa
vía: ancho, tipo y estado de la superficie, cantidad de carriles. Juntos son
un diagnóstico vial completo -- eso es lo que pidió el usuario.

FUENTE: NO ES OFICIAL
-----------------------------------------------------------------------------
Son relevamientos que cada municipalidad le contrató por separado a la empresa
Soluciones Geotecnologías (no es una capa del Estado ni del MOPT). Cada
cantón vive en su PROPIA organización de ArcGIS Online -- no hay una capa
nacional. Por eso este script usa un registro chico
(scripts/_fuentes_inventario_vial.json) con un cantón por fila, confirmado a
mano antes de agregarlo (ver ese archivo). Todo punto que use este cruce debe
mostrar la advertencia de que el dato no es oficial.

Qué trae cada cantón del registro (misma plantilla en los dos confirmados
hasta ahora, Abangares y Matina):
  - Una capa de VÍAS (polilínea, un tramo por segmento): ancho de superficie
    y de derecho de vía, carriles, tipo de superficie (asfalto/concreto/TSB/
    granular/tierra) y estado de la superficie en escala 1-5 (Muy malo a
    Excelente) -- esto reemplaza lo que el usuario pensaba pedir como capa de
    "baches" aparte.
  - Una capa de PUENTES (no se usa todavía).
  - Una tabla de "conteo" (aforo manual por categoría de vehículo, ligada a un
    tramo) -- se deja PENDIENTE: la relación tramo<->conteo no se verificó en
    vivo (requeriría /queryRelatedRecords con el relationship id correcto, y
    hoy no hay ningún punto de PULSO en Abangares o Matina contra el cual
    probarlo). Agregarla cuando haya un punto real que lo necesite.

Cómo ubica el tramo más cercano
-----------------------------------------------------------------------------
Para cada punto de PULSO cuyo cantón esté en el registro: pide a la capa de
vías de ESE cantón los tramos dentro de RADIO_BUSQUEDA_M (spatialRel
esriSpatialRelIntersects + distance), calcula la distancia real punto-a-línea
de cada candidato con shapely, y se queda con el más cercano si cae dentro de
RADIO_ACEPTABLE_M. Si el cantón no está en el registro, o no hay ningún tramo
cerca, el punto queda sin inventario_vial (no se inventa un valor).

Uso:
  python3 scripts/descargar_inventario_vial.py
"""
import json, math, pathlib, sys, urllib.parse, urllib.request

from shapely.geometry import Point, shape

RAIZ = pathlib.Path(__file__).resolve().parent.parent
PUNTOS_DIR = RAIZ / 'pulso' / 'datos' / 'puntos'
INDICE = RAIZ / 'pulso' / 'datos' / 'indice.json'
REGISTRO = RAIZ / 'scripts' / '_fuentes_inventario_vial.json'

RADIO_BUSQUEDA_M = 300   # qué tan lejos se le pide al servicio (de sobra)
RADIO_ACEPTABLE_M = 80   # qué tan lejos puede estar el tramo para darlo por bueno

PROVINCIAS = ['San José', 'Alajuela', 'Cartago', 'Heredia', 'Guanacaste', 'Puntarenas', 'Limón']

ESTADO_SUP = {'1': 'Muy malo', '2': 'Malo', '3': 'Regular', '4': 'Bueno', '5': 'Excelente'}
TIPO_SUP = {
    '1': 'Carpeta de concreto asfáltico',
    '2': 'Hormigón o concreto hidráulico',
    '3': 'Tratamiento superficial bituminoso (TSB)',
    '4': 'Material granular (lastre)',
    '5': 'Tierra',
}

CAMPOS_VIAS = ['nombre_cam', 'codigo_camino', 'tipo_sup', 'estado_sup',
               'ancho_sup', 'ancho_der_via', 'num_carriles', 'long', 'canton', 'distrito']


def red(url, tiempo=30):
    req = urllib.request.Request(url, headers={'User-Agent': 'PlanoExactoCR-PULSO/1.0'})
    with urllib.request.urlopen(req, timeout=tiempo) as r:
        return json.loads(r.read())


def tramos_cercanos(cfg, lat, lng):
    base = f"https://{cfg['host']}/{cfg['org']}/arcgis/rest/services/{cfg['servicio']}/FeatureServer/{cfg['capa_vias']}/query"
    params = {
        'geometry': f'{lng},{lat}',
        'geometryType': 'esriGeometryPoint',
        'inSR': '4326',
        'spatialRel': 'esriSpatialRelIntersects',
        'distance': str(RADIO_BUSQUEDA_M),
        'units': 'esriSRUnit_Meter',
        'outFields': ','.join(CAMPOS_VIAS),
        'returnGeometry': 'true',
        'outSR': '4326',
        'f': 'geojson',
    }
    url = base + '?' + urllib.parse.urlencode(params)
    try:
        datos = red(url)
    except Exception as e:
        print(f'  [aviso] no se pudo consultar {cfg["servicio"]}: {e}', file=sys.stderr)
        return []
    return datos.get('features', [])


def mas_cercano(lat, lng, features):
    p = Point(lng, lat)  # shapely: (x, y) = (lon, lat)
    # Aproximación metros/grado válida para distancias cortas (<300 m) a esta latitud.
    metros_por_grado_lat = 111320.0
    metros_por_grado_lng = 111320.0 * math.cos(math.radians(lat))

    mejor, mejor_dist = None, None
    for f in features:
        geom = shape(f['geometry'])
        d_grados = geom.distance(p)
        # Distancia aproximada en metros, escalando cada eje por separado.
        # (Suficiente para elegir "el más cercano" y filtrar por RADIO_ACEPTABLE_M;
        # no se usa para ningún cálculo que necesite precisión submétrica.)
        d_m = d_grados * (metros_por_grado_lat + metros_por_grado_lng) / 2
        if mejor_dist is None or d_m < mejor_dist:
            mejor, mejor_dist = f, d_m
    if mejor is None or mejor_dist > RADIO_ACEPTABLE_M:
        return None, mejor_dist
    return mejor, mejor_dist


def resumir_tramo(f, distancia_m):
    p = f['properties']
    return {
        'nombre_via': p.get('nombre_cam') or p.get('codigo_camino') or None,
        'tipo_superficie': TIPO_SUP.get(str(p.get('tipo_sup'))),
        'estado_superficie': ESTADO_SUP.get(str(p.get('estado_sup'))),
        'ancho_superficie_m': p.get('ancho_sup'),
        'ancho_derecho_via_m': p.get('ancho_der_via'),
        'carriles': p.get('num_carriles'),
        'largo_tramo_km': p.get('long'),
        'distancia_al_punto_m': round(distancia_m, 1) if distancia_m is not None else None,
        'fuente_oficial': False,
        'fuente': 'Inventario vial municipal (Soluciones Geotecnologías, no es una capa del Estado)',
    }


def main():
    registro = json.loads(REGISTRO.read_text(encoding='utf-8'))['cantones']
    indice = json.loads(INDICE.read_text(encoding='utf-8'))

    con_inventario, sin_cobertura, sin_tramo_cercano = [], [], []

    for resumen in indice:
        pid = resumen['id']
        archivo_punto = PUNTOS_DIR / f'{pid}.json'
        punto = json.loads(archivo_punto.read_text(encoding='utf-8'))
        ubic = punto.get('ubicacion', {})
        canton = ubic.get('canton')
        lat, lng = ubic.get('lat'), ubic.get('lng')

        cfg = registro.get(canton)
        if not cfg:
            sin_cobertura.append(pid)
            print(f'{pid}: cantón "{canton}" sin inventario vial registrado -- se omite')
            continue

        features = tramos_cercanos(cfg, lat, lng)
        tramo, distancia = mas_cercano(lat, lng, features)
        if not tramo:
            sin_tramo_cercano.append(pid)
            print(f'{pid}: cantón "{canton}" sí tiene inventario, pero no hay tramo a menos de {RADIO_ACEPTABLE_M} m '
                  f'({len(features)} candidato(s) revisado(s))')
            continue

        punto['inventario_vial'] = resumir_tramo(tramo, distancia)
        archivo_punto.write_text(json.dumps(punto, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        con_inventario.append(pid)
        iv = punto['inventario_vial']
        print(f'{pid}: tramo "{iv["nombre_via"]}" a {iv["distancia_al_punto_m"]} m -- '
              f'{iv["tipo_superficie"]}, estado {iv["estado_superficie"]}, {iv["carriles"]} carril(es)')

    total = len(indice)
    print()
    print('--- resumen inventario vial -> PULSO ---')
    print(f'Puntos totales: {total}')
    print(f'Con inventario vial enlazado: {len(con_inventario)}')
    print(f'Sin cobertura (cantón sin este servicio registrado): {len(sin_cobertura)} {sin_cobertura or ""}')
    print(f'Con cobertura en el cantón pero sin tramo cercano (> {RADIO_ACEPTABLE_M} m): {len(sin_tramo_cercano)} {sin_tramo_cercano or ""}')

    # Cantones registrados, agrupados por provincia en el orden habitual de CR.
    por_provincia = {}
    for nombre, cfg in registro.items():
        por_provincia.setdefault(cfg.get('provincia', 'Sin provincia'), []).append(nombre)
    orden = PROVINCIAS + sorted(p for p in por_provincia if p not in PROVINCIAS)
    lista = '; '.join(f'{p}: {", ".join(sorted(por_provincia[p]))}' for p in orden if p in por_provincia)
    print(f'Cantones registrados hoy -- {lista}')


if __name__ == '__main__':
    main()
