#!/usr/bin/env python3
"""Bienes Inmuebles de Interés Cultural declarados Patrimonio Histórico-Arquitectónico
(Ley 7555), para el DAE-002.2 (eje Social, análisis cultural). Entrada:
scripts/_patrimonio_bienes_bruto.json, los 398 inmuebles del registro público de la
Dirección de Patrimonio Cultural (Ministerio de Cultura y Juventud), buscador
https://inmuebles.patrimonio.go.cr/busqueda/ResultadoBusquedaInmuebles.aspx — NO es el
mismo registro que "Orígenes" del Museo Nacional (sitios arqueológicos precolombinos,
Ley 6703): este es el de edificaciones y sitios declarados patrimonio histórico-
arquitectónico, administrado por el Centro de Investigación y Conservación del
Patrimonio Cultural (CICPC). Todos los registros descargados tienen "Declarado
Patrimonio: Sí" (el buscador también permite filtrar inmuebles inventariados pero no
declarados; no se incluyeron). El bruto se armó paginando el buscador (20 resultados
por página, 20 páginas) y no se guarda el HTML crudo, solo los campos ya extraídos
(nombre, provincia, cantón, distrito, época constructiva, clasificación general)."""
import json, unicodedata, pathlib, datetime, collections

def clave(s):
    s = unicodedata.normalize('NFD', str(s)); s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return ' '.join(s.upper().split())

RAIZ = pathlib.Path(__file__).resolve().parent.parent
bruto = json.loads((RAIZ / 'scripts/_patrimonio_bienes_bruto.json').read_text(encoding='utf-8'))
cant = json.loads((RAIZ / 'data/base/cantones.json').read_text(encoding='utf-8'))['cantones']
por_clave = {clave(c['nombre']): c for c in cant}
# El cantón de Puntarenas se llamaba "Aguirre" hasta que la Ley 9388 (2016) lo renombró
# a "Quepos"; el registro de Patrimonio todavía usa el nombre viejo. "Valverde Vega" es
# el nombre legal alterno del cantón de Alajuela que cantones.json guarda como "Sarchí".
ALIAS_PATRIMONIO = {'AGUIRRE': 'QUEPOS', 'VASQUEZ DE CORONADO': 'VAZQUEZ DE CORONADO',
                     'VALVERDE VEGA': 'SARCHI'}

por_dist, sin_cedula = collections.defaultdict(list), []
for b in bruto:
    k = clave(b['canton'])
    c = por_clave.get(k) or por_clave.get(ALIAS_PATRIMONIO.get(k, ''))
    if not c:
        sin_cedula.append(b['canton'])
        continue
    por_dist[c['cod']].append(b)

if sin_cedula:
    raise SystemExit('cantones de Patrimonio sin cédula en cantones.json: %s' % sorted(set(sin_cedula)))

por_canton = {}
for cod, items in por_dist.items():
    clasif_count = collections.Counter(b['clasif'] or 'Sin clasificar' for b in items)
    filas = sorted(
        [{'t': t, 'n': n} for t, n in clasif_count.items()],
        key=lambda f: -f['n'])
    por_canton[cod] = {
        'filas': filas,
        'resumen': [
            {'t': 'Bienes declarados Patrimonio Histórico-Arquitectónico', 'v': len(items)},
        ],
    }

salida = {
    'fuente': ('Dirección de Patrimonio Cultural, Ministerio de Cultura y Juventud — '
               'registro de Bienes Inmuebles Patrimonio Histórico-Arquitectónico (Ley 7555)'),
    'nota': ('Son los inmuebles (edificaciones, parques, plazas, puentes, caminos, ruinas, '
             'etc.) con declaratoria vigente de Patrimonio Histórico-Arquitectónico a la '
             'fecha de consulta; el registro también permite ver inmuebles inventariados '
             'pero no declarados, que no se incluyeron acá. No es lo mismo que los sitios '
             'arqueológicos precolombinos del Museo Nacional (registro "Orígenes", Ley '
             '6703): son dos leyes y dos registros distintos. 64 de los 84 cantones del '
             'país no tienen ningún bien declarado; eso no implica que carezcan de '
             'patrimonio construido, solo que no ha sido declarado formalmente. Generado '
             'por scripts/generar_bienes_patrimonio.py a partir de '
             'scripts/_patrimonio_bienes_bruto.json — no editar a mano.'),
    'fecha_fuente': datetime.date.today().isoformat(),
    'por_canton': por_canton,
}
(RAIZ / 'data/base/d-patrimonio-bienes.json').write_text(json.dumps(salida, ensure_ascii=False), encoding='utf-8')
print('%d cantones con bienes declarados (de 84); total bienes: %d' % (len(por_canton), len(bruto)))
print(json.dumps(por_canton.get('101'), ensure_ascii=False, indent=1))
