#!/usr/bin/env python3
"""DAE-010.3: valor del suelo urbano y rural por zona homogénea (ONT, Ministerio de
Hacienda). Toma el resumen por cantón y categoría ('U'/'UU' urbana, 'R' rural, 'RU'
zona mixta de transición urbano-rural) ya agregado en el servidor ArcGIS del ONT
(groupByFieldsForStatistics=COD_CANT,CATEGORIZADA) -- ver atlas/datos/valor_suelo_ont_2026.json,
obtenido en vivo el 2026-12-13 -- y arma data/base/d-valor-suelo.json con el promedio
ponderado (por cantidad de zonas) de valor de cada bloque, por cantón."""
import json, collections, pathlib

RAIZ = pathlib.Path(__file__).resolve().parent.parent
crudo = json.loads((RAIZ / 'atlas/datos/valor_suelo_ont_2026.json').read_text(encoding='utf-8'))['grupos']

BLOQUES = {
    'U': 'urbana', 'UU': 'urbana',
    'R': 'rural',
    'RU': 'mixta',
}
ETIQUETA = {'urbana': 'Urbana', 'rural': 'Rural', 'mixta': 'Mixta (transición urbano-rural)'}

por_cod = collections.defaultdict(lambda: collections.defaultdict(lambda: {'suma_v_n': 0.0, 'n': 0, 'min_v': None, 'max_v': None}))

for fila in crudo:
    cod = fila['COD_CANT'].strip()
    cat = fila['CATEGORIZADA'].strip()
    bloque = BLOQUES.get(cat)
    if not cod or not bloque:
        continue  # cod vacío o categoría sin clasificar (' ')
    acc = por_cod[cod][bloque]
    acc['suma_v_n'] += fila['avg_valor'] * fila['n']
    acc['n'] += fila['n']
    acc['min_v'] = fila['min_v'] if acc['min_v'] is None else min(acc['min_v'], fila['min_v'])
    acc['max_v'] = fila['max_v'] if acc['max_v'] is None else max(acc['max_v'], fila['max_v'])

por_canton = {}
for cod, bloques in por_cod.items():
    filas = []
    resumen = []
    for bloque in ('urbana', 'rural', 'mixta'):
        if bloque not in bloques:
            continue
        acc = bloques[bloque]
        promedio = round(acc['suma_v_n'] / acc['n']) if acc['n'] else None
        filas.append({
            'tipo': ETIQUETA[bloque],
            'zonas': acc['n'],
            'prom': promedio,
            'min': int(acc['min_v']),
            'max': int(acc['max_v']),
        })
        if bloque == 'urbana':
            resumen.append({'t': 'Valor promedio del suelo urbano (₡/m²)', 'v': promedio})
        elif bloque == 'rural':
            resumen.append({'t': 'Valor promedio del suelo rural (₡/m²)', 'v': promedio})
    total_zonas = sum(b['n'] for b in bloques.values())
    maximo = max(int(b['max_v']) for b in bloques.values())
    minimo = min(int(b['min_v']) for b in bloques.values())
    resumen.append({'t': 'Valor máximo registrado (₡/m²)', 'v': maximo})
    resumen.append({'t': 'Valor mínimo registrado (₡/m²)', 'v': minimo})
    resumen.append({'t': 'Zonas homogéneas de valor registradas', 'v': total_zonas})
    por_canton[cod] = {'filas': filas, 'resumen': resumen}

salida = {
    'fuente': 'Órgano de Normalización Técnica (ONT), Ministerio de Hacienda — Plataforma de Valores de Terrenos por Zonas Homogéneas (geoservicio ArcGIS)',
    'fecha_fuente': '2026-12-13',
    'generado': '2026-12-13',
    'por_canton': por_canton,
}
(RAIZ / 'data/base/d-valor-suelo.json').write_text(
    json.dumps(salida, ensure_ascii=False, indent=1), encoding='utf-8')
print('d-valor-suelo.json: %d cantones' % len(por_canton))

# muestra de verificación: Santa Cruz (503) y San José (101)
for cod in ('503', '101', '610'):
    print(cod, json.dumps(por_canton.get(cod), ensure_ascii=False))
