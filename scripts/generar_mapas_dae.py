#!/usr/bin/env python3
"""Puente entre los mapas oficiales del atlas y los entregables del MAPRIOT.

El atlas ya produce, por cantón, las láminas que los informes de diagnóstico necesitan
(red vial, uso del suelo, NBI, asentamientos…). Este script toma el catálogo de mapas del
atlas (atlas/mapas_oficiales.json) y le pega, mapa por mapa, a cuál sub-tema del MAPRIOT
alimenta, para que el Calibrador pueda mostrar —en cada punto del grid— qué lámina del
atlas lo ilustra y con qué enlace se abre ya centrada en el cantón.

Salida: data/base/mapas.json (lo leen el Calibrador y el propio atlas).
El mapeo de abajo es la única parte escrita a mano: se mantiene acá, no en los dos
proyectos por separado."""
import json, pathlib, datetime

RAIZ = pathlib.Path(__file__).resolve().parent.parent

# id del mapa en el atlas → sub-temas del MAPRIOT que alimenta.
# 'DAE-006' sin punto significa que sirve a todo el entregable.
DAE = {
    # ── Eje social ────────────────────────────────────────────────────────────
    'base_distritos': ['DAE-001.1'],
    'soc_densidad': ['DAE-001.1'],
    'soc_crecimiento': ['DAE-001.2', 'DAE-001.5'],
    'soc_pobreza_nbi': ['DAE-002.5'],
    'soc_deficit_vivienda': ['DAE-002.5'],
    'patrimonio_arqueologico': ['DAE-002.2'],
    'base_areas_protegidas': ['DAE-002.4', 'DAE-003.2'],
    # ── Eje físico espacial ───────────────────────────────────────────────────
    'base_limites': ['DAE-003.1'],
    'base_cartografica': ['DAE-003.1'],
    'base_curvas': ['DAE-003.1'],
    'uso_actual_suelo': ['DAE-003.1'],
    'uso_cultivos': ['DAE-003.1'],
    'uso_cobertura': ['DAE-003.1'],
    'eda_uso_actual': ['DAE-003.1'],
    'eda_capacidad_uso': ['DAE-003.1'],
    'base_zmt': ['DAE-003.2'],
    'bio_corredores': ['DAE-003.2'],
    'bio_categorias_manejo': ['DAE-003.2'],
    'base_hidrica': ['DAE-003.3'],
    'amenazas_condicionantes': ['DAE-003.3'],
    'amenaza_inundacion': ['DAE-003.3'],
    'amenaza_fallas': ['DAE-003.3'],
    'geo_estabilidad': ['DAE-003.3'],
    'geo_pendientes': ['DAE-003.3'],
    'uso_urbano': ['DAE-003.4'],
    'base_edificaciones': ['DAE-003.4'],
    'eco_valores_zh': ['DAE-003.5', 'DAE-010.3'],
    'soc_asentamientos_informales': ['DAE-004.1', 'DAE-004.2'],
    'base_catastro': ['DAE-005.1'],
    'circulacion_transporte': ['DAE-006'],
    'base_vial': ['DAE-006.1'],
    'servicios': ['DAE-007.1', 'DAE-007.3', 'DAE-007.5', 'DAE-008.2'],
    'geo_radios_pozos': ['DAE-007.1'],
    'geo_recarga': ['DAE-007.1'],
    'geo_hidrogeologico': ['DAE-007.1'],
    'soc_poblacion': ['DAE-008.1', 'DAE-008.2', 'DAE-008.3', 'DAE-008.5'],
    # ── Eje económico ─────────────────────────────────────────────────────────
    'eco_actividades': ['DAE-010.1', 'DAE-010.2'],
    'eco_turismo': ['DAE-010.1'],
}

src = json.loads((RAIZ / 'atlas/mapas_oficiales.json').read_text(encoding='utf-8'))
mapas, sin_id = [], []
for inst in src['instituciones']:
    bloque = inst.get('t') or inst.get('nombre') or inst.get('id')
    for m in inst['mapas']:
        refs = DAE.get(m['id'])
        # Las láminas fusionadas en otra, retiradas o de legado ya no se dibujan por su cuenta.
        if any(w in m['nombre'] for w in ('fusionado', 'retirado', 'legado')):
            refs = None
        if not refs:
            sin_id.append('%s %s (%s)' % (m['numero'], m['nombre'], m['id']))
            continue
        mapas.append({'id': m['id'], 'numero': m['numero'], 'nombre': m['nombre'],
                      'bloque': bloque, 'grupo': m.get('grupo') or '',
                      'estado': m.get('estado', ''), 'descripcion': m.get('descripcion', ''),
                      'insumos': m.get('insumos', []), 'dae': refs})

salida = {
    'version': 1,
    'generado': datetime.date.today().isoformat(),
    'nota': ('Qué lámina del atlas ilustra cada sub-tema del MAPRIOT. El enlace se arma como '
             'atlas + "?canton=<nombre>&mapa=<id>". Generado por scripts/generar_mapas_dae.py '
             '— el mapeo vive en ese script, no en los proyectos que lo consumen.'),
    'atlas': 'https://atlas.planoexactocr.com/',
    'mapas': sorted(mapas, key=lambda m: m['dae'][0] + m['numero']),
}
(RAIZ / 'data/base/mapas.json').write_text(json.dumps(salida, ensure_ascii=False, indent=1), encoding='utf-8')
print('mapas ligados:', len(mapas))
print('sin ligar (%d):' % len(sin_id))
for s in sin_id:
    print('   ', s)
