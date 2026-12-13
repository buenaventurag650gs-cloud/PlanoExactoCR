#!/usr/bin/env python3
"""Nacimientos y defunciones registrados por cantón, para el DAE-001.5 (eje Social,
dinámica demográfica). Fuente: INEC — "Estadísticas Vitales 2025", publicados en
https://inec.cr/estadisticas-fuentes/estadisticas-demograficas como dos planillas .xlsx
(nacimientos y defunciones), cada una con un Cuadro por cantón/distrito según residencia
de la madre (nacimientos) o de la persona fallecida (defunciones). Entrada: las dos
planillas descargadas a scripts/_inec_nacimientos2025.xlsx y
scripts/_inec_defunciones2025.xlsx (no se guardan en el repo por tamaño —pesan ~1 MB
cada una—, solo el resumen agregado que arma este script).

Nota importante: el Cuadro 3.2 (nacimientos) y el Cuadro 3.22 (defunciones) dan el
CONTEO por cantón, no una tasa. El INEC solo publica la tasa bruta de natalidad/mortalidad
a nivel país (Cuadros 3.21 y 3.33), porque una tasa por cantón necesitaría una población
de referencia por cantón para el mismo año que el INEC no publica junto con estos cuadros.
Por eso acá se da el conteo por cantón y, como referencia fija, la tasa nacional 2025 —no
se inventa una tasa cantonal dividiendo por una población de otra fuente (CCSS, Censo),
que tendría una base distinta y daría un número que parecería oficial sin serlo."""
import json, unicodedata, pathlib, datetime, openpyxl

def clave(s):
    s = unicodedata.normalize('NFD', str(s)); s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return ' '.join(s.upper().split())

RAIZ = pathlib.Path(__file__).resolve().parent.parent
cant = json.loads((RAIZ / 'data/base/cantones.json').read_text(encoding='utf-8'))['cantones']
por_clave = {clave(c['nombre']): c for c in cant}
ALIAS = {'LEON CORTES': 'LEON CORTES CASTRO', 'VASQUEZ DE CORONADO': 'VAZQUEZ DE CORONADO'}


def leer_cantones(archivo, hoja):
    wb = openpyxl.load_workbook(RAIZ / 'scripts' / archivo, data_only=True)
    ws = wb[hoja]
    out = {}
    for row in ws.iter_rows(values_only=True):
        label = row[0]
        if isinstance(label, str) and label.startswith('Total cantón'):
            nombre = label[len('Total cantón '):].strip()
            out[clave(nombre)] = row[1]
    return out


def leer_provincias(archivo, hoja):
    wb = openpyxl.load_workbook(RAIZ / 'scripts' / archivo, data_only=True)
    ws = wb[hoja]
    out = {}
    for row in ws.iter_rows(values_only=True):
        label = row[0]
        if isinstance(label, str) and label.startswith('Total provincia'):
            nombre = label[len('Total provincia '):].strip()
            out[clave(nombre)] = row[1]
    return out

nac_canton = leer_cantones('_inec_nacimientos2025.xlsx', '3.2')
def_canton = leer_cantones('_inec_defunciones2025.xlsx', '3.22')
nac_prov = leer_provincias('_inec_nacimientos2025.xlsx', '3.2')
def_prov = leer_provincias('_inec_defunciones2025.xlsx', '3.22')

if len(nac_canton) != 84 or len(def_canton) != 84:
    raise SystemExit('se esperaban 84 cantones: nacimientos=%d defunciones=%d' % (len(nac_canton), len(def_canton)))

por_canton, sin = {}, []
for k, nac in nac_canton.items():
    c = por_clave.get(k) or por_clave.get(ALIAS.get(k, ''))
    if not c:
        sin.append(k)
        continue
    defu = def_canton.get(k, 0)
    pk = clave(c['prov'])
    por_canton[c['cod']] = {
        'filas': [
            {'t': 'Nacimientos registrados en 2025 (de madres residentes en el cantón)', 'n': nac},
            {'t': 'Defunciones registradas en 2025 (de personas residentes en el cantón)', 'n': defu},
            {'t': 'Nacimientos de la provincia en 2025 (para comparar)', 'n': nac_prov.get(pk, '—')},
            {'t': 'Defunciones de la provincia en 2025 (para comparar)', 'n': def_prov.get(pk, '—')},
        ],
        'resumen': [
            {'t': 'Nacimientos registrados en 2025', 'v': nac},
            {'t': 'Defunciones registradas en 2025', 'v': defu},
        ],
    }
if sin:
    raise SystemExit('cantones de Estadísticas Vitales sin cédula en cantones.json: %s' % sin)

salida = {
    'fuente': 'INEC — Estadísticas Vitales 2025 (nacimientos y defunciones)',
    'nota': ('Nacimientos y defunciones ocurridos y registrados en 2025 (el último año '
             'completo publicado), por cantón de residencia de la madre (nacimientos) o '
             'de la persona fallecida (defunciones) — no por lugar donde ocurrió el parto '
             'o la muerte, que puede ser otro cantón (el hospital de referencia, por '
             'ejemplo). El INEC publica el conteo por cantón pero la tasa bruta (por cada '
             '1 000 habitantes) solo a nivel país, porque requiere una población de '
             'referencia por cantón para el mismo año que estos cuadros no incluyen; por '
             'eso acá se da el conteo y, como referencia, la tasa nacional 2025: natalidad '
             '8,7 y mortalidad 5,9 por cada 1 000 habitantes (Cuadros 3.21 y 3.33 de la '
             'misma publicación). Si se necesita una tasa cantonal, hay que dividir el '
             'conteo entre una población cantonal de ese mismo año, que esta base no trae '
             'junto con estos datos. Generado por scripts/generar_vitales_inec.py a partir '
             'de las dos planillas de INEC — no editar a mano.'),
    'fecha_fuente': '2025',
    'tasa_nacional_natalidad_2025': 8.74,
    'tasa_nacional_mortalidad_2025': 5.92,
    'por_canton': por_canton,
}
(RAIZ / 'data/base/d-vitales-inec.json').write_text(json.dumps(salida, ensure_ascii=False), encoding='utf-8')
print('%d cantones con nacimientos/defunciones 2025' % len(por_canton))
print(json.dumps(por_canton.get('503'), ensure_ascii=False, indent=1))
