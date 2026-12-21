#!/usr/bin/env python3
"""Cantidad de fincas agropecuarias por cantón, para el DAE-010.4 (eje Económico,
tenencia de la tierra y mercado del suelo). Entrada: scripts/_cenagro2014_fincas_bruto.json,
armado por scripts/_cenagro2014_fincas_crudo.py a partir del Cuadro 44 del VI Censo
Nacional Agropecuario 2014 del INEC ("Total de fincas por sexo de las personas
productoras, según provincia y cantón"), que es el único cuadro publicado del Cenagro con
desglose cantonal.

Dos avisos que viajan con el dato y se imprimen junto a la tabla:
1. El universo son fincas AGROPECUARIAS (unidades de producción agrícola, pecuaria o
   forestal), no todo predio del cantón: no cuenta lotes urbanos, residenciales ni
   comerciales. En cantones urbanos el número es muy bajo por eso, no porque haya pocas
   propiedades.
2. El Cuadro 44 clasifica por sexo de la persona productora, así que su total nacional
   (80.972) es menor que el total de fincas que reporta el Censo, porque las fincas a
   nombre de personas jurídicas no tienen sexo que reportar. Es un piso, no el total.

Río Cuarto, Monteverde y Puerto Jiménez no existían como cantones en 2014 (se crearon en
2017, 2021 y 2022), así que no tienen fila: quedan fuera del archivo a propósito."""
import json, unicodedata, pathlib

RAIZ = pathlib.Path(__file__).resolve().parent.parent


def clave(s):
    s = unicodedata.normalize('NFD', str(s))
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return ' '.join(s.upper().split())


# Nombres que cambiaron por ley después del Censo 2014: la Ley 9388 (2016) renombró
# Aguirre a Quepos y cantones.json guarda "Sarchí", el nombre de uso del cantón que la
# ley llama Valverde Vega.
RENOMBRADOS = {'VALVERDE VEGA': 'SARCHI', 'AGUIRRE': 'QUEPOS'}

bruto = json.loads((RAIZ / 'scripts/_cenagro2014_fincas_bruto.json').read_text(encoding='utf-8'))
cantones = json.loads((RAIZ / 'data/base/cantones.json').read_text(encoding='utf-8'))['cantones']
por_clave = {(c['prov'], clave(c['nombre'])): c for c in cantones}

# Totales por provincia y país, para dar escala a la cifra del cantón.
por_prov, nacional = {}, bruto['nacional']
for f in bruto['filas']:
    por_prov[f['prov']] = por_prov.get(f['prov'], 0) + f['fincas']

por_canton, sin_calzar = {}, []
for f in bruto['filas']:
    k = clave(f['canton'])
    c = por_clave.get((f['prov'], k)) or por_clave.get((f['prov'], RENOMBRADOS.get(k, '')))
    if not c:
        sin_calzar.append(f'{f["prov"]} / {f["canton"]}')
        continue
    n = f['fincas']
    pct_pais = round(n * 100 / nacional, 2) if nacional else 0
    por_canton[c['cod']] = {
        'filas': [
            {'t': 'Fincas en el cantón', 'n': n},
            {'t': f'Total de la provincia de {f["prov"]}', 'n': por_prov[f['prov']]},
            {'t': 'Total del país', 'n': nacional},
        ],
        'resumen': [
            {'t': 'Fincas agropecuarias (Cenagro 2014)', 'v': n},
            {'t': 'Porcentaje de las fincas del país', 'v': pct_pais},
        ],
    }

if sin_calzar:
    raise SystemExit('Cantones del Censo que no calzan con cantones.json: ' + ', '.join(sin_calzar))

salida = {
    'fuente': 'INEC — VI Censo Nacional Agropecuario 2014, Cuadro 44 (total de fincas por '
              'sexo de las personas productoras, según provincia y cantón)',
    'nota': 'Fincas agropecuarias censadas en 2014, no predios del cantón: no incluye lotes '
            'urbanos, residenciales ni comerciales. El Cuadro 44 cuenta las fincas por sexo '
            'de la persona productora, así que las fincas a nombre de personas jurídicas no '
            'entran en el total: la cifra es un piso. Río Cuarto, Monteverde y Puerto Jiménez '
            'no existían como cantones en 2014 y por eso no aparecen.',
    'fecha_fuente': '2014',
    'por_canton': por_canton,
}
destino = RAIZ / 'data/base/d-fincas-cenagro.json'
destino.write_text(json.dumps(salida, ensure_ascii=False, indent=1), encoding='utf-8')
print(f'{len(por_canton)} cantones con dato, total nacional {nacional}. Escrito {destino.name}')
