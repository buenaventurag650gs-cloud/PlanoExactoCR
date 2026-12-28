#!/usr/bin/env python3
"""Calcula los indicadores de OBSERVA por cantón y por distrito.

Salidas:
  observa/datos/indicador_zona.json      84 cantones  (codigo de 3 dígitos)
  observa/datos/indicador_distrito.json  494 distritos (codigo de 5 dígitos)

Indicadores (los cinco primeros salen del CFIA y existen en los dos niveles):

  intencion_construccion     m2 en trámite ante el CFIA.
  participacion_habitacional % del área que es vivienda (obra HABITACIONAL).
  vivienda_interes_social    m2 de casa de interés social.
  participacion_obra_nueva   % del área que es obra nueva, no remodelación ni ampliación.
  densificacion              pisos promedio por proyecto.
  valor_terreno_mercado      mediana de US$/m2 de terreno (ONT). Solo cantón.
  fuga_constructiva          m2 de vivienda nueva en trámite (CFIA) menos m2 de
                             vivienda nueva que el INEC/MIVAH reportó construida ese
                             año. Solo cantón, solo en los años con Compendio MIVAH.
  costo_m2_construccion      valor declarado entre área edificada de vivienda nueva,
                             según el Compendio del MIVAH (fuente: INEC). Solo cantón.
  composicion_comercial      % del área que es obra comercial (columna "Obra" del CFIA).
  composicion_industrial     % del área que es obra industrial.
  composicion_institucional  % del área que es institucional o de salud.
  composicion_otros_usos     % del área en el resto de usos (turístico, agroindustrial,
                             deportivo, religioso, sanitario, urbanístico, obras
                             complementarias y cualquier categoría rara sin bolsa propia).
  participacion_apartamento  % del área habitacional que es apartamento/condominio
                             (el resto es casa), según la columna "SubObra" del CFIA.
  siniestros_viales_distrito       accidentes con víctimas por km² (COSEVI). Solo distrito.
  infracciones_transito_distrito   infracciones de tránsito por año (COSEVI/DGPT). Solo distrito.
  baldios_densidad_distrito        lotes baldíos por distrito, cantón San José (MSJ). Solo distrito.

Entrada (ver observa/datos/fuentes/LEEME.md; nunca se inventa un número):
  cfia_cantonal.csv / cfia_distrital.csv   los arma scripts/actualizar_cfia_apc.py
  valor_terreno_cantonal.csv               lo arma scripts/actualizar_valor_terreno.py
  inec_obras_cantonal.csv                  lo arma scripts/construir_inec_obras.py
                                            (Compendio Estadístico de Vivienda, MIVAH;
                                            años disponibles: 2016-2018 y 2023-2024)
  siniestros_distrital.csv / infracciones_distrital.csv
                                            los arma scripts/descargar_siniestralidad.py

Solo se escriben las filas que SÍ tienen dato. Una zona sin fila en un periodo se
dibuja como "sin dato": nunca como cero, que significaría que no se construyó nada.
"""
import csv
import json
from datetime import date, datetime, timezone
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
FUENTES = RAIZ / "observa" / "datos" / "fuentes"
DATOS = RAIZ / "observa" / "datos"

FUENTE_CFIA = "CFIA — permisos registrados en el APC"
FUENTE_INEC = "INEC — Estadísticas de la Construcción"
FUENTE_ONT = "ONT, Ministerio de Hacienda — referencias de valor de terreno"
FUENTE_CCSS = "CCSS — Dashboard de Población Adscrita (proyección 2019-2050)"
FUENTE_IPCONS = ("INEC — Unidad de Índices de Precios, boletín mensual IPCONS "
                  "(Índices de Precios de la Construcción)")
FUENTE_DEFICIT = "MIVAH — Déficit habitacional por cantón y distrito, Censo 2011 (INEC)"
FUENTE_COSEVI = "COSEVI — accidentes con víctimas georreferenciados (SIG 2014-2018 y WFS 2021-2025)"
FUENTE_DGPT = "COSEVI/DGPT — cantidad de infracciones de tránsito por año y distrito"
FUENTE_BALDIOS = "Municipalidad de San José — lotes baldíos, corte 2024"

# Pisos promedio: por debajo de este número de proyectos con el dato registrado, el
# promedio es ruido (un solo edificio alto mueve toda la zona), así que no se publica.
MIN_PROYECTOS_NIVELES = 5

NIVELES = [
    ("canton", "cfia_cantonal.csv", "indicador_zona.json"),
    ("distrito", "cfia_distrital.csv", "indicador_distrito.json"),
]

# Serie de valor de terreno del ONT: existe en los dos niveles (el ONT trae el
# distrito en cada punto de muestra). (archivo, campo de código, campo de nombre)
ARCHIVO_VALOR_TERRENO = {
    "canton": ("valor_terreno_cantonal.csv", "codigo_canton", "canton"),
    "distrito": ("valor_terreno_distrital.csv", "codigo_distrito", "distrito"),
}

# Plusvalía: una sola fila por zona (no es una serie), con el cambio anualizado
# entre el levantamiento viejo del ONT y el nuevo. Ver scripts/construir_plusvalia.py.
ARCHIVO_PLUSVALIA = {
    "canton": ("plusvalia_cantonal.csv", "codigo_canton", "canton"),
    "distrito": ("plusvalia_distrital.csv", "codigo_distrito", "distrito"),
}
# Periodo con el que entran al mapa. Cada zona tiene su propio par de años (el
# ONT levanta cantón por cantón en fechas distintas), así que no hay un año
# común: se usa una etiqueta única que cubre toda la ventana, y el año exacto
# de cada zona va en el texto de la fuente.
PERIODO_PLUSVALIA = "2007-2022"

ARCHIVO_POBLACION = {
    "canton": "poblacion_cantonal.csv",
    "distrito": "poblacion_distrital.csv",
}

ARCHIVO_IPCONS = {
    "canton": "indice_construccion_cantonal.csv",
    "distrito": "indice_construccion_distrital.csv",
}

# Mediana vigente de ₡/m2 por zona homogénea del ONT, un periodo (año-mes) por
# cada vez que scripts/historizar_zonas_homogeneas.py detectó un cambio real
# -- no un periodo por cada corrida mensual del robot. Ver ese script.
ARCHIVO_VALOR_ONT_VIGENTE = {
    "canton": "valor_terreno_ont_cantonal.csv",
    "distrito": "valor_terreno_ont_distrital.csv",
}

ARCHIVO_DEFICIT = {
    "canton": ("deficit_mivah_cantonal.csv", "codigo_canton", "canton"),
    "distrito": ("deficit_mivah_distrital.csv", "codigo_distrito", "distrito"),
}

# Columna del CSV -> (clave de indicador en OBSERVA, unidad). Etiquetas y relaciones
# verificadas contra los encabezados reales de la hoja del MIVAH (no son un cálculo
# propio): dh = cuantitativo + cualitativo; cualitativo = mal_estado +
# regular_hacinamiento + bueno_hacinamiento (las tres son viviendas CON déficit
# cualitativo, aunque "bueno_hacinamiento" suene a que no debería contar: la hoja dice
# literalmente "Viviendas en estado físico bueno CON hacinamiento").
COLUMNAS_DEFICIT = {
    "dh": ("deficit_habitacional", "viviendas"),
    "cuantitativo": ("deficit_cuantitativo", "viviendas"),
    "cualitativo": ("deficit_cualitativo", "viviendas"),
    "mal_estado": ("viviendas_mal_estado", "viviendas"),
    "regular_hacinamiento": ("viviendas_regular_con_hacinamiento", "viviendas"),
    "bueno_hacinamiento": ("viviendas_buen_estado_con_hacinamiento", "viviendas"),
    "total_viviendas": ("total_viviendas_ocupadas", "viviendas"),
    "total_hogares": ("total_hogares", "hogares"),
    # peso_dh no se transcribe tal cual (viene como fracción de total_hogares, p. ej.
    # 0.148): se multiplica por 100 al armar la fila, para que quede en las mismas
    # unidades (%) que el resto de indicadores porcentuales de OBSERVA.
}

INDICADORES = {
    "intencion_construccion": {
        "descripcion": "m2 de obra registrados ante el CFIA (intención de construcción)",
        "unidad": "m²",
    },
    "participacion_habitacional": {
        "descripcion": "porcentaje del área registrada que es vivienda",
        "unidad": "%",
    },
    "vivienda_interes_social": {
        "descripcion": "m2 de casa de interés social registrados ante el CFIA",
        "unidad": "m²",
    },
    "participacion_obra_nueva": {
        "descripcion": "porcentaje del área que es obra nueva (no remodelación ni ampliación)",
        "unidad": "%",
    },
    "densificacion": {
        "descripcion": f"pisos promedio por proyecto (mínimo {MIN_PROYECTOS_NIVELES} proyectos con el dato)",
        "unidad": "pisos",
    },
    "valor_terreno_mercado": {
        "descripcion": "mediana de US$/m2 de terreno, muestras del ONT; histórico discontinuo 2007-2009 y 2015-2022",
        "unidad": "US$/m²",
    },
    "plusvalia_anual": {
        "descripcion": ("cuánto subió por año el valor del terreno entre el levantamiento viejo "
                        "del ONT (2007-2009) y el nuevo (2015-2022), en dólares nominales"),
        "unidad": "%/año",
    },
    "plusvalia_relativa": {
        "descripcion": ("puntos porcentuales por año por encima o por debajo de la mediana del país "
                        "en el mismo ejercicio: separa la zona que subió porque todo subió de la que "
                        "se valorizó de verdad"),
        "unidad": "pp/año",
    },
    "valor_terreno_base": {
        "descripcion": ("valor del terreno en el levantamiento viejo del ONT, el punto de partida "
                        "con el que se calcula la plusvalía"),
        "unidad": "US$/m²",
    },
    "valor_terreno_ont_vigente": {
        "descripcion": ("mediana de ₡/m2 de terreno, zonas homogéneas vigentes del ONT; un periodo "
                        "nuevo cada vez que OBSERVA detecta un cambio real (no cada mes)"),
        "unidad": "₡/m²",
    },
    "fuga_constructiva": {
        "descripcion": "m2 de vivienda nueva en trámite ante el CFIA menos m2 de vivienda nueva reportados por el INEC/MIVAH",
        "unidad": "m²",
    },
    "costo_m2_construccion": {
        "descripcion": "valor de construcción declarado entre área edificada, según el INEC",
        "unidad": "₡/m²",
    },
    "composicion_comercial": {
        "descripcion": "porcentaje del área registrada que es obra comercial",
        "unidad": "%",
    },
    "composicion_industrial": {
        "descripcion": "porcentaje del área registrada que es obra industrial",
        "unidad": "%",
    },
    "composicion_institucional": {
        "descripcion": "porcentaje del área registrada que es obra institucional (incluye salud, educación y gobierno)",
        "unidad": "%",
    },
    "composicion_otros_usos": {
        "descripcion": "porcentaje del área registrada en otros usos (turístico, agroindustrial, deportivo, religioso, sanitario, urbanístico y obras complementarias)",
        "unidad": "%",
    },
    "participacion_apartamento": {
        "descripcion": "del área habitacional, porcentaje que es apartamento o condominio (vs. casa)",
        "unidad": "%",
    },
    "poblacion_adscrita": {
        "descripcion": "población adscrita (proyección CCSS 2019-2050); a nivel cantón es la suma de sus distritos",
        "unidad": "personas",
    },
    "indice_precios_edificios": {
        "descripcion": "Índice de Precios de Edificios (INEC, IPCONS); dato NACIONAL único, igual en todas las zonas",
        "unidad": "índice",
    },
    "indice_precios_vivienda_interes_social": {
        "descripcion": "Índice de Precios de Viviendas de Interés Social (INEC, IPCONS); dato NACIONAL único, igual en todas las zonas",
        "unidad": "índice",
    },
    "deficit_habitacional": {
        "descripcion": "Déficit habitacional total (cuantitativo + cualitativo), Censo 2011 (MIVAH/INEC). Foto única: no hay otro censo con este desglose distrital",
        "unidad": "viviendas",
    },
    "peso_deficit_habitacional": {
        "descripcion": "Déficit habitacional como % del total de hogares, Censo 2011 (MIVAH/INEC)",
        "unidad": "%",
    },
    "deficit_cuantitativo": {
        "descripcion": "Déficit cuantitativo (faltan viviendas), Censo 2011 (MIVAH/INEC)",
        "unidad": "viviendas",
    },
    "deficit_cualitativo": {
        "descripcion": "Déficit cualitativo (viviendas que existen pero en mal estado o con hacinamiento), Censo 2011 (MIVAH/INEC)",
        "unidad": "viviendas",
    },
    "viviendas_mal_estado": {
        "descripcion": "Viviendas en mal estado físico (parte del déficit cualitativo), Censo 2011 (MIVAH/INEC)",
        "unidad": "viviendas",
    },
    "viviendas_regular_con_hacinamiento": {
        "descripcion": "Viviendas en estado físico regular con hacinamiento (parte del déficit cualitativo), Censo 2011 (MIVAH/INEC)",
        "unidad": "viviendas",
    },
    "viviendas_buen_estado_con_hacinamiento": {
        "descripcion": "Viviendas en buen estado físico pero con hacinamiento (parte del déficit cualitativo), Censo 2011 (MIVAH/INEC)",
        "unidad": "viviendas",
    },
    "total_viviendas_ocupadas": {
        "descripcion": "Total de viviendas individuales ocupadas, Censo 2011 (MIVAH/INEC)",
        "unidad": "viviendas",
    },
    "total_hogares": {
        "descripcion": "Total de hogares, Censo 2011 (MIVAH/INEC)",
        "unidad": "hogares",
    },
    "siniestros_viales_distrito": {
        "descripcion": ("accidentes con víctimas por km², por distrito y año (COSEVI); variable de "
                        "valor -- un corredor con mucho siniestro tiene castigo de precio y fricción "
                        "peatonal, no es un indicador de seguridad vial. Solo distrito; huecos "
                        "2019-2020 sin dato, nunca interpolados. Subrepresenta el total real: solo "
                        "cuenta lo georreferenciado."),
        "unidad": "siniestros/km²",
    },
    "infracciones_transito_distrito": {
        "descripcion": ("cantidad de infracciones de tránsito por distrito y año (COSEVI/DGPT). Mide "
                        "presencia policial además de conducta -- no es un índice de peligrosidad. "
                        "Solo distrito."),
        "unidad": "infracciones",
    },
    "baldios_densidad_distrito": {
        "descripcion": ("cantidad de lotes baldíos por distrito, corte 2024 (Municipalidad de San "
                        "José). Solo los 11 distritos del cantón de San José, no es dato nacional. "
                        "El detalle real (por barrio, con % de superficie en baldío) vive en el "
                        "Atlas, no acá: OBSERVA no baja de distrito. Un único corte por ahora -- el "
                        "valor aparece cuando haya un segundo corte y se pueda medir cuántos baldíos "
                        "desaparecieron (se activaron)."),
        "unidad": "lotes",
    },
}


def leer_csv(ruta, campo_codigo="codigo"):
    if not ruta.exists():
        return {}
    with ruta.open(encoding="utf-8") as fh:
        return {(int(r[campo_codigo]), r["periodo"]): r for r in csv.DictReader(fh)}


def indicadores_cfia(r):
    """Devuelve [(indicador, valor), ...] a partir de una fila del CSV del CFIA."""
    m2 = float(r["m2_total"])
    out = [("intencion_construccion", round(m2, 1)),
           ("vivienda_interes_social", round(float(r["m2_interes_social"]), 1))]
    if m2 > 0:
        out.append(("participacion_habitacional", round(100 * float(r["m2_habitacional"]) / m2, 1)))
        out.append(("participacion_obra_nueva", round(100 * float(r["m2_nuevo"]) / m2, 1)))
    con_niveles = int(r["proyectos_con_niveles"])
    if con_niveles >= MIN_PROYECTOS_NIVELES:
        out.append(("densificacion", round(float(r["niveles_suma"]) / con_niveles, 2)))
    if m2 > 0:
        otros_usos = sum(float(r[c]) for c in (
            "m2_agroindustrial", "m2_deportivo", "m2_obras_complementarias", "m2_religioso",
            "m2_sanitario", "m2_turistico", "m2_urbanistico", "m2_otros_obra"))
        out.append(("composicion_comercial", round(100 * float(r["m2_comercial"]) / m2, 1)))
        out.append(("composicion_industrial", round(100 * float(r["m2_industrial"]) / m2, 1)))
        # "institucional" aquí junta la obra INSTITUCIONAL del CFIA (gobierno, educación)
        # con SALUD, que el CFIA clasifica aparte pero que para fines de uso de suelo es
        # el mismo tipo de equipamiento público/institucional.
        institucional = float(r["m2_institucional"]) + float(r["m2_salud"])
        out.append(("composicion_institucional", round(100 * institucional / m2, 1)))
        out.append(("composicion_otros_usos", round(100 * otros_usos / m2, 1)))
    m2_hab = float(r["m2_habitacional"])
    if m2_hab > 0:
        out.append(("participacion_apartamento", round(100 * float(r["m2_habitacional_apartamento"]) / m2_hab, 1)))
    return out


def main():
    hoy = date.today().isoformat()
    ahora = datetime.now(timezone.utc).isoformat()
    inec = leer_csv(FUENTES / "inec_obras_cantonal.csv", "codigo_canton")

    for nivel, archivo_cfia, archivo_salida in NIVELES:
        cfia = leer_csv(FUENTES / archivo_cfia)
        archivo_ont, col_codigo_ont, col_nombre_ont = ARCHIVO_VALOR_TERRENO[nivel]
        ont = leer_csv(FUENTES / archivo_ont, col_codigo_ont)
        if not cfia:
            print(f"falta {archivo_cfia}, se omite {nivel}")
            continue

        filas = []
        for (codigo, periodo), r in sorted(cfia.items()):
            base = {"codigo_zona": codigo, "zona": r["nombre"], "periodo": periodo,
                    "fecha_captura": hoy, "estado": "calculado"}
            for indicador, valor in indicadores_cfia(r):
                filas.append({**base, "indicador": indicador, "valor": valor,
                              "cobertura": int(r["proyectos"]), "fuente": FUENTE_CFIA})

            fila_ont = ont.get((codigo, periodo))
            if fila_ont:
                filas.append({**base, "indicador": "valor_terreno_mercado",
                              "valor": round(float(fila_ont["valor_usd_m2"]), 2),
                              "cobertura": int(fila_ont["muestras"]),
                              "fuente": f"{FUENTE_ONT} (mediana de {fila_ont['muestras']} muestras)"})

            if nivel == "canton":
                fila_inec = inec.get((codigo, periodo))
                if fila_inec:
                    # Se comparan dos cifras del mismo universo (vivienda nueva, sin
                    # remodelación ni ampliación): el CFIA es intención (trámite) y el
                    # INEC/MIVAH es lo que el Compendio reporta como construido ese año.
                    m2_cfia_nuevo = float(r["m2_habitacional_nuevo"])
                    filas.append({**base, "indicador": "fuga_constructiva",
                                  "valor": round(m2_cfia_nuevo - float(fila_inec["m2_aprobados"]), 1),
                                  "cobertura": 1, "fuente": f"{FUENTE_CFIA}; {FUENTE_INEC}"})
                    if float(fila_inec.get("area_m2") or 0) > 0:
                        filas.append({**base, "indicador": "costo_m2_construccion",
                                      "valor": round(float(fila_inec["valor_colones"]) / float(fila_inec["area_m2"])),
                                      "cobertura": 1, "fuente": FUENTE_INEC})

        # Los periodos de valor_terreno_mercado (2007-2009) no existen en el CFIA, así
        # que se agregan aparte; el bucle de arriba solo recorre periodos del CFIA.
        vistos = {(f["codigo_zona"], f["periodo"]) for f in filas
                  if f["indicador"] == "valor_terreno_mercado"}
        nombres = {int(r["codigo"]): r["nombre"] for r in cfia.values()}
        for (codigo, periodo), fila_ont in sorted(ont.items()):
            if (codigo, periodo) in vistos:
                continue
            filas.append({"codigo_zona": codigo, "zona": nombres.get(codigo, fila_ont[col_nombre_ont]),
                          "periodo": periodo, "fecha_captura": hoy, "estado": "calculado",
                          "indicador": "valor_terreno_mercado",
                          "valor": round(float(fila_ont["valor_usd_m2"]), 2),
                          "cobertura": int(fila_ont["muestras"]),
                          "fuente": f"{FUENTE_ONT} (mediana de {fila_ont['muestras']} muestras)"})

        # Plusvalía: una fila por zona, no una serie. Cada zona tiene su propio par de
        # años, así que todas entran con el mismo periodo (PERIODO_PLUSVALIA) y el par
        # real de esa zona se escribe en el texto de la fuente.
        archivo_pv, col_codigo_pv, col_nombre_pv = ARCHIVO_PLUSVALIA[nivel]
        ruta_pv = FUENTES / archivo_pv
        if ruta_pv.exists():
            with ruta_pv.open(encoding="utf-8") as fh:
                for r_pv in csv.DictReader(fh):
                    codigo = int(r_pv[col_codigo_pv])
                    fuente_pv = (f"{FUENTE_ONT}; {r_pv['anio_base']}→{r_pv['anio_final']} "
                                 f"({r_pv['lapso_anios']} años), "
                                 f"{r_pv['muestras_base']} y {r_pv['muestras_final']} muestras")
                    base_pv = {"codigo_zona": codigo, "zona": r_pv[col_nombre_pv],
                               "periodo": PERIODO_PLUSVALIA, "fecha_captura": hoy,
                               "estado": "calculado", "fuente": fuente_pv,
                               # La cobertura es la punta más floja: es la que manda
                               # sobre cuánto se puede confiar en la comparación.
                               "cobertura": min(int(r_pv["muestras_base"]),
                                                int(r_pv["muestras_final"]))}
                    for indicador, columna in (("plusvalia_anual", "cambio_anual_pct"),
                                               ("plusvalia_relativa", "cambio_relativo_pp"),
                                               ("valor_terreno_base", "valor_base_usd_m2")):
                        filas.append({**base_pv, "indicador": indicador,
                                      "valor": round(float(r_pv[columna]), 2)})

        # Población adscrita (CCSS): periodos (2019-2050) y cobertura (todas las zonas,
        # todos los años) no tienen nada que ver con el CFIA, así que se agrega aparte,
        # igual que valor_terreno_mercado arriba.
        archivo_poblacion = FUENTES / ARCHIVO_POBLACION[nivel]
        if archivo_poblacion.exists():
            with archivo_poblacion.open(encoding="utf-8") as fh:
                for r in csv.DictReader(fh):
                    filas.append({"codigo_zona": int(r["codigo"]), "zona": r["nombre"],
                                  "periodo": r["periodo"], "fecha_captura": hoy, "estado": "calculado",
                                  "indicador": "poblacion_adscrita", "valor": int(r["valor"]),
                                  "cobertura": 1, "fuente": FUENTE_CCSS})

        # Índice de precios de la construcción (INEC, IPCONS): dato nacional único,
        # repetido en cada zona (ver scripts/construir_ipcons.py). Igual que
        # población arriba, no tiene nada que ver con los periodos del CFIA.
        archivo_ipcons = FUENTES / ARCHIVO_IPCONS[nivel]
        if archivo_ipcons.exists():
            with archivo_ipcons.open(encoding="utf-8") as fh:
                for r in csv.DictReader(fh):
                    filas.append({"codigo_zona": int(r["codigo"]), "zona": r["nombre"],
                                  "periodo": r["periodo"], "fecha_captura": hoy, "estado": "calculado",
                                  "indicador": r["indicador"], "valor": float(r["valor"]),
                                  "cobertura": 1, "fuente": FUENTE_IPCONS})

        # Valor vigente de zonas homogéneas del ONT (ver
        # scripts/historizar_zonas_homogeneas.py): tampoco tiene nada que ver con los
        # periodos del CFIA -- cada periodo es un año-mes en el que ESE robot detectó
        # un cambio real, no cada vez que corrió.
        archivo_ont_vigente = FUENTES / ARCHIVO_VALOR_ONT_VIGENTE[nivel]
        col_codigo_ov = "codigo_canton" if nivel == "canton" else "codigo_distrito"
        if archivo_ont_vigente.exists():
            with archivo_ont_vigente.open(encoding="utf-8") as fh:
                for r in csv.DictReader(fh):
                    filas.append({"codigo_zona": int(r[col_codigo_ov]),
                                  "zona": r["canton" if nivel == "canton" else "distrito"],
                                  "periodo": r["periodo"], "fecha_captura": hoy, "estado": "calculado",
                                  "indicador": "valor_terreno_ont_vigente",
                                  "valor": round(float(r["valor_crc_m2"]), 2),
                                  "cobertura": int(r["muestras"]),
                                  "fuente": f"{FUENTE_ONT} (zonas homogéneas vigentes; mediana de {r['muestras']} zonas)"})

        # Déficit habitacional (MIVAH, Censo 2011): una sola foto, 2011, igual que
        # valor_terreno_mercado y población arriba no tiene periodos del CFIA.
        archivo_def, col_codigo, col_nombre = ARCHIVO_DEFICIT[nivel]
        ruta_def = FUENTES / archivo_def
        if ruta_def.exists():
            with ruta_def.open(encoding="utf-8") as fh:
                for r in csv.DictReader(fh):
                    codigo = int(r[col_codigo])
                    base_def = {"codigo_zona": codigo, "zona": r[col_nombre], "periodo": r["periodo"],
                                "fecha_captura": hoy, "estado": "calculado"}
                    for columna, (indicador, _unidad) in COLUMNAS_DEFICIT.items():
                        filas.append({**base_def, "indicador": indicador,
                                      "valor": round(float(r[columna]), 1),
                                      "cobertura": 1, "fuente": FUENTE_DEFICIT})
                    filas.append({**base_def, "indicador": "peso_deficit_habitacional",
                                  "valor": round(float(r["peso_dh"]) * 100, 2),
                                  "cobertura": 1, "fuente": FUENTE_DEFICIT})

        # Siniestralidad vial (COSEVI) y infracciones de tránsito (DGPT): solo a
        # nivel de distrito (ver scripts/descargar_siniestralidad.py), un periodo
        # por año con dato -- igual que valor_terreno_mercado, nunca se interpolan
        # los huecos. No entra como seguridad vial: es variable de valor (un
        # corredor con mucho siniestro tiene castigo de precio y fricción peatonal).
        if nivel == "distrito":
            ruta_sin = FUENTES / "siniestros_distrital.csv"
            if ruta_sin.exists():
                with ruta_sin.open(encoding="utf-8") as fh:
                    for r in csv.DictReader(fh):
                        filas.append({"codigo_zona": int(r["codigo_distrito"]), "zona": r["distrito"],
                                      "periodo": r["periodo"], "fecha_captura": hoy, "estado": "calculado",
                                      "indicador": "siniestros_viales_distrito",
                                      "valor": round(float(r["siniestros_por_km2"]), 3),
                                      "cobertura": 1, "fuente": FUENTE_COSEVI})
            ruta_infra = FUENTES / "infracciones_distrital.csv"
            if ruta_infra.exists():
                with ruta_infra.open(encoding="utf-8") as fh:
                    for r in csv.DictReader(fh):
                        filas.append({"codigo_zona": int(r["codigo_distrito"]), "zona": r["distrito"],
                                      "periodo": r["periodo"], "fecha_captura": hoy, "estado": "calculado",
                                      "indicador": "infracciones_transito_distrito",
                                      "valor": int(r["infracciones"]),
                                      "cobertura": 1, "fuente": FUENTE_DGPT})

            # Lotes baldíos (Municipalidad de San José): solo los 11 distritos del
            # cantón de San José, un único corte (2024) por ahora. El detalle real
            # (por barrio) vive en atlas/datos/baldios_barrio.geojson -- aquí solo
            # entra el agregado por distrito, que es el nivel mínimo de OBSERVA.
            ruta_baldios = FUENTES / "baldios_distrital.csv"
            if ruta_baldios.exists():
                with ruta_baldios.open(encoding="utf-8") as fh:
                    for r in csv.DictReader(fh):
                        filas.append({"codigo_zona": int(r["codigo_distrito"]), "zona": r["distrito"],
                                      "periodo": r["periodo"], "fecha_captura": hoy, "estado": "calculado",
                                      "indicador": "baldios_densidad_distrito",
                                      "valor": int(r["cantidad_baldios"]),
                                      "cobertura": 1, "fuente": FUENTE_BALDIOS})

        presentes = {f["indicador"] for f in filas}

        # Formato compacto: una fila es un arreglo, y periodo/indicador/fuente son
        # índices a los catálogos de abajo. A nivel de distrito son 31 000 filas, y
        # repetir las llaves y los textos en cada una pesaba 7 MB -- demasiado para
        # cargarlo en el navegador. Así baja a menos de 1 MB sin perder nada.
        periodos = sorted({f["periodo"] for f in filas})
        claves = sorted(presentes)
        textos_fuente = sorted({f["fuente"] for f in filas})
        i_periodo = {p: i for i, p in enumerate(periodos)}
        i_clave = {k: i for i, k in enumerate(claves)}
        i_fuente = {s: i for i, s in enumerate(textos_fuente)}

        compactas = sorted(
            [i_clave[f["indicador"]], f["codigo_zona"], i_periodo[f["periodo"]],
             f["valor"], f["cobertura"], i_fuente[f["fuente"]]]
            for f in filas
        )

        salida = {
            "nivel": nivel,
            "generado": ahora,
            "fecha_captura": hoy,
            "nota": "Solo se incluyen las filas con dato. Una zona que no aparece en un periodo "
                    "no tiene dato para ese periodo: se dibuja como sin dato, nunca como cero.",
            "columnas": ["indicador", "codigo_zona", "periodo", "valor", "cobertura", "fuente"],
            "formato": "Cada fila es un arreglo. indicador, periodo y fuente son índices a "
                       "claves_indicador, periodos y textos_fuente.",
            "claves_indicador": claves,
            "periodos": periodos,
            "textos_fuente": textos_fuente,
            "indicadores": {k: {**v, "estado": "con datos" if k in presentes else "pendiente"}
                            for k, v in INDICADORES.items()},
            "filas": compactas,
        }
        destino = DATOS / archivo_salida
        destino.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        zonas = len({f["codigo_zona"] for f in filas})
        kb = destino.stat().st_size / 1024
        print(f"{archivo_salida}: {len(filas)} filas, {zonas} zonas, {len(presentes)} indicadores con datos, {kb:,.0f} kB")


if __name__ == "__main__":
    main()
