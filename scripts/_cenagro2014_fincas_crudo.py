#!/usr/bin/env python3
"""Convierte el Cuadro 44 del VI Censo Nacional Agropecuario 2014 (INEC) al bruto
scripts/_cenagro2014_fincas_bruto.json. El .xlsx original se baja del paquete
"VI Censo Nacional Agropecuario RESULTADOS GENERALES" del catálogo de microdatos de la
FAO (https://microdata.fao.org/index.php/catalog/1598), carpeta Tables/. Solo se guarda
lo extraído (provincia, cantón, total de fincas), no el .xlsx.

Uso: python3 scripts/_cenagro2014_fincas_crudo.py <ruta al C 44 .xlsx>"""
import json, pathlib, sys
import openpyxl

PROVINCIAS = {'San José', 'Alajuela', 'Cartago', 'Heredia', 'Guanacaste', 'Puntarenas', 'Limón'}

ruta = pathlib.Path(sys.argv[1])
ws = openpyxl.load_workbook(ruta, data_only=True)['Cuadro 44']
filas = list(ws.iter_rows(min_row=1, max_row=400, values_only=True))


def nombre_y_total(fila):
    """Devuelve (nombre, total de fincas) si la fila es de datos, si no (None, None)."""
    vals = [v for v in fila if v is not None]
    if len(vals) < 2 or not isinstance(vals[0], str):
        return None, None
    if not isinstance(vals[1], (int, float)):
        return None, None
    return ' '.join(vals[0].split()), int(vals[1])


def vacia(i):
    return i < 0 or i >= len(filas) or not any(v is not None for v in filas[i])


# En el cuadro, cada encabezado de provincia va entre filas en blanco; el primer cantón
# de la provincia queda pegado al cantón siguiente. Así se distingue "San José" provincia
# de "San José" cantón.
salida, provincia, nacional = [], None, None
for i, fila in enumerate(filas):
    nombre, total = nombre_y_total(fila)
    if nombre is None:
        continue
    if nombre == 'Costa Rica':
        nacional = total
        continue
    if nombre in PROVINCIAS and vacia(i - 1) and vacia(i + 1):
        provincia = nombre
        continue
    salida.append({'prov': provincia, 'canton': nombre, 'fincas': total})

bruto = {'fuente': 'INEC. VI Censo Nacional Agropecuario, 2014. Cuadro 44.',
         'nacional': nacional, 'filas': salida}
destino = pathlib.Path(__file__).resolve().parent / '_cenagro2014_fincas_bruto.json'
destino.write_text(json.dumps(bruto, ensure_ascii=False, indent=1), encoding='utf-8')
print(f'{len(salida)} cantones, total nacional {nacional}. Escrito {destino.name}')
