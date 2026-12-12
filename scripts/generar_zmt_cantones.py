#!/usr/bin/env python3
"""Zona Marítimo Terrestre (Ley 6043) por cantón, para la base compartida (DAE-012.4:
declaratorias que afectan el cantón). La ZMT no tiene geoservicio propio con filtro por
cantón —es un archivo estático del atlas (data/zmt.geojson, 2 polígonos: la franja pública
de los primeros 50 m y la franja restringida de los siguientes 150 m)—, así que se
intersecta contra los límites cantonales una sola vez acá, como con el bbox y los sitios
arqueológicos.

A diferencia del conteo arqueológico (que es solo puntos), acá sí tiene sentido reportar el
área real: se recorta cada franja de ZMT al cantón (intersección real, no solo el recuadro)
y se mide esa área recortada. El área se calcula proyectando a un acimutal de área igual
centrado en Costa Rica (vía pyproj), no por cuenta de grados: en latitudes de Costa Rica,
un grado de longitud y uno de latitud no miden lo mismo en km.
"""
import json, pathlib
from shapely.geometry import shape
from shapely.ops import transform
from pyproj import Transformer

RAIZ = pathlib.Path(__file__).resolve().parent.parent
ZMT_ORIGEN = pathlib.Path(
    '/mnt/user-data/uploads/PlanoExactoCR/_insumos-Planoexacto/data/zmt.geojson')

cantones = json.loads((RAIZ / 'data/cantones.geojson').read_text(encoding='utf-8'))
zmt = json.loads(ZMT_ORIGEN.read_text(encoding='utf-8'))

# Acimutal de área igual centrado aprox. en el país: da área correcta sin encargarse de husos.
proy = Transformer.from_crs('EPSG:4326', '+proj=laea +lat_0=9.9 +lon_0=-84.1 +units=m', always_xy=True).transform

ZONAS = {'publica': 'Zona pública (0-50 m)', 'restringida': 'Zona restringida (50-200 m)'}
franjas = {}
for f in zmt['features']:
    t = f['properties'].get('t')
    if t in ZONAS:
        franjas[t] = shape(f['geometry']).buffer(0)  # buffer(0): limpia autointersecciones

por_canton = {}
tocan = {'publica': 0, 'restringida': 0}
for f in cantones['features']:
    cod = '%03d' % int(f['properties']['c'])
    g = shape(f['geometry']).buffer(0)
    filas, resumen = [], []
    alguna = False
    for clave, etiqueta in ZONAS.items():
        franja = franjas.get(clave)
        if franja is None or not g.intersects(franja):
            continue
        recorte = g.intersection(franja)
        if recorte.is_empty:
            continue
        area_km2 = abs(transform(proy, recorte).area) / 1e6
        if area_km2 < 0.001:  # toca por un borde, sin área real (redondeo de la geometría)
            continue
        alguna = True
        tocan[clave] += 1
        filas.append({'t': etiqueta, 'area_km2': f'{area_km2:.2f}'})
        resumen.append({'t': etiqueta + ' dentro del cantón (km²)', 'v': f'{area_km2:.2f}'})
    if alguna:
        por_canton[cod] = {'filas': filas, 'resumen': resumen}

salida = {
    'fuente': 'Zona Marítimo Terrestre (Ley 6043), capa del atlas PlanoExactoCR',
    'nota': ('Área de cada franja de la ZMT (pública 0-50 m, restringida 50-200 m) YA RECORTADA '
             'al límite del cantón, en km². Un cantón sin filas no tiene costa, o su costa no '
             'alcanza a generar un área medible con esta geometría. Generado por '
             'scripts/generar_zmt_cantones.py — no editar a mano.'),
    'fecha_fuente': '2026-12-12',
    'por_canton': por_canton,
}
(RAIZ / 'data/base/d-zmt.json').write_text(json.dumps(salida, ensure_ascii=False), encoding='utf-8')
print('cantones con ZMT pública: %d; con ZMT restringida: %d; total con alguna franja: %d'
      % (tocan['publica'], tocan['restringida'], len(por_canton)))
ejemplos = {c: por_canton[c] for c in ('503', '501', '212') if c in por_canton}
print('ejemplos:', json.dumps(ejemplos, ensure_ascii=False, indent=1))
