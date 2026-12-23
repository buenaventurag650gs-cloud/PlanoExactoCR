#!/usr/bin/env python3
"""Arma, por cantón, las Estimaciones de Población y Vivienda 2022 del INEC para la base
compartida, a partir de la tabla que ya usa el atlas (atlas/datos/inec_2022.json).

Salida: tres archivos en data/base/, uno por tema, para que cada uno quede pegado al
sub-tema del MAPRIOT que le corresponde:
 - d-inec-poblacion.json  → población por distrito, sexo y grandes grupos de edad
 - d-inec-social.json     → NBI, vivienda y déficit habitacional por distrito
 - d-inec-empleo.json     → ocupación y estructura por sector por distrito

La fuente es la misma del atlas: estimaciones basadas en el Censo 2011 más registros
administrativos, NO el censo completo de 2022 (que tuvo cobertura parcial). Eso se dice en
el alcance de cada fuente del catálogo, no acá."""
import json, unicodedata, collections, pathlib

RAIZ = pathlib.Path(__file__).resolve().parent.parent


def clave(s):
    s = unicodedata.normalize('NFD', str(s))
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return ' '.join(s.upper().split())


def miles(n):
    if n is None:
        return '—'
    return f'{int(round(n)):,}'.replace(',', ' ')


def dec(n, d=1):
    if n is None:
        return '—'
    return ('%.*f' % (d, n)).replace('.', ',')


src = json.loads((RAIZ / 'atlas/datos/inec_2022.json').read_text(encoding='utf-8'))
cant = {clave(c['nombre']): c for c in json.loads(
    (RAIZ / 'data/base/cantones.json').read_text(encoding='utf-8'))['cantones']}
# El INEC escribe dos cantones distinto a como están en la cédula: nombre corto y 's' por 'z'.
for alias, oficial in (('León Cortés', 'León Cortés Castro'), ('Vásquez de Coronado', 'Vázquez de Coronado')):
    cant[clave(alias)] = cant[clave(oficial)]

# registros: nivel pais | provincia | canton | distrito
por_canton = collections.defaultdict(lambda: {'canton': None, 'distritos': []})
sin = set()
for r in src['registros']:
    if r['nivel'] not in ('canton', 'distrito'):
        continue
    c = cant.get(clave(r['canton']))
    if not c:
        sin.add(r['canton'])
        continue
    if r['nivel'] == 'canton':
        por_canton[c['cod']]['canton'] = r
    else:
        por_canton[c['cod']]['distritos'].append(r)
if sin:
    raise SystemExit('cantones sin cédula: %s' % sorted(sin))


def g(r, grupo, campo):
    return (r.get(grupo) or {}).get(campo)


pob, social, empleo = {}, {}, {}
for cod, b in por_canton.items():
    ct = b['canton']
    ds = sorted(b['distritos'], key=lambda r: -(g(r, 'poblacion', 'pob_total') or 0))

    # ── Población, sexo y grandes grupos de edad ──────────────────────────────
    def fila_pob(r, nombre):
        p = r.get('poblacion') or {}
        tot = p.get('pob_total') or 0
        return {'d': nombre, 'tot': miles(tot),
                'h': miles(p.get('hombres')), 'm': miles(p.get('mujeres')),
                'pm': dec(100 * p['mujeres'] / tot) if tot and p.get('mujeres') is not None else '—',
                'a': miles(p.get('pob_0_14')), 'b': miles(p.get('pob_15_64')), 'c': miles(p.get('pob_65_mas')),
                'p65': dec(100 * p['pob_65_mas'] / tot) if tot and p.get('pob_65_mas') is not None else '—'}
    filas = [fila_pob(r, r['distrito']) for r in ds]
    if ct:
        filas.append(fila_pob(ct, 'Total del cantón'))
        p, ind = ct.get('poblacion') or {}, ct.get('indicadores') or {}
        pob[cod] = {'filas': filas, 'resumen': [
            {'t': 'habitantes (estimación 2022)', 'v': miles(p.get('pob_total'))},
            {'t': 'mujeres (%)', 'v': dec(100 * p['mujeres'] / p['pob_total']) if p.get('pob_total') else '—'},
            {'t': 'personas de 65 años y más (%)', 'v': dec(100 * p['pob_65_mas'] / p['pob_total']) if p.get('pob_total') else '—'},
            {'t': 'relación de dependencia', 'v': dec(ind.get('dep_demografica'))},
            {'t': 'distritos', 'v': len(ds)}]}

    # ── NBI, vivienda y déficit ───────────────────────────────────────────────
    def fila_social(r, nombre):
        n, v, df = r.get('nbi') or {}, r.get('vivienda') or {}, r.get('deficit') or {}
        return {'d': nombre,
                'n1': dec(n.get('pct_1mas_carencia'), 2), 'n2': dec(n.get('pct_2mas_carencias'), 2),
                'alb': dec(n.get('carencia_albergue'), 1), 'con': dec(n.get('carencia_conocimiento'), 1),
                'vo': miles(v.get('viv_ocupadas')), 'vd': miles(v.get('viv_desocupadas')),
                'po': dec(v.get('prom_ocupantes'), 2), 'dc': miles(df.get('deficit_cualitativo'))}
    filas = [fila_social(r, r['distrito']) for r in ds]
    if ct:
        filas.append(fila_social(ct, 'Total del cantón'))
        n, v = ct.get('nbi') or {}, ct.get('vivienda') or {}
        social[cod] = {'filas': filas, 'resumen': [
            {'t': 'hogares con al menos una carencia NBI (%)', 'v': dec(n.get('pct_1mas_carencia'), 2)},
            {'t': 'hogares con dos o más carencias (%)', 'v': dec(n.get('pct_2mas_carencias'), 2)},
            {'t': 'viviendas ocupadas', 'v': miles(v.get('viv_ocupadas'))},
            {'t': 'promedio de ocupantes por vivienda', 'v': dec(v.get('prom_ocupantes'), 2)},
            {'t': 'déficit habitacional cualitativo', 'v': miles((ct.get('deficit') or {}).get('deficit_cualitativo'))}]}

    # ── Empleo ────────────────────────────────────────────────────────────────
    def fila_empleo(r, nombre):
        e = r.get('empleo') or {}
        return {'d': nombre, 'oc': dec(e.get('pct_ocupada')), 'de': dec(e.get('pct_desocupada')),
                'ff': dec(e.get('pct_fuera_fuerza')), 'p1': dec(e.get('pct_primario')),
                'p2': dec(e.get('pct_secundario')), 'p3': dec(e.get('pct_terciario'))}
    filas = [fila_empleo(r, r['distrito']) for r in ds]
    if ct:
        filas.append(fila_empleo(ct, 'Total del cantón'))
        e = ct.get('empleo') or {}
        empleo[cod] = {'filas': filas, 'resumen': [
            {'t': 'población ocupada (%)', 'v': dec(e.get('pct_ocupada'))},
            {'t': 'población desocupada (%)', 'v': dec(e.get('pct_desocupada'))},
            {'t': 'sector primario (%)', 'v': dec(e.get('pct_primario'))},
            {'t': 'sector secundario (%)', 'v': dec(e.get('pct_secundario'))},
            {'t': 'sector terciario (%)', 'v': dec(e.get('pct_terciario'))}]}

NOTA = ('Estimaciones de Población y Vivienda 2022 del INEC, agrupadas por cantón desde la '
        'misma tabla que usa el atlas (atlas/datos/inec_2022.json). Generado por '
        'scripts/generar_datos_inec_2022.py — no editar a mano.')
for nombre, datos in (('d-inec-poblacion', pob), ('d-inec-social', social), ('d-inec-empleo', empleo)):
    (RAIZ / 'data/base' / (nombre + '.json')).write_text(json.dumps(
        {'fuente': src['fuente'], 'nota': NOTA, 'fecha_fuente': src['fecha'], 'por_canton': datos},
        ensure_ascii=False), encoding='utf-8')
    print(nombre, len(datos), 'cantones')
