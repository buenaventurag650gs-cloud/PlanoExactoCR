#!/usr/bin/env python3
"""Índice de Desarrollo Humano (IDH) cantonal, para el DAE-002.5 (eje Social). Fuente:
PNUD / SINIRUBE, "Atlas de Desarrollo Humano Cantonal Costa Rica 2026"
(https://www.undp.org/es/costa-rica/atlas-de-desarrollo-humano-cantonal-costa-rica-2026),
PDF atlas_2026_digital_f.pdf, Gráfico 6 "Ordenamiento de los cantones según el IDH, 2024"
(año de corte 2024, el más reciente que usa esta edición). Es una tabla fija: el PNUD la
actualiza con una edición nueva del Atlas cada uno o dos años, así que esto hay que volver
a copiar a mano cuando salga la próxima edición (no hay una base de datos pública con API;
el PNUD publica planillas .xlsx en Google Drive sin acceso directo por HTTP, por eso se
transcribió la tabla del informe en PDF en vez de generarla desde un archivo)."""
import json, unicodedata, pathlib, datetime

def clave(s):
    s = unicodedata.normalize('NFD', str(s)); s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return ' '.join(s.upper().split())

RAIZ = pathlib.Path(__file__).resolve().parent.parent

# (posición en el ordenamiento nacional, cantón, IDH 2024), tal como aparece en el Gráfico 6.
TABLA = [
 (1,'Escazú',0.914),(2,'Belén',0.909),(3,'Santa Ana',0.907),(4,'San Isidro',0.894),
 (5,'Montes de Oca',0.892),(6,'San Pablo',0.890),(7,'Santo Domingo',0.880),(8,'San Rafael',0.877),
 (9,'Heredia',0.870),(10,'Curridabat',0.869),(11,'Atenas',0.867),(12,'Moravia',0.867),
 (13,'La Unión',0.864),(14,'Mora',0.858),(15,'Vázquez de Coronado',0.848),(16,'Cartago',0.847),
 (17,'Barva',0.845),(18,'Flores',0.841),(19,'Alvarado',0.841),(20,'Santa Bárbara',0.834),
 (21,'Alajuela',0.834),(22,'Grecia',0.827),(23,'El Guarco',0.823),(24,'Paraíso',0.821),
 (25,'Puerto Jiménez',0.819),(26,'San José',0.815),(27,'Zarcero',0.813),(28,'Oreamuno',0.811),
 (29,'San Ramón',0.810),(30,'Palmares',0.810),(31,'Goicoechea',0.810),(32,'Tibás',0.809),
 (33,'San Carlos',0.807),(34,'Tilarán',0.806),(35,'Turrubares',0.805),(36,'Turrialba',0.803),
 (37,'Puriscal',0.801),(38,'Desamparados',0.800),(39,'Poás',0.798),(40,'Orotina',0.797),
 (41,'Aserrí',0.795),(42,'Naranjo',0.794),(43,'Monteverde',0.794),(44,'Liberia',0.791),
 (45,'Esparza',0.789),(46,'Abangares',0.783),(47,'Sarchí',0.776),(48,'Puntarenas',0.774),
 (49,'Nicoya',0.773),(50,'Golfito',0.772),(51,'Río Cuarto',0.770),(52,'Pérez Zeledón',0.770),
 (53,'Jiménez',0.769),(54,'León Cortés',0.767),(55,'Acosta',0.762),(56,'Hojancha',0.759),
 (57,'Alajuelita',0.758),(58,'Dota',0.756),(59,'Siquirres',0.756),(60,'Tarrazú',0.755),
 (61,'San Mateo',0.754),(62,'Montes de Oro',0.754),(63,'Pococí',0.754),(64,'Parrita',0.753),
 (65,'Carrillo',0.753),(66,'Santa Cruz',0.752),(67,'Cañas',0.748),(68,'Bagaces',0.745),
 (69,'Quepos',0.745),(70,'Garabito',0.743),(71,'Upala',0.732),(72,'Sarapiquí',0.728),
 (73,'Talamanca',0.725),(74,'Limón',0.725),(75,'Osa',0.721),(76,'Nandayure',0.717),
 (77,'Guatuso',0.715),(78,'Corredores',0.715),(79,'Coto Brus',0.712),(80,'Guácimo',0.710),
 (81,'La Cruz',0.692),(82,'Los Chiles',0.686),(83,'Matina',0.661),(84,'Buenos Aires',0.627),
]

cant = json.loads((RAIZ / 'data/base/cantones.json').read_text(encoding='utf-8'))['cantones']
por_clave = {clave(c['nombre']): c for c in cant}
ALIAS = {'LEON CORTES': 'LEON CORTES CASTRO'}

def dec(n):
    return ('%.3f' % n).replace('.', ',')

por_canton, sin = {}, []
for pos, nombre, idh in TABLA:
    k = clave(nombre)
    c = por_clave.get(k) or por_clave.get(ALIAS.get(k, ''))
    if not c:
        sin.append(nombre)
        continue
    por_canton[c['cod']] = {
        'filas': [
            {'t': 'Índice de Desarrollo Humano (IDH), 2024', 'n': idh},
            {'t': 'Posición entre los 84 cantones (1 = más alto)', 'n': pos},
        ],
        'resumen': [
            {'t': 'Índice de Desarrollo Humano cantonal', 'v': dec(idh)},
            {'t': 'posición en el país (de 84 cantones)', 'v': pos},
        ],
    }

if sin:
    raise SystemExit('cantones del Atlas PNUD sin cédula en cantones.json: %s' % sin)
if len(por_canton) != 84:
    raise SystemExit('se esperaban 84 cantones, se armaron %d' % len(por_canton))

salida = {
    'fuente': 'PNUD / SINIRUBE — Atlas de Desarrollo Humano Cantonal Costa Rica 2026',
    'nota': ('Índice de Desarrollo Humano (IDH) cantonal, año de corte 2024 (el que usa la '
             'edición 2026 del Atlas, la más reciente disponible). El IDH combina salud '
             '(esperanza de vida), educación (escolaridad) e ingreso; el Atlas lo calcula con '
             'registros administrativos, no con una encuesta aparte. Esta tabla se transcribió '
             'a mano del informe en PDF del Atlas (el PNUD solo publica las bases de datos como '
             'planillas .xlsx en una carpeta de Google Drive, sin un enlace de descarga directo '
             'que esta aplicación pueda leer); hay que repetir la transcripción cuando el PNUD '
             'saque la próxima edición. El IDH no mide todo: un cantón con IDH alto puede tener '
             'zonas con carencias serias, y viceversa — el dato es cantonal, no por distrito.'),
    'fecha_fuente': '2026',
    'por_canton': por_canton,
}
(RAIZ / 'data/base/d-idh-pnud.json').write_text(json.dumps(salida, ensure_ascii=False), encoding='utf-8')
print('%d cantones con IDH 2024' % len(por_canton))
print(json.dumps(por_canton.get('503'), ensure_ascii=False, indent=1))
