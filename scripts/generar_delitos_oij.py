#!/usr/bin/env python3
"""Delitos por cantón (OIJ, Estadísticas Policiales — Poder Judicial, datos abiertos), para
el DAE-001.6 (factores de riesgo social). Entrada: scripts/_oij_2025_bruto.json, un conteo
por cantón y por delito ya agregado a partir del CSV público
https://datosabiertospj.poder-judicial.go.cr/dataset/estadisticas-policiales (año 2025,
el último año completo al momento de generar esto). El CSV de microdatos (~39 000 casos,
6 MB) no se guarda en el repo por tamaño; el agregado sí es chico y se puede regenerar
descargando el CSV del año que corresponda y corriendo la misma agregación.

El CSV no tiene cédula de cantón, solo el nombre en mayúsculas sin tilde (con un error de
codificación de origen que ya se corrigió al leerlo como windows-1252 antes de generar el
agregado de entrada). Acá solo hace falta volver a emparejar ese nombre contra cantones.json,
igual que en los demás scripts de esta carpeta."""
import json, unicodedata, pathlib, datetime

def clave(s):
    s = unicodedata.normalize('NFD', str(s)); s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return ' '.join(s.upper().split())

RAIZ = pathlib.Path(__file__).resolve().parent.parent
bruto = json.loads((RAIZ / 'scripts/_oij_2025_bruto.json').read_text(encoding='utf-8'))
cant = json.loads((RAIZ / 'data/base/cantones.json').read_text(encoding='utf-8'))['cantones']
por_clave = {clave(c['nombre']): c for c in cant}
# Dos variantes de escritura del OIJ que no calzan ni quitando tildes: les falta el segundo
# apellido o cambian una consonante. Se documentan acá, no se tocan en cantones.json.
ALIAS_OIJ = {'LEON CORTES': 'LEON CORTES CASTRO', 'VASQUEZ DE CORONADO': 'VAZQUEZ DE CORONADO'}

ETIQUETA = {'HOMICIDIO': 'Homicidios', 'ASALTO': 'Asaltos', 'ROBO': 'Robos (sin vehículo)',
            'HURTO': 'Hurtos', 'ROBO DE VEHICULO': 'Robo de vehículos', 'TACHA DE VEHICULO': 'Tacha de vehículos'}

por_canton, sin_cedula = {}, []
for clave_oij, datos in bruto.items():
    _, nombre_oij = clave_oij.split('|', 1)
    k = clave(nombre_oij)
    c = por_clave.get(k) or por_clave.get(ALIAS_OIJ.get(k, ''))
    if not c:
        sin_cedula.append(clave_oij)
        continue
    pd = datos['porDelito']
    filas = sorted(
        [{'t': ETIQUETA.get(k, k.title()), 'n': v} for k, v in pd.items()],
        key=lambda f: -f['n'])
    por_canton[c['cod']] = {
        'filas': filas,
        'resumen': [
            {'t': 'Casos registrados en 2025 (los 6 delitos que publica el OIJ)', 'v': datos['total']},
            {'t': 'Homicidios en 2025', 'v': pd.get('HOMICIDIO', 0)},
            {'t': 'Asaltos en 2025', 'v': pd.get('ASALTO', 0)},
        ],
    }

if sin_cedula:
    raise SystemExit('cantones del OIJ sin cédula en cantones.json: %s' % sin_cedula)

salida = {
    'fuente': 'Organismo de Investigación Judicial / Poder Judicial de Costa Rica — Estadísticas Policiales (datos abiertos)',
    'nota': ('Año 2025 (el último año completo publicado). Son los 6 delitos que clasifica el '
             'OIJ en sus estadísticas policiales: homicidio, asalto, robo, hurto, robo de '
             'vehículo y tacha de vehículo. Son denuncias/casos registrados, no condenas ni '
             'personas: un mismo hecho puede generar más de un caso, y hay subregistro (lo '
             'que no se denuncia no aparece). Un puñado de casos quedó sin cantón conocido '
             '("Desconocido") y no se reparte en ningún cantón. Generado por '
             'scripts/generar_delitos_oij.py a partir de scripts/_oij_2025_bruto.json — no editar a mano.'),
    'fecha_fuente': datetime.date.today().isoformat(),
    'por_canton': por_canton,
}
(RAIZ / 'data/base/d-oij-delitos.json').write_text(json.dumps(salida, ensure_ascii=False), encoding='utf-8')
print('%d cantones con delitos 2025; ejemplo Santa Cruz (503):' % len(por_canton))
print(json.dumps(por_canton.get('503'), ensure_ascii=False, indent=1))
