#!/usr/bin/env python3
"""Descarga el histórico de permisos del CFIA (APC) y arma las series cantonal y distrital.

Fuente: estadísticas APC del CFIA (https://cfia.or.cr/site/estadisticas-e-informes-tecnicos/estadisticas-apc/),
un Excel por año con el detalle de cada permiso: cantón, distrito, fecha, tipo de
obra, clasificación, niveles y área en m².

Verificado: sumar la columna Area del Excel de 2025 por cantón reproduce
exactamente los m² ya publicados por el CFIA en su lámina 2026 (ej. San José
533 880 m², Escazú 253 329 m²) -- no es un cálculo propio, es la misma fuente
desagregada.

Escribe dos CSV con las mismas columnas, uno por nivel territorial:
  observa/datos/fuentes/cfia_cantonal.csv   codigo de 3 dígitos (84 cantones)
  observa/datos/fuentes/cfia_distrital.csv  codigo de 5 dígitos (494 distritos)

Columnas: codigo,nombre,periodo,m2_total,m2_habitacional,m2_interes_social,
m2_nuevo,m2_habitacional_nuevo,m2_habitacional_casa,m2_habitacional_apartamento,
m2_agroindustrial,m2_comercial,m2_deportivo,m2_industrial,m2_institucional,
m2_obras_complementarias,m2_religioso,m2_salud,m2_sanitario,m2_turistico,
m2_urbanistico,m2_otros_obra,proyectos,proyectos_con_niveles,niveles_suma

m2_habitacional_nuevo es la intersección (vivienda Y obra nueva): es el universo
comparable con el cuadro de "construcción residencial" del Compendio del MIVAH/INEC,
que tampoco cuenta remodelación ni ampliación. Sirve para el indicador fuga_constructiva.

m2_<obra> desglosa m2_total por el tipo de obra que declara el CFIA (columna "Obra":
habitacional, comercial, industrial, institucional, etc. -- 12 categorías estables
más "m2_otros_obra" para cualquier categoría rara/nueva, sin inventarle columna
propia). m2_habitacional_casa y m2_habitacional_apartamento desglosan, dentro de
HABITACIONAL, cuánto es casa/cabaña unifamiliar vs. apartamento/condominio (columna
"SubObra"); lo que no calza con ninguna de las dos bolsas no se fuerza a ninguna, así
que las dos no necesariamente suman m2_habitacional exacto.

Tres decisiones que conviene conocer:

1. NIVELES. La columna Niveles no es el número de pisos de cada fila: es un peso
   que reparte el proyecto entre sus filas, de modo que la SUMA de Niveles sobre
   las filas de un proyecto da sus pisos. Verificado en 2025: de 35 683
   proyectos, 35 669 suman un entero exacto. Los que suman 0 son proyectos donde
   el dato no se registró (8 002 en 2025) y quedan fuera del promedio.

2. VIVIENDA DE INTERÉS SOCIAL. NO se usa la columna Exonerado, aunque parezca lo
   obvio: la exoneración también cubre escuelas (67% exoneradas), puentes (77%),
   clínicas (59%) y carreteras (21%), así que contarla como vivienda social
   mezclaría obra pública con vivienda. El marcador real es la SubObra
   "CASA INTERÉS SOCIAL-EXONERADA", que está exonerada en el 100% de sus filas.

3. UN PROYECTO, UN DISTRITO. Un proyecto puede traer filas en más de un distrito.
   Para los conteos por proyecto (pisos) se le asigna el distrito donde tiene más
   área. Los m² sí se suman donde cada fila dice.
"""
import csv
import json
import unicodedata
import urllib.request
from collections import defaultdict
from pathlib import Path

import openpyxl

RAIZ = Path(__file__).resolve().parent.parent
CANTONES_GEOJSON = RAIZ / "data" / "cantones.geojson"
DISTRITOS_GEOJSON = RAIZ / "data" / "distritos.geojson"
FUENTES = RAIZ / "observa" / "datos" / "fuentes"
CACHE = RAIZ / ".cache" / "cfia_apc"

# MANTENIMIENTO ANUAL (lo único que este script no se actualiza solo): cuando el
# CFIA publique el Excel del año cerrado (normalmente a mitad del año siguiente,
# en /estadisticas-e-informes-tecnicos/estadisticas-apc/), sumarlo a
# ANIOS_COMPLETOS y apuntar URL_PARCIAL/PERIODO_PARCIAL al archivo parcial del
# año nuevo. Mientras tanto, correrlo sin tocar nada es seguro: el workflow
# mensual (.github/workflows/actualizar_observa.yml) solo vuelve a traer el
# archivo parcial vigente, que el CFIA sí actualiza cada mes con el mismo nombre.
ANIOS_COMPLETOS = list(range(2014, 2026))
URL_ANIO = "https://cfia.or.cr/site/wp-content/uploads/2026/08/{anio}.xlsx"
URL_PARCIAL = "https://cfia.or.cr/site/wp-content/uploads/2026/11/2026Ene-Oct.xlsx"
PERIODO_PARCIAL = "2026 (parcial, ene-oct)"

# El CFIA usa nombres más cortos que el nombre oficial de data/cantones.geojson.
ALIAS_CANTON = {
    "LEON CORTES": "LEON CORTES CASTRO",
}

# Nombres de distrito que el CFIA escribe distinto a data/distritos.geojson.
# Clave: (cantón ya normalizado y aliaseado, distrito del CFIA) -> distrito del geojson.
# Los dos últimos son cantones nuevos: el CFIA todavía archiva Puerto Jiménez bajo
# Golfito y Monteverde bajo Puntarenas, así que además cambian de cantón.
ALIAS_DISTRITO = {
    ("CARTAGO", "GUADALUPE (ARENILLA)"): ("CARTAGO", "GUADALUPE O ARENILLA"),
    ("CARTAGO", "AGUACALIENTE (SAN FRANCISCO)"): ("CARTAGO", "AGUACALIENTE O SAN FRANCISCO"),
    ("EL GUARCO", "TEJAR"): ("EL GUARCO", "EL TEJAR"),
    ("MORAVIA", "TRINIDAD"): ("MORAVIA", "LA TRINIDAD"),
    ("PALMARES", "GRANJA"): ("PALMARES", "LA GRANJA"),
    ("PEREZ ZELEDON", "GENERAL"): ("PEREZ ZELEDON", "EL GENERAL"),
    ("UPALA", "SAN JOSE (PIZOTE)"): ("UPALA", "SAN JOSE O PIZOTE"),
    ("JIMENEZ", "PEJIBAYE"): ("JIMENEZ", "PEJIVALLE"),
    ("HEREDIA", "VARABLANCA"): ("HEREDIA", "VARA BLANCA"),
    ("ZARCERO", "TAPEZCO"): ("ZARCERO", "TAPESCO"),
    ("LIMON", "VALLE DE LA ESTRELLA"): ("LIMON", "VALLE LA ESTRELLA"),
    ("NICOYA", "MANSION"): ("NICOYA", "LA MANSION"),
    ("GOLFITO", "PUERTO JIMENEZ"): ("PUERTO JIMENEZ", "PUERTO JIMENEZ"),
    ("PUNTARENAS", "MONTE VERDE"): ("MONTEVERDE", "MONTEVERDE"),
    ("GRECIA", "RIO CUARTO"): ("RIO CUARTO", "RIO CUARTO"),
}

# GEOGRAFÍA CONSTANTE. Los tres últimos alias mueven territorio de un cantón a
# otro, y eso es a propósito: Río Cuarto, Puerto Jiménez y Monteverde eran
# distritos de Grecia, Golfito y Puntarenas hasta que se convirtieron en cantones
# propios, y el CFIA los siguió archivando bajo el cantón viejo durante años.
# Toda la serie se arma sobre la geografía de HOY (la de data/distritos.geojson),
# que es lo que hace cualquier oficina de estadística cuando cambian los límites:
# si no, Grecia de 2014 incluiría territorio que hoy no es Grecia y la serie no
# sería comparable consigo misma, y Río Cuarto aparecería sin construcción alguna
# antes de 2018, lo cual es falso. El costo de esta decisión es que los totales
# por cantón de los años viejos no coinciden con lo que el CFIA publicó entonces.

SUBOBRA_INTERES_SOCIAL = "CASA INTERES SOCIAL-EXONERADA"
CLASIFICACION_NUEVA = "NUEVO"

# Categorías conocidas de la columna "Obra" (verificadas en los Excel de 2014, 2018,
# 2020, 2024 y 2025 -- estables salvo por una categoría nueva en 2025, "OTROS
# SERVICIOS PROFESIONALES", que cae en "otros_obra" para no inventarle una columna
# propia a algo visto una sola vez). slug -> nombre normalizado tal como aparece
# en el Excel.
CATEGORIAS_OBRA = {
    "agroindustrial": "AGROINDUSTRIAL",
    "comercial": "COMERCIAL",
    "deportivo": "DEPORTIVO",
    "habitacional": "HABITACIONAL",
    "industrial": "INDUSTRIAL",
    "institucional": "INSTITUCIONAL",
    "obras_complementarias": "OBRAS COMPLEMENTARIAS",
    "religioso": "RELIGIOSO",
    "salud": "SALUD",
    "sanitario": "SANITARIO",
    "turistico": "TURISTICO",
    "urbanistico": "URBANISTICO",
}

# Dentro de HABITACIONAL, qué subobra es "casa" (unifamiliar en lote propio) y cuál es
# "apartamento" (vivienda en edificio/condominio). Lo que no calza con ninguno de los
# dos (subobras raras, sin dato) no se fuerza a ninguna de las dos bolsas.
SUBOBRA_CASA = {"CASA", SUBOBRA_INTERES_SOCIAL, "CABANA"}
SUBOBRA_APARTAMENTO = {"APARTAMENTO", "APARTAMENTO UNIFAMILIAR", "CONDOMINIO",
                        "TRANSFORMACION A CONDOMINIO"}


def normalizar(s):
    s = " ".join(str(s).strip().upper().split())  # colapsa espacios dobles ("La  Amistad")
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def cargar_cantones():
    datos = json.loads(CANTONES_GEOJSON.read_text(encoding="utf-8"))
    return {normalizar(f["properties"]["k"]): (f["properties"]["c"], f["properties"]["k"])
            for f in datos["features"]}


def cargar_distritos():
    datos = json.loads(DISTRITOS_GEOJSON.read_text(encoding="utf-8"))
    return {(normalizar(f["properties"]["k"]), normalizar(f["properties"]["d"])):
            (f["properties"]["c"], f"{f['properties']['d']}, {f['properties']['k']}")
            for f in datos["features"]}


def descargar(url, destino):
    if destino.exists():
        return destino
    destino.parent.mkdir(parents=True, exist_ok=True)
    print(f"Descargando {url} ...")
    # Sin un User-Agent de navegador, el servidor del CFIA responde 406 Not
    # Acceptable al User-Agent por defecto de Python (visto primero corriendo esto
    # en GitHub Actions).
    req = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                      "(KHTML, like Gecko) Chrome/120.0 Safari/537.36",
    })
    with urllib.request.urlopen(req) as resp, open(destino, "wb") as fh:
        fh.write(resp.read())
    return destino


class Acumulador:
    """Suma las métricas de una zona (cantón o distrito) en un periodo."""

    def __init__(self):
        self.m2_total = 0.0
        self.m2_habitacional = 0.0
        self.m2_interes_social = 0.0
        self.m2_nuevo = 0.0
        self.m2_habitacional_nuevo = 0.0
        self.m2_habitacional_casa = 0.0
        self.m2_habitacional_apartamento = 0.0
        self.area_por_obra = defaultdict(float)
        self.m2_otros_obra = 0.0

    def sumar(self, area, obra, subobra, clasificacion):
        self.m2_total += area
        es_habitacional = obra == "HABITACIONAL"
        es_nuevo = clasificacion == CLASIFICACION_NUEVA
        if es_habitacional:
            self.m2_habitacional += area
            if subobra in SUBOBRA_CASA:
                self.m2_habitacional_casa += area
            elif subobra in SUBOBRA_APARTAMENTO:
                self.m2_habitacional_apartamento += area
        if subobra == SUBOBRA_INTERES_SOCIAL:
            self.m2_interes_social += area
        if es_nuevo:
            self.m2_nuevo += area
        if es_habitacional and es_nuevo:
            # Vivienda nueva (no remodelación/ampliación): es el mismo universo que mide
            # el INEC en su cuadro de "construcción residencial" del Compendio del MIVAH,
            # así que es la cifra comparable para el indicador fuga_constructiva.
            self.m2_habitacional_nuevo += area
        if obra in CATEGORIAS_OBRA.values():
            self.area_por_obra[obra] += area
        else:
            # Categoría nueva/rara no vista en la verificación -- se cuenta, no se
            # descarta, pero sin inventarle una columna propia.
            self.m2_otros_obra += area


def procesar(ruta_xlsx, periodo, cantones, distritos, acum, proyectos, sin_calzar):
    """Lee un Excel y acumula en acum[(nivel, codigo, periodo)] y proyectos[(pid, periodo)]."""
    wb = openpyxl.load_workbook(ruta_xlsx, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    filas = ws.iter_rows(values_only=True)
    idx = {c: i for i, c in enumerate(next(filas))}

    for fila in filas:
        area = float(fila[idx["Area"]] or 0)
        cant_raw = normalizar(fila[idx["Canton"]])
        cant = ALIAS_CANTON.get(cant_raw, cant_raw)
        dist = normalizar(fila[idx["Distrito"]])
        cant, dist = ALIAS_DISTRITO.get((cant, dist), (cant, dist))

        obra = normalizar(fila[idx["Obra"]])
        subobra = normalizar(fila[idx["SubObra"]])
        clasificacion = normalizar(fila[idx["Clasificacion"]])

        if cant in cantones:
            codigo_c = cantones[cant][0]
            acum[("canton", codigo_c, periodo)].sumar(area, obra, subobra, clasificacion)
        else:
            sin_calzar[("canton", cant, "")] += area
            codigo_c = None

        codigo_d = distritos.get((cant, dist), (None,))[0]
        if codigo_d is not None:
            acum[("distrito", codigo_d, periodo)].sumar(area, obra, subobra, clasificacion)
        else:
            sin_calzar[("distrito", cant, dist)] += area

        # Para los pisos: se acumula por proyecto y se recuerda dónde tiene más área.
        # El archivo de 2019 llama "Pisos" a la misma columna que el resto llama
        # "Niveles"; se verificó que el contenido es idéntico (el mismo peso que
        # suma los pisos del proyecto: 32 637 de 32 661 proyectos suman entero).
        col_niveles = "Niveles" if "Niveles" in idx else "Pisos"
        pid = fila[idx["Proyecto"]]
        p = proyectos[(pid, periodo)]
        p["niveles"] += float(fila[idx[col_niveles]] or 0)
        if codigo_c is not None:
            p["area_canton"][codigo_c] += area
        if codigo_d is not None:
            p["area_distrito"][codigo_d] += area
    wb.close()


def main():
    cantones = cargar_cantones()
    distritos = cargar_distritos()

    acum = defaultdict(Acumulador)
    proyectos = defaultdict(lambda: {"niveles": 0.0,
                                     "area_canton": defaultdict(float),
                                     "area_distrito": defaultdict(float)})
    sin_calzar = defaultdict(float)

    tareas = [(descargar(URL_ANIO.format(anio=a), CACHE / f"{a}.xlsx"), str(a)) for a in ANIOS_COMPLETOS]
    tareas.append((descargar(URL_PARCIAL, CACHE / "2026-parcial.xlsx"), PERIODO_PARCIAL))

    for ruta, periodo in tareas:
        procesar(ruta, periodo, cantones, distritos, acum, proyectos, sin_calzar)
        print(f"{periodo}: listo")

    # Pisos: cada proyecto cuenta una vez, en la zona donde tiene más área.
    pisos = defaultdict(lambda: {"proyectos": 0, "con_niveles": 0, "suma": 0.0})
    for (pid, periodo), p in proyectos.items():
        niveles = p["niveles"]
        for nivel, areas in (("canton", p["area_canton"]), ("distrito", p["area_distrito"])):
            if not areas:
                continue
            codigo = max(areas.items(), key=lambda x: x[1])[0]
            d = pisos[(nivel, codigo, periodo)]
            d["proyectos"] += 1
            if niveles > 0:
                d["con_niveles"] += 1
                d["suma"] += niveles

    nombres = {("canton", c): n for c, n in cantones.values()}
    nombres.update({("distrito", c): n for c, n in distritos.values()})

    for nivel, archivo in (("canton", "cfia_cantonal.csv"), ("distrito", "cfia_distrital.csv")):
        filas = []
        for (lv, codigo, periodo), a in acum.items():
            if lv != nivel:
                continue
            p = pisos[(nivel, codigo, periodo)]
            filas.append({
                "codigo": codigo,
                "nombre": nombres[(nivel, codigo)],
                "periodo": periodo,
                "m2_total": round(a.m2_total, 1),
                "m2_habitacional": round(a.m2_habitacional, 1),
                "m2_interes_social": round(a.m2_interes_social, 1),
                "m2_nuevo": round(a.m2_nuevo, 1),
                "m2_habitacional_nuevo": round(a.m2_habitacional_nuevo, 1),
                "m2_habitacional_casa": round(a.m2_habitacional_casa, 1),
                "m2_habitacional_apartamento": round(a.m2_habitacional_apartamento, 1),
                **{f"m2_{slug}": round(a.area_por_obra.get(nombre, 0.0), 1)
                   for slug, nombre in CATEGORIAS_OBRA.items() if slug != "habitacional"},
                "m2_otros_obra": round(a.m2_otros_obra, 1),
                "proyectos": p["proyectos"],
                "proyectos_con_niveles": p["con_niveles"],
                "niveles_suma": round(p["suma"], 2),
            })
        filas.sort(key=lambda f: (f["periodo"], f["codigo"]))
        destino = FUENTES / archivo
        destino.parent.mkdir(parents=True, exist_ok=True)
        with destino.open("w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=list(filas[0].keys()))
            w.writeheader()
            w.writerows(filas)
        zonas = len({f["codigo"] for f in filas})
        print(f"\n{archivo}: {len(filas)} filas, {zonas} {nivel}es distintos")

    if sin_calzar:
        total = sum(a.m2_total for (lv, _, _), a in acum.items() if lv == "canton")
        print(f"\nSin calzar ({sum(sin_calzar.values()):,.0f} m2 de {total:,.0f}):")
        for (nivel, a, b), area in sorted(sin_calzar.items(), key=lambda x: -x[1]):
            print(f"  [{nivel}] {a} / {b}: {area:,.0f} m2")


if __name__ == "__main__":
    main()
