#!/usr/bin/env python3
"""Índice de Competitividad Nacional (ICN), edición 2026 -- Consejo de Promoción de la
Competitividad (CPC). Da un puntaje de 0 a 100 a los 82 cantones del país en 125
indicadores, agrupados en 29 dimensiones y 6 pilares (Instituciones, Infraestructura,
Acceso a TICS, Salud, Habilidades y Competencias, Dinamismo de Mercados). El sitio del
ICN (icn.cr) publica, sin necesidad de sesión, los puntajes de cada cantón como JSON
estático: icn.cr/data/2026/ranking/X00.json es el puntaje general y X01..X06 son los
6 pilares -- ver atlas/datos/icn_2026.json, obtenido en vivo el 2026-12-14, que junta
esos 7 archivos tal cual los sirve icn.cr.

El código de cantón que usa icn.cr ("pc") ya viene en el mismo formato de 3 dígitos
(provincia+cantón) que usa el resto de esta base (p.ej. "101" San José), así que no
hace falta ningún mapeo.

Arma data/base/d-icn.json con un puntaje general + 6 puntajes por pilar por cantón."""
import json, pathlib

RAIZ = pathlib.Path(__file__).resolve().parent.parent
crudo = json.loads((RAIZ / 'atlas/datos/icn_2026.json').read_text(encoding='utf-8'))

PILARES = [
    ('X01', 'Instituciones'),
    ('X02', 'Infraestructura'),
    ('X03', 'Acceso a TICS'),
    ('X04', 'Salud'),
    ('X05', 'Habilidades y Competencias'),
    ('X06', 'Dinamismo de Mercados'),
]

# índice rápido: para cada pilar (incluido X00 general), cod -> {puntos, ranking, desempeno}
por_pilar = {}
for clave in ['X00'] + [p[0] for p in PILARES]:
    por_pilar[clave] = {it['pc']: it for it in crudo[clave]['items']}

por_canton = {}
for cod in por_pilar['X00']:
    gen = por_pilar['X00'][cod]
    filas = [
        {'pilar': 'General (ICN)', 'puntos': gen['puntos'], 'ranking': gen['ranking'], 'desempeno': gen['desempeno']}
    ]
    resumen = [
        {'t': 'Puntaje general ICN 2026 (de 100)', 'v': gen['puntos']},
        {'t': 'Posición en el ranking nacional (de 82 cantones)', 'v': gen['ranking']},
        {'t': 'Categoría de desempeño general', 'v': gen['desempeno']},
    ]
    for clave, nombre in PILARES:
        it = por_pilar[clave].get(cod)
        if not it:
            continue
        filas.append({'pilar': nombre, 'puntos': it['puntos'], 'ranking': it['ranking'], 'desempeno': it['desempeno']})
        resumen.append({'t': f'Puntaje en {nombre} (de 100)', 'v': it['puntos']})
    por_canton[cod] = {'filas': filas, 'resumen': resumen}

salida = {'por_canton': por_canton}
(RAIZ / 'data/base/d-icn.json').write_text(
    json.dumps(salida, ensure_ascii=False, separators=(',', ':')), encoding='utf-8'
)
print(f'd-icn.json: {len(por_canton)} cantones')
