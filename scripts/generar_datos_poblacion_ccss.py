#!/usr/bin/env python3
"""Arma, por cantón, la población adscrita de la CCSS (Dashboard Población Adscrita) para
la base compartida. Entrada: ccss_poblacion_adscrita.json (se pasa la ruta como argumento;
no se guarda en el repositorio por su tamaño). Salida: data/base/d-poblacion-ccss.json y
data/base/d-edad-ccss.json.

Decisiones de limpieza (para que sean rastreables):
 - La provincia viene a veces en minúscula ('heredia', 'san José'). Esas filas NO son
   duplicados: tienen cifras distintas (otro sector EBAIS del mismo distrito), así que se
   SUMAN por (año, cantón, distrito), que es lo que dice la nota del propio archivo.
 - Los grupos de edad pueden diferir del total hasta en 5 personas por redondeo de la fuente;
   se respeta el total de la fuente y los porcentajes se calculan sobre la suma de los grupos."""
import json, sys, unicodedata, collections, datetime

def clave(s):
    s = unicodedata.normalize('NFD', str(s)); s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return ' '.join(s.upper().split())

def miles(n):
    return f'{int(round(n)):,}'.replace(',', ' ')

ruta = sys.argv[1]
src = json.load(open(ruta, encoding='utf-8'))
cant = {clave(c['nombre']): c for c in json.load(open('data/base/cantones.json', encoding='utf-8'))['cantones']}
GR = [k for k in src['registros'][0] if k.startswith('g')]
ETQ = {'g0_4': '0 a 4', 'g5_9': '5 a 9', 'g10_14': '10 a 14', 'g15_19': '15 a 19', 'g20_24': '20 a 24', 'g25_29': '25 a 29',
       'g30_34': '30 a 34', 'g35_39': '35 a 39', 'g40_44': '40 a 44', 'g45_49': '45 a 49', 'g50_54': '50 a 54', 'g55_59': '55 a 59',
       'g60_64': '60 a 64', 'g65_69': '65 a 69', 'g70_74': '70 a 74', 'g75_79': '75 a 79', 'g80_84': '80 a 84', 'g85_89': '85 a 89', 'g90_mas': '90 y más'}

agg = collections.defaultdict(lambda: collections.defaultdict(float))   # (cod,distrito,anio) -> campo -> suma
sin = set()
for x in src['registros']:
    c = cant.get(clave(x['canton']))
    if not c: sin.add(x['canton']); continue
    k = (c['cod'], x['distrito'].strip(), x['anio'])
    for f in ['pob_total'] + GR: agg[k][f] += x[f]
if sin: sys.exit('cantones sin cédula: %s' % sorted(sin))

ANIOS = [2019, 2022, 2026, 2030, 2040, 2050]
BASE, FIN = 2019, 2026
dist = collections.defaultdict(set)
for (cod, d, a) in agg: dist[cod].add(d)

pob, edad = {}, {}
for cod in sorted(dist):
    filas = []; tot = collections.defaultdict(float)
    for d in sorted(dist[cod]):
        fila = {'d': d}
        for a in ANIOS:
            v = agg[(cod, d, a)]['pob_total']; fila['y%d' % a] = miles(v); tot[a] += v
        v0, v1 = agg[(cod, d, BASE)]['pob_total'], agg[(cod, d, FIN)]['pob_total']
        fila['cr'] = ('%.2f' % (((v1 / v0) ** (1 / (FIN - BASE)) - 1) * 100)).replace('.', ',') if v0 > 0 else '—'
        filas.append(fila)
    filas.sort(key=lambda f: -int(f['y2026'].replace(' ', '')))
    t0, t1 = tot[BASE], tot[FIN]
    filas.append({'d': 'Total del cantón', **{'y%d' % a: miles(tot[a]) for a in ANIOS},
                  'cr': ('%.2f' % (((t1 / t0) ** (1 / (FIN - BASE)) - 1) * 100)).replace('.', ',')})
    pob[cod] = {'filas': filas, 'resumen': [
        {'t': 'habitantes adscritos en %d' % FIN, 'v': miles(t1)},
        {'t': 'crecimiento anual %d–%d (%%)' % (BASE, FIN), 'v': filas[-1]['cr']},
        {'t': 'distritos', 'v': len(dist[cod])},
        {'t': 'población proyectada a 2030', 'v': miles(tot[2030])},
        {'t': 'población proyectada a 2040', 'v': miles(tot[2040])},
        {'t': 'población proyectada a 2050', 'v': miles(tot[2050])}]}
    # estructura por edad del año FIN, sumando distritos
    g = collections.defaultdict(float)
    for d in dist[cod]:
        for f in GR: g[f] += agg[(cod, d, FIN)][f]
    s = sum(g.values())
    rows = [{'g': ETQ[f], 'n': miles(g[f]), 'p': ('%.1f' % (g[f] / s * 100)).replace('.', ',') + ' %'} for f in GR]
    menos15 = sum(g[f] for f in ('g0_4', 'g5_9', 'g10_14')); mas65 = sum(g[f] for f in ('g65_69', 'g70_74', 'g75_79', 'g80_84', 'g85_89', 'g90_mas'))
    pc = lambda v: ('%.1f' % (v / s * 100)).replace('.', ',') + ' %'
    edad[cod] = {'filas': rows, 'resumen': [
        {'t': 'menores de 15 años', 'v': pc(menos15)}, {'t': 'de 15 a 64 años', 'v': pc(s - menos15 - mas65)}, {'t': '65 años y más', 'v': pc(mas65)}]}

hoy = datetime.date.today().isoformat()
meta = {'fuente': src['fuente'], 'nota_fuente': src['nota'], 'generado': hoy, 'anio_serie': [min(src['anios']), max(src['anios'])]}
json.dump({**meta, 'por_canton': pob}, open('data/base/d-poblacion-ccss.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
json.dump({**meta, 'por_canton': edad}, open('data/base/d-edad-ccss.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(pob), 'cantones;', sum(len(v['filas']) for v in pob.values()) - len(pob), 'distritos')
