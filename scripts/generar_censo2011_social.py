#!/usr/bin/env python3
"""Población urbana/rural y etnia-raza por cantón, del Censo 2011 (X Censo Nacional de
Población y VI de Vivienda) del INEC — para DAE-001.4 (zona urbana/rural) y DAE-002.4
(población indígena). El usuario eligió a propósito el Censo 2011 en vez del Censo 2022:
el Censo 2022 cubrió solo ~61% de la población y el propio Gobierno lo calificó de
"fracaso" (ver notas de prensa de 2022-2023), por lo que el INEC pasó a llamarlo
"estimaciones" en vez de censo; el 2011 es 15 años más viejo pero completo y sin esa
objeción. Advertencia importante para el checklist: estos 81 cantones son los que
existían en 2011 — Río Cuarto, Monteverde y Puerto Jiménez (creados después, hoy 84
cantones) no tienen dato propio en este censo y quedan sin esta fila.

Fuentes descargadas de https://inec.cr/estadisticas-fuentes/censos/censo-2011 (no se
guardan en el repo por tamaño; solo el resumen agregado que arma este script):
- scripts/_censo2011_zona_canton.xls — Cuadro 3: "Población total por zona y sexo,
  según provincia, cantón y distrito" (urbano/rural por cantón).
- scripts/_censo2011_etnia_canton.xlsx — Cuadro 4: "Indicadores étnico-raciales según
  cantón" (% población indígena, afrodescendiente, mulata, china, blanca o mestiza).

La tabla de zona mezcla 3 niveles (país, provincia, cantón, distrito) sin un código de
nivel explícito, y 7 cantones comparten nombre con su provincia (San José, Alajuela,
Cartago, Heredia, Guanacaste, Puntarenas, Limón), así que no basta con el nombre: se
usa la estructura de bloques separados por filas en blanco. Una fila de provincia NO
tiene distritos (la sigue directo una fila en blanco); una fila de cantón sí los tiene
(la siguen una o más filas de distrito). Ver detalle en _filas_canton()."""
import json, unicodedata, pathlib, xlrd, openpyxl

def clave(s):
    s = unicodedata.normalize('NFD', str(s)); s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return ' '.join(s.upper().split())

RAIZ = pathlib.Path(__file__).resolve().parent.parent
cant = json.loads((RAIZ / 'data/base/cantones.json').read_text(encoding='utf-8'))['cantones']
por_clave = {clave(c['nombre']): c for c in cant}
# Mapea el nombre CANÓNICO (cantones.json) -> nombre usado en el Censo 2011.
ALIAS = {'LEON CORTES CASTRO': 'LEON CORTES', 'VAZQUEZ DE CORONADO': 'VASQUEZ DE CORONADO',
         'QUEPOS': 'AGUIRRE', 'SARCHI': 'VALVERDE VEGA'}


def _filas_canton():
    """Separa, del Cuadro 3, solo las filas de TOTAL DE CANTÓN (no país, no provincia,
    no distrito), usando la regla: una fila de cantón es la única, dentro de un bloque
    delimitado por filas en blanco, que tiene al menos una fila de distrito después."""
    wb = xlrd.open_workbook(RAIZ / 'scripts' / '_censo2011_zona_canton.xls')
    ws = wb.sheet_by_index(0)
    rows = []
    for i in range(8, ws.nrows):
        rows.append((ws.cell_value(i, 1), ws.cell_value(i, 2), ws.cell_value(i, 5), ws.cell_value(i, 9)))

    def blanco(r):
        return r[0] == ''
    out = []
    for i, r in enumerate(rows):
        if i == 0 or blanco(r):
            continue
        if not blanco(rows[i - 1]):
            continue  # no es inicio de bloque
        nxt = rows[i + 1] if i + 1 < len(rows) else ('',)
        if blanco(nxt):
            continue  # fila de provincia (sin distritos) — se descarta
        out.append(r)
    return out


def _filas_etnia():
    wb = openpyxl.load_workbook(RAIZ / 'scripts' / '_censo2011_etnia_canton.xlsx', data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = list(ws.iter_rows(values_only=True))
    return [r for r in rows[8:] if r[1] and r[2] is not None and r[1] != 'Costa Rica']


zona = _filas_canton()
etnia = _filas_etnia()
if len(zona) != 81 or len(etnia) != 81:
    raise SystemExit('se esperaban 81 cantones (Censo 2011): zona=%d etnia=%d' % (len(zona), len(etnia)))

zona_por_clave = {clave(r[0]): r for r in zona}
etnia_por_clave = {clave(r[1]): r for r in etnia}

por_canton, sin = {}, []
for k, c in por_clave.items():
    z = zona_por_clave.get(k) or zona_por_clave.get(ALIAS.get(k, ''))
    e = etnia_por_clave.get(k) or etnia_por_clave.get(ALIAS.get(k, ''))
    if not z and not e:
        continue  # cantón creado después de 2011 (Río Cuarto, Monteverde, Puerto Jiménez)
    filas, resumen = [], []
    if z:
        _, total, urb, rur = z
        rur = 0 if rur == '-' else rur
        urb = 0 if urb == '-' else urb
        pct_urb = round(100 * urb / total, 1) if total else None
        filas += [
            {'t': 'Población urbana (Censo 2011)', 'n': int(urb)},
            {'t': 'Población rural (Censo 2011)', 'n': int(rur)},
            {'t': 'Porcentaje urbano (Censo 2011)', 'n': pct_urb},
        ]
        resumen.append({'t': 'Población urbana (Censo 2011)', 'v': int(urb)})
        resumen.append({'t': 'Población rural (Censo 2011)', 'v': int(rur)})
        resumen.append({'t': '% población urbana (Censo 2011)', 'v': pct_urb})
    if e:
        pct_ind = round(e[2], 1)
        filas.append({'t': 'Población indígena (autoidentificada), % del cantón (Censo 2011)', 'n': pct_ind})
        resumen.append({'t': '% población indígena (Censo 2011)', 'v': pct_ind})
    por_canton[c['cod']] = {'filas': filas, 'resumen': resumen}

salida = {
    'fuente': 'INEC — X Censo Nacional de Población y VI de Vivienda 2011',
    'nota': ('Último Censo completo de Costa Rica (el Censo 2022 cubrió solo ~61% de la '
             'población y el propio Gobierno lo calificó de fracaso, por lo que el INEC '
             'pasó a llamarlo "estimaciones"). Tiene 15 años, así que la zona urbana/rural '
             'y la composición étnica pueden haber cambiado desde entonces, sobre todo en '
             'cantones de crecimiento rápido. Los cantones creados después de 2011 (Río '
             'Cuarto, Monteverde, Puerto Jiménez) no tienen dato propio aquí: en 2011 '
             'formaban parte de otro cantón y no se puede reconstruir su cifra por '
             'separado. Generado por scripts/generar_censo2011_social.py a partir de dos '
             'cuadros oficiales de inec.cr — no editar a mano.'),
    'fecha_fuente': '2011',
    'por_canton': por_canton,
}
(RAIZ / 'data/base/d-censo2011-social.json').write_text(json.dumps(salida, ensure_ascii=False), encoding='utf-8')
print('%d cantones con dato de zona/etnia 2011 (de 84; 3 son posteriores a 2011)' % len(por_canton))
import sys
print(json.dumps(por_canton.get('503'), ensure_ascii=False, indent=1))
