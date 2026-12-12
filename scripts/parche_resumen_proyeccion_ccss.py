#!/usr/bin/env python3
"""Parche puntual: agrega al resumen de cada cantón, en d-poblacion-ccss.json, la población
proyectada a 2030/2040/2050 que YA está en la fila 'Total del cantón' de ese mismo archivo
(no hace falta el insumo crudo de la CCSS para esto, solo leer lo que ya está generado).
Es exactamente lo que generar_datos_poblacion_ccss.py hace ahora al generar desde cero; este
script deja al día el archivo ya publicado sin tener que volver a correr la fuente cruda."""
import json, pathlib

RAIZ = pathlib.Path(__file__).resolve().parent.parent
p = RAIZ / 'data/base/d-poblacion-ccss.json'
d = json.loads(p.read_text(encoding='utf-8'))

ya = 0
for cod, e in d['por_canton'].items():
    titulos = {r['t'] for r in e['resumen']}
    if 'población proyectada a 2030' in titulos:
        ya += 1
        continue
    total = next(f for f in e['filas'] if f['d'] == 'Total del cantón')
    e['resumen'] += [
        {'t': 'población proyectada a 2030', 'v': total['y2030']},
        {'t': 'población proyectada a 2040', 'v': total['y2040']},
        {'t': 'población proyectada a 2050', 'v': total['y2050']},
    ]

p.write_text(json.dumps(d, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
print('cantones actualizados: %d; ya tenían el parche: %d' % (len(d['por_canton']) - ya, ya))
print('ejemplo 503:', json.dumps(d['por_canton']['503']['resumen'], ensure_ascii=False))
