#!/usr/bin/env python3
"""Reparte las sedes de salud de la CCSS (data/salud.json) entre los 84 cantones y deja el
resultado en data/base/d-salud-ccss.json, para que cualquier app lo lea por cantón sin
tener que hacer el cruce espacial en el navegador.

Cada punto se asigna al cantón que lo contiene (data/cantones.geojson, props c = código DTA).
Si un punto cae fuera de todos los polígonos (costa, límite) se asigna al cantón más cercano
solo si está a menos de 1 km; si no, se cuenta como 'sin_cantón' y NO se reparte."""
import json, collections, datetime
from shapely.geometry import shape, Point
from shapely.strtree import STRtree

pts = json.load(open('data/salud.json', encoding='utf-8'))
gj = json.load(open('data/cantones.geojson', encoding='utf-8'))
polys, cods = [], []
for f in gj['features']:
    polys.append(shape(f['geometry'])); cods.append(str(f['properties']['c']))
tree = STRtree(polys)

por = collections.defaultdict(list); sin = []; cercano = 0
for p in pts:
    pt = Point(p['ll'][0], p['ll'][1])
    hit = [i for i in tree.query(pt, predicate='within')]
    if not hit:
        i = tree.nearest(pt)
        if polys[i].distance(pt) < 0.009:      # ~1 km en grados
            hit = [i]; cercano += 1
    if not hit:
        sin.append(p['n']); continue
    por[cods[hit[0]]].append({'n': p['n'].strip(), 'c': p['c'], 'k': p['k']})

orden = {'Hospitales': 0, 'Área de Salud': 1, 'EBAIS': 2, 'Centro Especializado': 3, 'DR Servicios de Salud': 4}
for k in por:
    por[k].sort(key=lambda x: (orden.get(x['c'], 9), x['n']))

out = {'fuente': 'CCSS — sedes de salud (hospitales, áreas de salud, EBAIS)', 'generado': datetime.date.today().isoformat(),
       'total_puntos': len(pts), 'asignados': sum(len(v) for v in por.values()), 'sin_canton': sin,
       'asignados_por_cercania': cercano, 'por_canton': dict(sorted(por.items()))}
json.dump(out, open('data/base/d-salud-ccss.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(out['total_puntos'], 'puntos;', out['asignados'], 'asignados;', cercano, 'por cercanía;', len(sin), 'sin cantón;', len(por), 'cantones con sedes')
