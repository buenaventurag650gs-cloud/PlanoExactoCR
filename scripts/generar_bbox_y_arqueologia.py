#!/usr/bin/env python3
"""Dos cosas que necesita la base compartida y que solo se pueden calcular con la
cartografía que ya está en el repositorio:

1. El recuadro (bbox) de cada cantón, que se agrega a data/base/cantones.json. Sirve para
   pedirle a un geoservicio solo lo que cae en el cantón cuando la capa no trae un campo
   de cantón (es el caso de los territorios indígenas del ICE).

2. El conteo de sitios arqueológicos por cantón, a partir del registro del Museo Nacional
   que vive en atlas/datos/. Se publica SOLO el conteo: las coordenadas de los sitios no
   salen del atlas, que está detrás de control de acceso, porque exponerlas facilita el
   huaqueo de sitios no resguardados."""
import json, collections, pathlib
from shapely.geometry import shape, Point
from shapely.prepared import prep
from shapely.strtree import STRtree

RAIZ = pathlib.Path(__file__).resolve().parent.parent

cantones = json.loads((RAIZ / 'data/cantones.geojson').read_text(encoding='utf-8'))
base = json.loads((RAIZ / 'data/base/cantones.json').read_text(encoding='utf-8'))
por_cod = {c['cod']: c for c in base['cantones']}

geoms, cods = [], []
for f in cantones['features']:
    cod = '%03d' % int(f['properties']['c'])
    g = shape(f['geometry'])
    geoms.append(g)
    cods.append(cod)
    if cod in por_cod:
        x0, y0, x1, y1 = g.bounds
        # 4 decimales: ~11 m, suficiente para un recuadro de consulta y no infla el archivo.
        por_cod[cod]['bbox'] = [round(x0, 4), round(y0, 4), round(x1, 4), round(y1, 4)]

faltan = [c['cod'] for c in base['cantones'] if 'bbox' not in c]
(RAIZ / 'data/base/cantones.json').write_text(
    json.dumps(base, ensure_ascii=False, indent=1), encoding='utf-8')
print('bbox agregado a %d cantones; sin bbox: %s' % (len(base['cantones']) - len(faltan), faltan or 'ninguno'))

# ── Sitios arqueológicos: solo el conteo ──────────────────────────────────────
arq = json.loads((RAIZ / 'atlas/datos/origenes_mncr.geojson').read_text(encoding='utf-8'))
arbol = STRtree(geoms)
preps = [prep(g) for g in geoms]
cuenta = collections.Counter()
fuera = 0
for f in arq['features']:
    gm = f.get('geometry')
    if not gm:
        fuera += 1
        continue
    p = shape(gm)
    if p.geom_type != 'Point':
        p = p.representative_point()
    hit = None
    for i in arbol.query(p):
        if preps[i].contains(p):
            hit = cods[i]
            break
    if hit:
        cuenta[hit] += 1
    else:
        fuera += 1

por_canton = {}
for cod, n in cuenta.items():
    por_canton[cod] = {'filas': [{'t': 'Sitios arqueológicos registrados', 'n': f'{n:,}'.replace(',', ' ')}],
                       'resumen': [{'t': 'sitios registrados', 'v': f'{n:,}'.replace(',', ' ')}]}
salida = {
    'fuente': 'Museo Nacional de Costa Rica — Registro Nacional de Sitios Arqueológicos',
    'nota': ('Solo el conteo por cantón. Las coordenadas de los sitios no se publican: el '
             'registro completo queda en el atlas, detrás de su control de acceso. Generado por '
             'scripts/generar_bbox_y_arqueologia.py — no editar a mano.'),
    'fecha_fuente': '2026-11-20',
    'por_canton': por_canton,
}
(RAIZ / 'data/base/d-arqueologia-mncr.json').write_text(json.dumps(salida, ensure_ascii=False), encoding='utf-8')
print('sitios ubicados: %d en %d cantones; fuera de todo cantón: %d'
      % (sum(cuenta.values()), len(cuenta), fuera))
print('ejemplos:', {c: cuenta[c] for c in ('503', '213', '701') if c in cuenta})
