#!/usr/bin/env python3
"""DAE-010.1/010.2: superficie agrícola mapeada por cantón, a partir de la capa nacional
de Cultivos 1:5 mil del IGN (WFS cultivos2017_5k, SNIT). Cada polígono de la capa trae su
propia área (km², campo 'area'); como el geoservicio no tiene un campo de cantón, se
asignó cada polígono al cantón cuya geometría oficial (data/cantones.geojson) contiene el
centroide del polígono (punto-en-polígono), consultando el WFS recortado al bbox de cada
cantón para no traer la capa nacional completa (70 824 polígonos). Cálculo hecho en vivo
el 2026-12-13 vía el navegador conectado (sandbox no tiene salida a geos.snitcr.go.cr);
el resultado ya agregado por cantón vive en atlas/datos/cultivos_por_canton_2026.json."""
import json, pathlib

RAIZ = pathlib.Path(__file__).resolve().parent.parent
crudo = json.loads((RAIZ / 'atlas/datos/cultivos_por_canton_2026.json').read_text(encoding='utf-8'))['por_canton']

por_canton = {}
for cod, d in crudo.items():
    area_ha = round(d['area_km2'] * 100, 1)
    filas = [{
        'tipo': 'Cultivos (IGN 1:5 mil)',
        'parcelas': d['parcelas'],
        'area_ha': area_ha,
    }]
    resumen = [
        {'t': 'Superficie bajo cultivo mapeada (ha)', 'v': area_ha},
        {'t': 'Parcelas de cultivo identificadas', 'v': d['parcelas']},
    ]
    por_canton[cod] = {'filas': filas, 'resumen': resumen}

salida = {
    'fuente': 'Instituto Geográfico Nacional (IGN) / SNIT — capa nacional Cultivos 1:5 mil (cultivos2017_5k), geoservicio WFS',
    'fecha_fuente': '2019-11-16',
    'generado': '2026-12-13',
    'por_canton': por_canton,
}
(RAIZ / 'data/base/d-cultivos.json').write_text(
    json.dumps(salida, ensure_ascii=False, indent=1), encoding='utf-8')
print('d-cultivos.json: %d cantones' % len(por_canton))
for cod in ('503', '101', '210'):
    print(cod, json.dumps(por_canton.get(cod), ensure_ascii=False))
