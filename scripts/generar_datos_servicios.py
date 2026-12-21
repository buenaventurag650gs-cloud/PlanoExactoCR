#!/usr/bin/env python3
"""Reparte por cantón los datos de servicios públicos que el atlas ya tiene, para el DAE-007
(Informe de Servicios Públicos). Salidas en data/base/:
  d-acueductos-asadas.json   acueductos comunales registrados (ARESEP · Intendencia de Agua)
  d-concesiones-agua.json    concesiones de agua (Dirección de Agua, MINAE) por tipo de fuente
  d-electricidad.json        operadores eléctricos que cubren el cantón y postes registrados (ARESEP)
Cada punto va al cantón que lo contiene (data/cantones.geojson) salvo las ASADAS, que traen el
cantón escrito por la ARESEP y se respeta ese; solo si no coincide con ningún cantón se ubica por
coordenada. Los porcentajes de cobertura eléctrica se calculan en CRTM05 (EPSG:5367, metros)."""
import json, collections, datetime, unicodedata
from shapely.geometry import shape, Point
from shapely.strtree import STRtree
import shapely, warnings
from shapely.ops import transform
warnings.filterwarnings('ignore', category=DeprecationWarning)
from pyproj import Transformer

def clave(s):
    s = unicodedata.normalize('NFD', str(s or '')); s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return ' '.join(s.upper().split())
def miles(n): return f'{int(round(n)):,}'.replace(',', ' ')
def dec(x, d=1): return (f'%.{d}f' % x).replace('.', ',')

cant = json.load(open('data/base/cantones.json', encoding='utf-8'))['cantones']
por_clave = {clave(c['nombre']): c['cod'] for c in cant}
gj = json.load(open('data/cantones.geojson', encoding='utf-8'))
polys = [shape(f['geometry']) for f in gj['features']]; cods = [str(f['properties']['c']) for f in gj['features']]
tree = STRtree(polys)
hoy = datetime.date.today().isoformat()

def cod_de_punto(ll):
    pt = Point(ll[0], ll[1]); hit = list(tree.query(pt, predicate='within'))
    if not hit:
        i = int(tree.nearest(pt))
        if polys[i].distance(pt) < 0.009: hit = [i]
    return cods[hit[0]] if hit else None

def escribir(nombre, meta, por):
    json.dump({**meta, 'generado': hoy, 'por_canton': dict(sorted(por.items()))}, open(f'data/base/{nombre}.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

# ---- 1. acueductos comunales (ASADAS) ----
MIN = {'de', 'del', 'la', 'las', 'los', 'y', 'e', 'el', 'en'}
def nombre_limpio(n, prov, canton):
    """'ARADO DE SANTA CRUZ, GUANACASTE' -> 'Arado': quita la provincia y el cantón que la ARESEP
    repite al final (ya van en otras columnas) y pasa a tipo título respetando 'de', 'y'…"""
    n = ' '.join((n or '').split())
    if prov and clave(n).endswith(', ' + clave(prov)): n = n[:n.rfind(',')]
    if canton and clave(n).endswith(' DE ' + clave(canton)): n = n[:len(n) - len(' DE ' + canton)]
    pal = n.lower().split(' ')
    return ' '.join(w if (i and w in MIN) else w[:1].upper() + w[1:] for i, w in enumerate(pal)).strip(' ,') or n
d = json.load(open('data/asadas.json', encoding='utf-8'))
por = collections.defaultdict(list); sin = 0; porpunto = 0
for a in d['asadas']:
    cod = por_clave.get(clave(a.get('cant')))
    if not cod and a.get('ll'): cod = cod_de_punto(a['ll']); porpunto += bool(cod)
    if not cod: sin += 1; continue
    por[cod].append({'n': nombre_limpio(a['n'], a.get('prov'), a.get('cant')), 'dist': a.get('dist') or '—', 'tipo': a.get('tipo') or '—',
                     'zona': a.get('zona') or '—', 'ab': a.get('ab'), 'adm': a.get('adm') or '—'})
out = {}
for cod, fs in por.items():
    fs.sort(key=lambda x: -(x['ab'] or 0))
    ab = sum(x['ab'] or 0 for x in fs); sab = sum(1 for x in fs if x['ab'] is None)
    for x in fs: x['ab'] = miles(x['ab']) if x['ab'] is not None else '—'
    out[cod] = {'filas': fs, 'resumen': [{'t': 'acueductos comunales registrados', 'v': len(fs)},
                {'t': 'abonados reportados', 'v': miles(ab)}, {'t': 'de tipo ASADA', 'v': sum(1 for x in fs if x['adm'] == 'ASADA')}]}
escribir('d-acueductos-asadas', {'fuente': d['fuente'], 'fecha_fuente': d['fecha_fuente']}, out)
print('asadas', sum(len(v['filas']) for v in out.values()), 'repartidas;', sin, 'sin cantón;', porpunto, 'por coordenada')

# ---- 2. concesiones de agua ----
d = json.load(open('data/aprovechamientos.json', encoding='utf-8'))
agg = collections.defaultdict(lambda: collections.defaultdict(lambda: [0, 0.0])); sin = 0
for a in d['aprovech']:
    cod = cod_de_punto(a['ll'])
    if not cod: sin += 1; continue
    k = (a['t'] or 'Sin tipo'); agg[cod][k][0] += 1; agg[cod][k][1] += a.get('q') or 0
out = {}
for cod, g in agg.items():
    filas = [{'t': k, 'n': v[0], 'q': dec(v[1], 1)} for k, v in sorted(g.items(), key=lambda kv: -kv[1][0])]
    n = sum(v[0] for v in g.values()); q = sum(v[1] for v in g.values())
    out[cod] = {'filas': filas, 'resumen': [{'t': 'concesiones vigentes', 'v': miles(n)}, {'t': 'l/s otorgados en total', 'v': dec(q, 1)}]}
escribir('d-concesiones-agua', {'fuente': d['fuente'], 'nota_fuente': d['nota']}, out)
print('concesiones', sum(v['resumen'][0]['v'] != '0' for v in out.values()), 'cantones con datos;', sin, 'sin cantón')

# ---- 3. electricidad ----
tr = Transformer.from_crs(4326, 5367, always_xy=True).transform
op = [(f['properties']['OPERADOR'], transform(tr, shape(f['geometry']).buffer(0))) for f in json.load(open('data/electricidad.geojson', encoding='utf-8'))['features']]
cm = [transform(tr, p) for p in polys]
postes = json.load(open('data/postes.json', encoding='utf-8'))
cnt = collections.Counter(); sinp = 0
for ll in postes['ll']:
    c = cod_de_punto(ll)
    if c: cnt[c] += 1
    else: sinp += 1
NOMBRES = {'ICE': 'ICE', 'CNFL': 'CNFL', 'JASEC': 'JASEC', 'ESPH': 'ESPH', 'COOPESANTOS': 'Coopesantos', 'COOPEGUANACASTE R.L.': 'Coopeguanacaste',
           'COOPELESCA': 'Coopelesca', 'COOPEALFARORUIZ': 'Coopealfaroruiz'}
out = {}
for i, cod in enumerate(cods):
    area = cm[i].area; filas = []
    for nombre, pol in op:
        a = cm[i].intersection(pol).area
        if a / area >= 0.005: filas.append({'op': NOMBRES.get(nombre, nombre), 'km2': dec(a / 1e6, 1), 'pct': dec(a / area * 100, 1) + ' %', '_a': a})
    filas.sort(key=lambda x: -x['_a'])
    for f in filas: del f['_a']
    principal = f"{filas[0]['op']} ({filas[0]['pct']} del territorio)" if filas else 'sin dato'
    out[cod] = {'filas': filas, 'resumen': [{'t': 'operador eléctrico principal', 'v': principal},
                {'t': 'postes registrados', 'v': miles(cnt.get(cod, 0))},
                {'t': 'postes por km²', 'v': dec(cnt.get(cod, 0) / (area / 1e6), 1)}, {'t': 'km² del cantón', 'v': dec(area / 1e6, 1)}]}
escribir('d-electricidad', {'fuente': 'ARESEP — límites de operadores eléctricos y postes (Infraestructura vertical de energía eléctrica)'}, out)
print('postes', sum(cnt.values()), 'asignados;', sinp, 'sin cantón')
