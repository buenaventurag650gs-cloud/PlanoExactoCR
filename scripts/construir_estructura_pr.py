"""Construye data/estructura_pr.json — la estructura del Plan Regulador compartida.

POR QUÉ ESTE ARCHIVO

El atlas (atlas.planoexactocr.com) y el calibrador (calibrador.planoexactocr.com) resuelven
partes distintas del MISMO proceso. Si cada uno guarda su propia lista de etapas y de mapas,
se desincronizan: el atlas numera un mapa 1.2 y el calibrador lo cita como M1.1.02, y el
expediente que llega al INVU no cuadra consigo mismo.

Así que la estructura vive una sola vez, acá, y se publica en
https://planoexactocr.com/data/estructura_pr.json. Los dos sitios la leen. El atlas la usa
para rotular y ordenar sus láminas; el calibrador la usa para llevar las etapas y los
entregables. Cambiar una etapa o un código es cambiar este archivo.

DE DÓNDE SALE

Del documento "Desglose de entregables y productos del Plan Regulador" (guía interna,
noviembre 2026), que a su vez se apoya en:
  - Ley de Planificación Urbana N.º 4240 (arts. 15, 16, 17, 19, 40)
  - MAPRIOT 2025 (INVU, sesión JDINVU-028-2025) y sus guías 2026
  - DE 44710-MINAE (RIVAIOT), vigente desde el 18 de agosto de 2025

Los puntos que el documento marca "(verificar)" viajan en el campo `verificar` de cada
elemento y en la lista `verificar` del final, para que nadie los dé por cerrados.

CÓMO SE CORRE

    python3 -I scripts/construir_estructura_pr.py

Escribe data/estructura_pr.json. No toca nada más.
"""

from __future__ import annotations

import json
import pathlib

RAIZ = pathlib.Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "data" / "estructura_pr.json"

FUENTE = "Desglose de entregables y productos del Plan Regulador (guía interna, nov 2026)"

# --------------------------------------------------------------------------------------
# Las cinco clases del IFA
# --------------------------------------------------------------------------------------
# Zona I = la MENOS frágil = se fomenta el desarrollo; Zona V = la MÁS frágil = conservación.
# Esta dirección viene de la Matriz B del desglose y la confirman sus Matrices C y D, que
# tratan III-V y IV-V como el extremo restrictivo. Es la que citan los reglamentos.
#
# OJO, dos numeraciones distintas que no hay que confundir:
#   - el numeral romano de acá (I..V), que es el oficial y el que va en el texto normativo;
#   - el código interno del ráster del atlas (scripts/integracion_ifa.py), donde 1 es la
#     fragilidad más alta, porque sigue la escala de puntos de la Tabla Nº 3 del 32967.
# Corren en direcciones opuestas a propósito. Lo que une a los dos, y lo único que sale
# impreso, es el par nombre + color: "Muy alta" siempre es rojo en los dos lados.
#
# `orden` es el rango por fragilidad (1 = menos frágil), para poder ordenar y pintar la
# rampa. No es el valor del ráster.
CLASES_IFA = [
    (1, "I", "Muy baja", "#3d983a",
     "Terreno estable, sin amenazas relevantes ni valores ecológicos críticos",
     "Desarrollo urbano de mayor intensidad", "Fomentar",
     "Zonas de consolidación, densificación y usos mixtos"),
    (2, "II", "Baja", "#94d180",
     "Limitaciones menores y manejables",
     "Desarrollo urbano con medidas estándar", "Controlar",
     "Residencial media y alta, comercio, servicios"),
    (3, "III", "Moderada", "#ffff33",
     "Limitaciones que exigen estudios o diseño específico",
     "Desarrollo de baja o media intensidad con condiciones", "Condicionar",
     "Residencial de baja densidad, agroturismo, usos condicionales con estudio geotécnico "
     "o hidrogeológico"),
    (4, "IV", "Alta", "#ff7f00",
     "Limitaciones severas o valores ambientales altos",
     "Usos de muy baja intensidad, agropecuario y forestal", "Restringir",
     "Zonas rurales, agroforestales, de amortiguamiento; cobertura y lote mínimo restrictivos"),
    (5, "V", "Muy alta", "#e41a1c",
     "Amenaza alta, protección legal o ecosistema crítico",
     "Conservación, sin urbanización", "Prohibir",
     "Zonas de protección, conservación y riesgo; parques lineales en riberas"),
]

# --------------------------------------------------------------------------------------
# Las nueve etapas del MAPRIOT 2025, más el seguimiento
# --------------------------------------------------------------------------------------
# (numero, nombre, bloque, lidera, revisa, entregable_de_cierre)
ETAPAS = [
    (1, "Preparación preliminar", "Elaboración", "Municipalidad", "Concejo Municipal",
     "Comisión del PR, Términos de Referencia y Equipo Planificador contratado"),
    (2, "Elaboración del Mapa Base", "Elaboración", "Equipo Planificador",
     "Municipalidad (y revisión por etapa del INVU)",
     "Mapa Base y geodatabase del Área de Planificación"),
    (3, "Evaluación ambiental (variable ambiental)", "Elaboración",
     "Proponente (Municipalidad) + equipo ambiental", "SETENA (viabilidad ambiental)",
     "EsIVA con IFA integrado y condicionantes ambientales"),
    (4, "Diagnóstico territorial", "Elaboración", "Equipo Planificador",
     "Comisión del PR / INVU por etapa",
     "Documento de Diagnóstico, Atlas y Mapa Unificado del Diagnóstico"),
    (5, "Pronóstico territorial", "Elaboración", "Equipo Planificador", "Comisión del PR",
     "Escenarios (tendencial, deseable, posible) y modelo territorial elegido"),
    (6, "Propuesta", "Elaboración", "Equipo Planificador",
     "Comisión del PR, SETENA (análisis de alcance y reglamento ambiental)",
     "Política de Desarrollo Urbano + 5 Reglamentos + Atlas de la Propuesta"),
    (7, "Audiencia Pública", "Trámite", "Municipalidad", "Art. 17 Ley 4240",
     "Acta, registro de observaciones y matriz de respuestas"),
    (8, "Revisión por parte del INVU", "Trámite", "INVU (Ventanilla Única)",
     "INVU, matriz de criterios mínimos cumple / no cumple (art. 16)",
     "Oficio de aprobación INVU"),
    (9, "Adopción y publicación", "Adopción", "Municipalidad", "Concejo Municipal",
     "Acuerdo de adopción y publicación en La Gaceta"),
    (10, "Seguimiento y evaluación", "Gestión", "Municipalidad", "Municipalidad / INVU",
     "Matriz de seguimiento e informes periódicos (revisión recomendada cada 5 años)"),
]

# --------------------------------------------------------------------------------------
# Productos por etapa
# --------------------------------------------------------------------------------------
# (codigo, etapa, actividad_o_producto, entregable, contenido_minimo, responsable, resuelve)
# `resuelve`: atlas | calibrador | equipo  — quién de nuestras herramientas lo produce.
PRODUCTOS = [
    # Etapa 1 — preparación preliminar
    ("E1.1", 1, "Designar la Comisión del Plan Regulador",
     "Acuerdo del Concejo que designa la Comisión",
     "Integrantes (Concejo, Alcaldía, técnicos municipales, representación comunal), "
     "funciones, periodicidad de sesiones", "Concejo Municipal", "equipo"),
    ("E1.2", 1, "Delimitar preliminarmente el Área de Planificación",
     "Descripción textual y croquis del Área de Planificación preliminar",
     "Límites cantonales y distritales, exclusiones (ZMT con PRC propio, ASP, territorios "
     "indígenas), justificación", "Municipalidad", "atlas"),
    ("E1.3", 1, "Estimar el presupuesto global", "Documento Presupuesto Global",
     "Costos por etapa, estudios especializados, cartografía, participación, publicaciones "
     "en La Gaceta", "Municipalidad", "equipo"),
    ("E1.4", 1, "Asegurar financiamiento", "Fuente de financiamiento asegurada",
     "Presupuesto municipal, IFAM, MIDEPLAN (fondo de preinversión), convenios "
     "interinstitucionales", "Municipalidad", "equipo"),
    ("E1.5", 1, "Elaborar Términos de Referencia", "TdR de la contratación",
     "Alcance por etapa, productos mínimos MAPRIOT 2025, metodología ambiental elegida "
     "(Anexo 1 IFA o Anexo 2 RIVAIOT), perfil del equipo, cronograma, forma de pago por "
     "entregable", "Municipalidad", "equipo"),
    ("E1.6", 1, "Seleccionar al Equipo Planificador", "Equipo Planificador contratado",
     "Coordinación, urbanismo, SIG, ambiente (geólogo, hidrogeólogo, biólogo, edafólogo), "
     "social, económico, jurídico; inscripción ante SETENA cuando aplique",
     "Municipalidad", "equipo"),

    # Etapa 2 — mapa base
    ("E2.1", 2, "Geodatabase del Mapa Base", "Geodatabase",
     "Provincias, cantones, distritos y localidades. Shapefile en CRTM-05 con "
     "funcionalidad SIG", "Equipo Planificador", "atlas"),
    ("E2.2", 2, "Topografía", "DEM y curvas de nivel",
     "Modelo digital de elevación y curvas, preferiblemente 1:5.000. Ráster + vector",
     "Equipo Planificador", "atlas"),
    ("E2.3", 2, "Hidrografía", "Capa de hidrografía",
     "Ríos, quebradas, cuerpos de agua, nacientes. Vector", "Equipo Planificador", "atlas"),
    ("E2.4", 2, "Infraestructura vial", "Capa de red vial",
     "Red nacional y cantonal, vías férreas, puentes. Vector", "Equipo Planificador", "atlas"),
    ("E2.5", 2, "Usos actuales y áreas urbanas", "Capa de usos",
     "Huella urbana, usos predominantes. Vector", "Equipo Planificador", "atlas"),
    ("E2.6", 2, "Cobertura vegetal", "Capa de cobertura",
     "Bosque, charral, pastos, cultivos, manglar, humedal. Vector", "Equipo Planificador",
     "atlas"),
    ("E2.7", 2, "Áreas de riesgo", "Capa de amenazas",
     "Amenazas reconocidas por la CNE y estudios previos. Vector", "Equipo Planificador",
     "atlas"),
    ("E2.8", 2, "Áreas Bajo Régimen Especial (ABRE)", "Capa de ABRE",
     "ASP, ZMT, territorios indígenas, patrimonio, conos de aproximación de aeropuertos. "
     "Vector", "Equipo Planificador", "atlas"),
    ("E2.9", 2, "Mosaico catastral", "Capa catastral",
     "Base para zonificación y Mapa Oficial. Vector", "Equipo Planificador", "equipo"),
    ("E2.10", 2, "Ortofoto o imagen reciente", "Ráster de ortofoto",
     "Insumo de fotointerpretación; vuelo dron en zonas urbanas o costeras de detalle",
     "Equipo Planificador", "equipo"),
    ("E2.11", 2, "Mapa Base impreso + memoria", "PDF tabloide + memoria técnica",
     "Fuentes, fecha, proyección, autor, limitaciones. PDF tabloide (432 × 279 mm), "
     "plantilla INVU", "Equipo Planificador", "atlas"),

    # Etapa 3 — EsIVA, ruta procedimental
    ("A1", 3, "Elegir la metodología y fijarla en los TdR",
     "Acuerdo municipal o nota del proponente",
     "Anexo 1 (IFA) o Anexo 2 (RIVAIOT) del DE 44710", "Municipalidad (proponente)",
     "equipo"),
    ("A2", 3, "Abrir el expediente en la plataforma digital de SETENA",
     "Formulario de inicio",
     "Declaración jurada, equipo consultor inscrito", "Proponente + equipo ambiental",
     "equipo"),
    ("A3", 3, "Fase I: IFA por componentes e IFA integrado",
     "Informe IFA + atlas IFA + capas digitales",
     "Los mapas M1.1.01 a M1.9.02 con sus fichas técnicas", "Equipo ambiental", "atlas"),
    ("A4", 3, "Fase II: AAA, una vez existe el borrador de zonificación",
     "Informe AAA + matriz de compatibilidad + capacidad de carga",
     "Matriz C y los mapas M1.9.03 y M1.9.04", "Equipo ambiental + urbanismo", "calibrador"),
    ("A5", 3, "Fase III: RDS, integrado en el Reglamento de Zonificación",
     "RDS (articulado) + matriz de condicionantes",
     "Matriz D: de la condicionante a la norma", "Equipo ambiental + jurídico", "calibrador"),
    ("A6", 3, "Presentar el EsIVA completo", "Expediente digital firmado",
     "Informe, atlas, geodatabase, matrices A-D, declaración jurada", "Proponente", "equipo"),
    ("A7", 3, "Atender observaciones de SETENA", "Informe de respuestas",
     "Respuesta punto por punto con la corrección aplicada", "Equipo ambiental", "equipo"),
    ("A8", 3, "Obtener la viabilidad ambiental", "Resolución de VA",
     "Plazo de revisión de 60 días", "SETENA", "equipo"),
    ("A9", 3, "Incorporar la VA y sus condicionantes en la Propuesta final",
     "Matriz de trazabilidad VA → reglamentos",
     "Cada condicionante de la VA ligada al artículo que la gestiona",
     "Equipo Planificador", "calibrador"),

    # Etapa 5 — pronóstico
    ("E5.1", 5, "Análisis de tendencias", "Documento de tendencias",
     "Crecimiento de la huella urbana, demanda de vivienda y suelo al horizonte, presión "
     "sobre zonas IFA IV-V", "Equipo Planificador", "equipo"),
    ("E5.2", 5, "Escenario tendencial", "Mapa y memoria del escenario",
     "Qué pasa si no hay plan: dónde crece, qué riesgos y conflictos aparecen",
     "Equipo Planificador", "calibrador"),
    ("E5.3", 5, "Escenario deseable", "Mapa y memoria del escenario",
     "Imagen objetivo construida con actores", "Equipo Planificador", "calibrador"),
    ("E5.4", 5, "Escenario posible o concertado", "Mapa y memoria del escenario",
     "Lo alcanzable según capacidad de carga, finanzas municipales y condicionantes "
     "ambientales", "Equipo Planificador", "calibrador"),
    ("E5.5", 5, "Cálculo de demanda de suelo", "Cuadro de demanda",
     "Hectáreas necesarias por uso y densidad para la población proyectada",
     "Equipo Planificador", "calibrador"),
    ("E5.6", 5, "Modelo territorial elegido", "Esquema de estructura territorial",
     "Centralidades, ejes, cuadrantes urbanos, áreas de protección, rural",
     "Equipo Planificador", "calibrador"),
    ("E5.7", 5, "Mapas de escenarios", "Un mapa por escenario + modelo territorial",
     "Atlas del Pronóstico", "Equipo Planificador", "calibrador"),

    # Etapa 7 — audiencia pública
    ("E7.1", 7, "Acuerdo del Concejo que convoca", "Acuerdo del Concejo",
     "Fecha, hora, lugar y modalidad", "Concejo Municipal", "equipo"),
    ("E7.2", 7, "Aviso en La Gaceta + divulgación adicional", "Publicación oficial",
     "Local, fecha y hora; publicado con la antelación legal (15 días hábiles, verificar "
     "contra el texto vigente del art. 17)", "Municipalidad", "equipo"),
    ("E7.3", 7, "Expediente disponible para consulta", "Expediente público",
     "PDU, reglamentos, atlas y EsIVA accesibles en físico y en línea", "Municipalidad",
     "calibrador"),
    ("E7.4", 7, "Material de comunicación", "Presentación y resúmenes",
     "Presentación, resúmenes, mapas impresos (Guía de comunicación INVU)",
     "Equipo Planificador", "atlas"),
    ("E7.5", 7, "Acta de la audiencia", "Acta",
     "Asistencia, desarrollo, observaciones verbales", "Municipalidad", "equipo"),
    ("E7.6", 7, "Registro de observaciones escritas", "Registro",
     "Recibidas en el plazo fijado", "Municipalidad", "equipo"),
    ("E7.7", 7, "Matriz de observaciones y respuestas", "Matriz de respuestas",
     "Cada observación con decisión: acoge, acoge parcialmente o rechaza, y su "
     "justificación técnica", "Equipo Planificador", "equipo"),
    ("E7.8", 7, "Informe de ajustes a la Propuesta", "Informe de ajustes",
     "Cambios introducidos tras la audiencia; si tocan la zonificación, revisar coherencia "
     "con la VA", "Equipo Planificador", "calibrador"),

    # Etapa 8 — revisión INVU
    ("E8.1", 8, "Nota municipal de solicitud de revisión", "Nota de solicitud",
     "Firmada por la Alcaldía, con acuerdo del Concejo", "Municipalidad", "equipo"),
    ("E8.2", 8, "Expediente completo por Ventanilla Única de Inversión",
     "Expediente digital",
     "Todos los productos mínimos requeridos de las etapas 1-7", "Municipalidad", "equipo"),
    ("E8.3", 8, "Resolución de viabilidad ambiental de SETENA", "Resolución de VA",
     "Requisito previo de la revisión", "SETENA", "equipo"),
    ("E8.4", 8, "Cartografía conforme al Instrumento de Verificación", "Cartografía conforme",
     "Carpetas, PDF, shapefiles CRTM-05, RGB", "Equipo Planificador", "atlas"),
    ("E8.5", 8, "Autoevaluación contra la matriz de criterios mínimos", "Autoevaluación",
     "Cada criterio del art. 16 marcado cumple / no cumple con referencia a página o mapa",
     "Equipo Planificador", "calibrador"),
    ("E8.6", 8, "Respuesta a observaciones del INVU", "Informe de subsanación",
     "Informe de subsanación y versión corregida", "Equipo Planificador", "equipo"),
    ("E8.7", 8, "Oficio de aprobación del INVU", "Oficio de aprobación",
     "Emitido por el INVU; cierra la etapa", "INVU", "equipo"),

    # Etapa 9 — adopción
    ("E9.1", 9, "Acuerdo de adopción del Concejo Municipal", "Acuerdo de adopción",
     "Adopta el PR aprobado por el INVU, sin cambios sustanciales", "Concejo Municipal",
     "equipo"),
    ("E9.2", 9, "Publicación en La Gaceta", "Publicación oficial",
     "Aviso de adopción con la fecha desde la cual rigen las regulaciones; texto de los "
     "reglamentos según el formato de la Imprenta Nacional", "Municipalidad", "equipo"),
    ("E9.3", 9, "Versión oficial digital", "PDF y capas oficiales",
     "Publicados en el sitio municipal; carga al SNIT recomendada", "Municipalidad", "atlas"),
    ("E9.4", 9, "Transitorios operativos", "Transitorios",
     "Trámites en curso, certificados de uso de suelo vigentes", "Municipalidad",
     "calibrador"),

    # Seguimiento
    ("E10.1", 10, "Matriz de seguimiento del PR", "Matriz de seguimiento",
     "Indicador, línea base, meta, responsable y frecuencia", "Municipalidad", "calibrador"),
    ("E10.2", 10, "Informe periódico de avance", "Informe de avance",
     "A la Comisión y al Concejo", "Municipalidad", "equipo"),
    ("E10.3", 10, "Registro de certificados de uso de suelo y permisos", "Registro",
     "Certificados, permisos y usos no conformes para medir cumplimiento",
     "Municipalidad", "equipo"),
    # Etapa 4 — Diagnóstico territorial. El desglose la organiza por ejes, no por pasos:
    # cada eje produce sus análisis y sus mapas, y todos confluyen en el Mapa Unificado.
    ("E4.1", 4, "Eje social", "Síntesis social del Diagnóstico",
     "Población y proyecciones, estructura etárea, hogares, pobreza y vulnerabilidad, "
     "vivienda (déficit cuantitativo y cualitativo), asentamientos informales, servicios "
     "comunales", "Equipo consultor", "equipo"),
    ("E4.2", 4, "Eje físico-espacial", "Síntesis físico-espacial del Diagnóstico",
     "Uso actual del suelo, estructura urbana, tejido y morfología, espacio público, "
     "vialidad y movilidad, transporte público, servicios públicos, patrimonio",
     "Equipo consultor", "atlas"),
    ("E4.3", 4, "Eje económico", "Síntesis económica del Diagnóstico",
     "Estructura productiva, empleo, actividades por sector, turismo, mercado de suelo y "
     "valores, finanzas municipales", "Equipo consultor", "equipo"),
    ("E4.4", 4, "Eje político-institucional", "Síntesis político-institucional",
     "Capacidad municipal (planificación, control urbano, catastro), actores, instancias "
     "de coordinación, instrumentos vigentes", "Equipo consultor", "equipo"),
    ("E4.5", 4, "Eje jurídico", "Matriz normativa e inventario de restricciones",
     "Normativa nacional y local aplicable, regímenes especiales (ZMT, ASP, territorios "
     "indígenas, patrimonio), PR vigente, jurisprudencia de la Sala Constitucional",
     "Equipo consultor", "equipo"),
    ("E4.6", 4, "Eje ambiental", "Condicionantes ambientales y su superficie",
     "No se duplica: importa del EsIVA el IFA integrado, las amenazas, la recarga y "
     "vulnerabilidad y las áreas de protección", "Equipo ambiental", "calibrador"),
    ("E4.7", 4, "Talleres de diagnóstico participativo",
     "Memoria de participación (anexo del Diagnóstico)",
     "Talleres por distrito o sector y talleres con poblaciones en condición de "
     "vulnerabilidad; resultados sistematizados", "Municipalidad", "equipo"),
    ("E4.8", 4, "Unificar el Diagnóstico", "Mapa Unificado del Diagnóstico Territorial",
     "Síntesis por eje (potencialidades, limitantes, problemas), geodatabase y matriz de "
     "problemas y causas, que es la base del Pronóstico", "Equipo consultor", "calibrador"),
    # Etapa 6 — Propuesta. Son tres piezas que se entregan juntas: la PDU, los cinco
    # reglamentos obligatorios y el Atlas de la Propuesta.
    ("E6.1", 6, "Redactar la Política de Desarrollo Urbano", "Documento PDU",
     "Síntesis del Diagnóstico y modelo elegido, principios, visión, objetivos, ejes "
     "estratégicos, acciones e instrumentos de gestión del suelo, programa de "
     "implementación e indicadores de seguimiento", "Equipo consultor", "equipo"),
    ("E6.2", 6, "Reglamento de Zonificación", "Articulado del Reglamento de Zonificación",
     "Zonas, usos permitidos y condicionados, parámetros por zona; acá se integra el RDS "
     "del EsIVA", "Equipo consultor", "calibrador"),
    ("E6.3", 6, "Reglamento de Fraccionamientos y Urbanizaciones",
     "Articulado del Reglamento de Fraccionamientos y Urbanizaciones",
     "Lote mínimo, frentes, cesiones, vialidad interna, áreas públicas",
     "Equipo consultor", "calibrador"),
    ("E6.4", 6, "Reglamento de Mapa Oficial", "Articulado del Reglamento de Mapa Oficial",
     "Vías y áreas de uso público, coincidencia con catastro", "Equipo consultor", "atlas"),
    ("E6.5", 6, "Reglamento de Renovación Urbana",
     "Articulado del Reglamento de Renovación Urbana",
     "Áreas de Renovación Urbana (ARU) como capa superpuesta, no como uso de suelo",
     "Equipo consultor", "calibrador"),
    ("E6.6", 6, "Reglamento de Construcciones", "Articulado del Reglamento de Construcciones",
     "Alturas, retiros, cobertura y demás parámetros constructivos",
     "Equipo consultor", "calibrador"),
    ("E6.7", 6, "Armar el Atlas de la Propuesta", "Atlas de la Propuesta en PDF y shapefile",
     "Zonificación, Vialidad, Mapa Oficial, Renovación Urbana y Condicionantes "
     "ambientales; colores en los códigos RGB de la Tabla 3 de la Guía",
     "Equipo consultor", "calibrador"),
    ("E6.8", 6, "Fichas normativas por zona y cuadro de áreas",
     "Fichas por zona con parámetros y cuadro de áreas",
     "Una ficha por zona con sus parámetros; el cuadro de áreas cierra con la superficie "
     "del Área de Planificación", "Equipo consultor", "calibrador"),
    ("E6.9", 6, "Matriz de trazabilidad", "Matriz Diagnóstico → PDU → Reglamentos",
     "Cada norma debe poder rastrearse hasta un problema del Diagnóstico y hasta la "
     "política que la ordena", "Equipo consultor", "equipo"),
    ("E10.4", 10, "Revisión integral", "Revisión del PR",
     "Recomendada cada cinco años (recomendación del Manual, no plazo legal)",
     "Municipalidad", "equipo"),
]

# --------------------------------------------------------------------------------------
# Hitos de pago del cronograma de 18 meses
# --------------------------------------------------------------------------------------
# Un hito puede cubrir VARIOS entregables: el P5 cubre el 5 y el 6, el P6 el 7 y el 8, y el
# P7 el 9, el 10 y el 11. Antes el hito se guardaba dentro de un solo entregable, así que
# los demás salían sin pago y la numeración no cuadraba al leerla de corrido. Ahora la
# tabla manda y cada entregable que cubre un hito lo muestra, diciendo con cuáles lo comparte.
# (hito, mes, porcentaje, [entregables que cubre], condición de pago)
HITOS = [
    ("P1", 1, 10, [1], "Aprobación de la Comisión"),
    ("P2", 3, 10, [2], "Aprobación de la Comisión; revisión por etapa del INVU solicitada"),
    ("P3", 7, 15, [3], "Informe y atlas M1.1 a M1.9.02 aprobados por la Comisión"),
    ("P4", 8, 15, [4], "Documento, atlas M2 y memoria de talleres aprobados"),
    ("P5", 11, 10, [5, 6], "Modelo territorial y PDU validados por la Comisión"),
    ("P6", 13, 10, [7, 8], "EsIVA completo presentado en la plataforma de SETENA"),
    ("P7", 15, 15, [9, 10, 11],
     "Entrega de reglamentos y atlas, y respuestas a SETENA presentadas"),
    ("P8", 16, 5, [12], "Acta y matriz de respuestas entregadas"),
    ("P9", 18, 10, [13],
     "Expediente presentado; conviene retener una parte hasta atender las observaciones del INVU"),
]

# --------------------------------------------------------------------------------------
# Los 15 entregables formales (hitos de pago)
# --------------------------------------------------------------------------------------
# (numero, etapa, nombre, componentes, norma, revisa, depende, hito, mes, porcentaje, condicion)
ENTREGABLES = [
    (0, 1, "Expediente de inicio", "Comisión, área preliminar, presupuesto, TdR, contrato",
     "MAPRIOT 2025", "Concejo", [], None, None, None, None),
    (1, 2, "Plan de trabajo",
     "Marco metodológico, cronograma, plan de participación y comunicación, mapeo de actores",
     "MAPRIOT 2025", "Comisión", [0], "P1", 1, 10, "Aprobación de la Comisión"),
    (2, 2, "Mapa Base", "Geodatabase, Mapa Base, memoria", "Guía de Cartografía 2026",
     "Comisión / INVU por etapa", [1], "P2", 3, 10,
     "Aprobación de la Comisión; revisión por etapa del INVU solicitada"),
    (3, 3, "EsIVA Fase I — IFA", "Informe IFA, Atlas IFA, Matriz A, Mapa IFA Integrado",
     "DE 44710 Anexo 1", "Comisión (SETENA al final)", [2], "P3", 7, 15,
     "Informe y atlas M1.1 a M1.9.02 aprobados por la Comisión"),
    (4, 4, "Diagnóstico Territorial",
     "Documento por ejes, Atlas, Mapa Unificado, memoria de participación",
     "Ley 4240 art. 16; MAPRIOT 2025", "Comisión / INVU por etapa", [2, 3], "P4", 8, 15,
     "Documento, atlas M2 y memoria de talleres aprobados"),
    (5, 5, "Pronóstico Territorial",
     "Tendencias, escenarios, demanda de suelo, modelo territorial", "MAPRIOT 2025",
     "Comisión", [4], None, None, None, None),
    (6, 6, "Política de Desarrollo Urbano",
     "Principios, visión, objetivos, ejes, acciones, implementación, indicadores",
     "Ley 4240 art. 16.a; Guía PDU 2026", "Comisión", [5], "P5", 11, 10,
     "Modelo territorial y PDU validados por la Comisión"),
    (7, 6, "Borrador de zonificación", "Mapa y fichas por zona con parámetros",
     "Guía de Reglamentos 2026", "Comisión", [6, 3], None, None, None, None),
    (8, 3, "EsIVA Fases II y III — AAA y RDS",
     "Matrices B, C y D, capacidad de carga, cuadro de áreas, RDS", "DE 44710 Anexo 1",
     "Comisión", [7], "P6", 13, 10,
     "EsIVA completo presentado en la plataforma de SETENA"),
    (9, 3, "Presentación del EsIVA y viabilidad ambiental",
     "Expediente digital, declaración jurada, respuestas, resolución de VA", "DE 44710",
     "SETENA", [8], None, None, None, None),
    (10, 6, "Reglamentos de Desarrollo Urbano",
     "Zonificación, Fraccionamiento y Urbanizaciones, Mapa Oficial, Renovación Urbana, "
     "Construcciones (+ conexos)", "Ley 4240 art. 19 y ss.; Guía de Reglamentos 2026",
     "Comisión", [7, 8], "P7", 15, 15,
     "Entrega de reglamentos y atlas, y respuestas a SETENA presentadas"),
    (11, 6, "Atlas de la Propuesta",
     "Zonificación, Vialidad, Mapa Oficial, ARU, condicionantes; PDF + shapefile",
     "Guía de Cartografía 2026", "Comisión", [10], None, None, None, None),
    (12, 7, "Audiencia Pública",
     "Aviso en La Gaceta, expediente público, acta, matriz de respuestas, informe de ajustes",
     "Ley 4240 art. 17.1", "Concejo", [9, 10, 11], "P8", 16, 5,
     "Acta y matriz de respuestas entregadas"),
    (13, 8, "Expediente de revisión INVU y aprobación",
     "Solicitud, expediente digital, autoevaluación de criterios mínimos, subsanaciones, "
     "oficio de aprobación", "Ley 4240 art. 17.2; MAPRIOT 2025", "INVU", [12], "P9", 18, 10,
     "Expediente presentado; conviene retener una parte hasta atender las observaciones "
     "del INVU"),
    (14, 9, "Adopción, publicación y seguimiento",
     "Acuerdo del Concejo, publicación en La Gaceta, versión oficial digital, matriz de "
     "seguimiento", "Ley 4240 art. 17.3-4", "Concejo", [13], None, None, None, None),
]

# --------------------------------------------------------------------------------------
# Bloques y componentes cartográficos
# --------------------------------------------------------------------------------------
BLOQUES = [
    ("0", "Mapa Base", 2, "🗺", "La capa sobre la que se montan el EsIVA, el Diagnóstico y "
     "la Propuesta."),
    ("1", "Variable ambiental (EsIVA)", 3, "🌱", "Los cinco componentes del IFA "
     "(Geológico, Biológico, Edafológico, Cambio climático y Antropoaptitud), su "
     "integración, el sobreuso ambiental y las condicionantes ambientales."),
    ("2", "Diagnóstico", 4, "🔍", "Seis ejes de lectura del territorio; el ambiental no se "
     "duplica, importa el IFA."),
    ("3", "Pronóstico", 5, "🔮", "Escenarios y modelo territorial elegido."),
    ("4", "Propuesta", 6, "📐", "Zonificación, vialidad, mapa oficial y condicionantes "
     "normativas."),
    ("5", "Seguimiento", 10, "📊", "Reservado para los mapas de seguimiento del plan "
     "adoptado."),
]

COMPONENTES = [
    ("0.0", "0", "Mapa Base"),
    # 2026-12-05: el mapa de síntesis (antes M0.9.01) se renumeró a M0.1.01 en algún punto
    # anterior, pero este componente se quedó en "0.9" — como `componente` se deriva del
    # propio código ("0.1"), ese mapa no calzaba con ningún componente de esta lista y
    # quedaba invisible (ni en la pestaña Mapas ni en la Matriz PR). Corregido.
    ("0.1", "0", "Síntesis del Mapa Base"),
    # 2026-12-02: renombrados según la Matriz de entregables cartográficos — Geoaptitud,
    # Bioaptitud y Edafoaptitud pasan a Geológico, Biológico y Edafológico. Antropoaptitud
    # (antes 1.4) corre a 1.6 para dejarle el puesto a los dos componentes nuevos que pide
    # la matriz: Cambio climático (1.4) y Sobreuso ambiental y PRAI (1.5). Confirmado con
    # el usuario.
    ("1.1", "1", "Geológico"),
    ("1.2", "1", "Biológico"),
    ("1.3", "1", "Edafológico"),
    ("1.4", "1", "Cambio climático"),
    ("1.5", "1", "Sobreuso ambiental y PRAI"),
    ("1.6", "1", "Antropoaptitud"),
    ("1.9", "1", "Síntesis ambiental"),
    ("2.1", "2", "Eje social"),
    ("2.2", "2", "Eje físico-espacial"),
    ("2.3", "2", "Eje económico"),
    ("2.4", "2", "Eje político-institucional"),
    ("2.5", "2", "Eje jurídico"),
    ("2.9", "2", "Síntesis del Diagnóstico"),
    ("3.1", "3", "Tendencias"),
    ("3.2", "3", "Escenarios"),
    ("3.3", "3", "Demanda de suelo"),
    ("3.9", "3", "Modelo territorial"),
    ("4.1", "4", "Zonificación"),
    ("4.2", "4", "Vialidad"),
    ("4.3", "4", "Mapa Oficial"),
    ("4.4", "4", "Renovación Urbana"),
    ("4.5", "4", "Condicionantes normativas"),
    ("4.9", "4", "Síntesis de la Propuesta"),
]

# --------------------------------------------------------------------------------------
# Índice maestro de mapas
# --------------------------------------------------------------------------------------
# (codigo, nombre, etapa, resuelve, atlas_id, guia_invu, condicion, observacion)
#
# `resuelve`  : atlas | calibrador | equipo
# `atlas_id`  : el id con el que el atlas ya produce ese mapa, o None si todavía no.
#               Varios códigos pueden apuntar al mismo id: el atlas resuelve con un solo
#               mapa lo que el índice separa (p. ej. amenaza sísmica e inundación).
# `guia_invu` : es uno de los mapas mínimos de la Guía de Cartografía 2026.
# `condicion` : "si aplica" cuando depende del cantón.
MAPAS = [
    # ---- Bloque 0 · Mapa Base
    # Antes M0.0.07 (cobertura vegetal) vivía aquí; se movió a M1.2.02 (Bioaptitud).
    # El antiguo M0.9.01 (síntesis del bloque) se renumeró a M0.1.01.
    ("M0.0.01", "Localización y Área de Planificación", 2, "atlas", "base_limites",
     False, None, "Solo el cantón y su ubicación en el país, sobre imagen satelital"),
    ("M0.0.02", "División político-administrativa y localidades", 2, "atlas", "base_distritos",
     True, None, ""),
    ("M0.0.03", "Topografía: DEM y curvas de nivel", 2, "atlas", "base_curvas",
     True, None, "El atlas dibuja las curvas; el DEM hay que conseguirlo aparte"),
    ("M0.0.04", "Hidrografía y cuerpos de agua", 2, "atlas", "base_hidrica",
     True, None, ""),
    ("M0.0.05", "Infraestructura vial, vías férreas y puentes", 2, "atlas", "base_vial",
     True, None, ""),
    ("M0.0.06", "Desarrollo urbano", 2, "atlas", "uso_urbano", True, None,
     "Se reutiliza en Antropoaptitud (M1.4.02) con el mismo nombre y la misma lámina"),
    ("M0.0.08", "Áreas de riesgo conocidas", 2, "atlas", "amenazas_condicionantes",
     True, None, "Reúne deslizamientos, fallas e inundación: así lo pide el nombre del mapa"),
    ("M0.0.09", "Áreas Bajo Régimen Especial (ABRE)", 2, "atlas", "base_areas_protegidas",
     True, None, ""),
    ("M0.0.10", "Mosaico catastral", 2, "atlas", "base_catastro",
     False, None, "Predios del Registro Inmobiliario (SIRI/SNIT) sobre relieve"),
    ("M0.0.11", "Ortofoto u ortomosaico de dron", 2, "equipo", None,
     False, None, "Vuelo propio en zonas urbanas o costeras de detalle"),
    # Capas de apoyo del Mapa Base: armadas en el atlas pero sin código M oficial (no son
    # mapas del índice maestro). Correlativo 20+ para que se vea que son extras, no parte de
    # la secuencia oficial 01-11. Zona marítimo terrestre acompaña a ABRE (M0.0.09): ambas
    # son zonas de régimen especial.
    ("M0.0.A1", "Zona marítimo terrestre", 2, "atlas", "base_zmt", False, None,
     "Delimitación de la ZMT (zona pública de 50 m y zona restringida de 150 m) donde el "
     "cantón es costero. Régimen especial, complementa ABRE (M0.0.09)"),
    ("M0.0.A2", "Edificaciones", 2, "atlas", "base_edificaciones", False, None,
     "Huella de edificaciones del cantón; capa base de apoyo para lectura urbana y catastral"),
    ("M0.1.01", "Mapa Base integrado", 2, "atlas", "base_cartografica",
     False, None, "Síntesis del bloque"),

    # ---- Bloque 1 · Geológico
    # 2026-12-01: según el Índice_Maestro_PlanRegulador.xlsx, Geoaptitud había quedado sin
    # código M1.1.0X por factor, solo con la síntesis (M1.1.90) oficial.
    # 2026-12-02: corregido a pedido del usuario, por coherencia con el resto de la
    # cartografía — "M" significa Mapa, y cada factor de abajo SÍ es un mapa real del
    # índice maestro (igual que M1.3.01-03 en Edafológico), no un simple insumo. La regla
    # que se queda, pareja en todo el índice: un mapa con contenido propio lleva "M"; una
    # capa que es puro insumo/apoyo de OTRO mapa (como Pendientes M1.1.A1 y Deslizamientos
    # M1.1.A2, fusionada dentro de Movimientos en masa) se queda sin "M". Los 15 factores
    # siguen agrupados en 3 subtítulos (Geodinámico externo / Recurso hídrico / Amenazas
    # naturales — ver SUBGRUPOS_MAPA en app.js, también actualizado con los códigos M).
    #
    # Geodinámico externo
    ("M1.1.01", "Geología", 3, "atlas", "geo_litopetrofisico", False, None,
     "Litología, estratigrafía y estructuras geológicas. Falta la geología de la DGM"),
    ("M1.1.02", "Geomorfología", 3, "atlas", "geo_geodinamica", False, None,
     "Unidades geomorfológicas y procesos geodinámicos. Hoy esta lámina también trae "
     "pendiente, relieve relativo, densidad de drenaje, erosión y sedimentación "
     "combinados; falta separarlos en sus propias láminas (1.1.03 a 1.1.05)"),
    ("M1.1.03", "Densidad de drenaje", 3, "atlas", "geo_densidad_drenaje", False, None,
     "Kilómetros de cauce por km², en cuadrícula de 1 km². Factor del IFA geológico: donde "
     "la red es densa el terreno evacúa rápido (más escorrentía y erosión, menos "
     "infiltración). 2027-01-01: se construyó la lámina; antes venía combinada dentro de "
     "M1.1.02 Geomorfología y el índice la prometía suelta sin que el atlas la dibujara. "
     "Hereda lo que el IGN tenga mapeado: las quebradas intermitentes sin levantar no suman"),
    ("M1.1.04", "Erosión activa", 3, "equipo", None, False, None,
     "Erosión laminar, cárcavas, grietas, cicatrices y surcos. 2027-01-01: pasa de 'lo "
     "resuelve el atlas' a 'lo resuelve el equipo', porque no se deriva de ninguna capa "
     "nacional: son procesos que se identifican uno por uno sobre ortofoto reciente "
     "(fotointerpretación) y se verifican en campo con el geólogo. El atlas aporta el "
     "apoyo —pendientes (M1.1.A1), geomorfología (M1.1.02) y densidad de drenaje "
     "(M1.1.03)— pero el trazo de cada proceso lo levanta el equipo"),
    ("M1.1.05", "Sedimentación activa", 3, "equipo", None, False, None,
     "Conos de talus, abanicos aluviales, deltas y barras de sedimentación. 2027-01-01: "
     "igual que M1.1.04, pasa a 'lo resuelve el equipo'. Son formas que se delimitan por "
     "fotointerpretación y campo; no hay capa publicada de donde sacarlas"),
    # Recurso hídrico
    ("M1.1.06", "Vulnerabilidad de acuíferos", 3, "atlas", "geo_hidrogeologico", False,
     None, "Susceptibilidad de contaminación de aguas subterráneas. Método GOD; "
     "requiere criterio SENARA"),
    # Recarga acuífera YA tiene lámina real en el atlas (geo_recarga). El enlace se había
    # perdido en la reorganización del 2026-12-01 al reescribir el bloque desde el Excel
    # (la columna "ID en el atlas" del Excel trae aquí el NOMBRE del factor, no el id de la
    # capa, así que el enlace había que recuperarlo del catálogo, no borrarlo).
    ("M1.1.07", "Recarga acuífera", 3, "atlas", "geo_recarga", False, None,
     "Áreas de recarga y potencial de infiltración. El Anexo 1 exige el método de "
     "Schosinsky (2006) con pruebas de infiltración de campo; se aproxima con datos "
     "nacionales (pendiente del DEM, cobertura, zona de vida y una clasificación propia "
     "de textura por suborden de suelo), sin pruebas de infiltración reales ni el balance "
     "mensual completo"),
    ("M1.1.08", "Protección de ríos y quebradas", 3, "atlas", "geo_proteccion_rios",
     False, None,
     "Área de protección legal del art. 33 inc. b de la Ley Forestal, calculada sobre la "
     "red hídrica: 15 m a cada lado en terreno plano u ondulado y 50 m donde la pendiente "
     "pasa del 40 %. 2027-01-01: se construyó la lámina (antes el índice la prometía y el "
     "atlas no la dibujaba). Es punto de partida para campo, no deslinde: el cauce del IGN "
     "1:5.000 viene generalizado y la pendiente sale de un modelo de ~30 m. El caso urbano "
     "de 10 m queda fuera porque depende del límite urbano que fija el propio plan"),
    ("M1.1.09", "Protección de nacientes", 3, "atlas", "geo_proteccion_nacientes",
     False, None,
     "Área de protección legal del art. 33 inc. a de la Ley Forestal: radio de 100 m "
     "alrededor de cada naciente. 2027-01-01: se construyó la lámina a partir del registro "
     "de concesiones de la Dirección de Agua. Salen solo las nacientes CONCESIONADAS, que "
     "son el piso: completar con el inventario de la ASADA y del AyA y con campo"),
    # Radios operativos de pozos también tiene lámina real (geo_radios_pozos); mismo caso
    # que 1.1.07: el enlace se recupera del catálogo, no se inventa.
    ("M1.1.10", "Radios operativos de pozos", 3, "atlas", "geo_radios_pozos", False, None,
     "Ubicación de pozos y manantiales según el registro de concesiones de agua subterránea "
     "de la Dirección de Agua (MINAE)"),
    # Amenazas naturales
    ("M1.1.11", "Sismicidad local", 3, "atlas", "amenaza_fallas", False, None,
     "Densidad sísmica (sismos/km²); solo fallas del cuaternario (IGN) como proxy, la "
     "sismicidad real (RSN/UCR) no está disponible en WFS público"),
    # 2026-12-02: según la Matriz de entregables cartográficos, Deslizamientos (M1.1.A2) se
    # fusiona acá como insumo (el inventario de deslizamientos registrados complementa la
    # susceptibilidad Mora-Vahrson); geo_estabilidad gana por fin insumos reales.
    ("M1.1.12", "Movimientos en masa", 3, "atlas", "geo_estabilidad", False, None,
     "Susceptibilidad a deslizamientos y procesos de remoción en masa (Mora-Vahrson; "
     "requiere DEM y lluvia) junto con el inventario de deslizamientos y coronas "
     "registrados (fusionado desde M1.1.A2)"),
    ("M1.1.13", "Amenaza volcánica", 3, "equipo", None, False, "si aplica",
     "Áreas potencialmente afectadas por actividad volcánica (OVSICORI/UNA); no "
     "disponible en WFS público al 2026-11"),
    ("M1.1.14", "Tsunamis", 3, "equipo", None, False, "si aplica",
     "Potencial afectación en zonas costeras; requiere línea de costa multitemporal y "
     "cotas SINAMOT"),
    ("M1.1.15", "Inundación", 3, "atlas", "amenaza_inundacion", False, None,
     "Áreas susceptibles a inundación"),
    # Capa de apoyo adicional: Pendientes (geo_pendientes) está armada en el atlas pero NO es
    # uno de los 15 factores que lista el Excel (va aparte, con su propio subtítulo, para no
    # pretender que es un factor del índice maestro). Antes de la reorganización del
    # 2026-12-01 ocupaba el slot M1.1.03 como arreglo temporal; al alinear con el Excel ese
    # slot pasó a ser "Densidad de drenaje", así que Pendientes se re-ubica aquí, al final,
    # sin código M, para no perderla.
    ("M1.1.A1", "Pendientes", 3, "atlas", "geo_pendientes", False, None,
     "Pendiente del terreno en las cinco clases del Anexo 1 del Decreto Ejecutivo 44710 "
     "(0-5, 5-15, 15-30, 30-60 y más de 60 %), calculada del modelo de elevación por el "
     "método de Horn. Capa de apoyo (no es un factor con código del índice maestro)"),
    ("M1.1.A2", "Deslizamientos", 3, "atlas", "amenaza_deslizamientos", False, None,
     "Inventario de deslizamientos y coronas YA OCURRIDOS, según el registro de la CNE. "
     "Capa de apoyo de M1.1.12 Movimientos en masa, que es otra cosa: el modelo de "
     "SUSCEPTIBILIDAD (Mora-Vahrson) sobre todo el cantón, haya ocurrido algo ahí o no. "
     "Estuvo fusionada dentro de M1.1.12 del 2026-12-02 al 2027-01-01; se separa de nuevo "
     "porque el inventario es el que se valida en campo y el que sustenta el modelo"),
    ("M1.1.90", "IFA Geológico", 3, "atlas", "geo_integrado", False, None,
     "Síntesis del componente; integra los 15 factores anteriores (M1.1.01 a M1.1.15), "
     "más Pendientes (M1.1.A1) y Deslizamientos (M1.1.A2), que son insumos de apoyo sin "
     "código M propio"),

    # ---- Bloque 1 · Bioaptitud
    # Zonas de vida (antes M1.5.02, Cambio climático) y Cobertura vegetal (antes M0.0.07,
    # Mapa Base) se reubican aquí. "Categorías de manejo" y "Corredores biológicos y
    # conectividad" se renombran y renumeran. Se agrega M1.2.05 (hábitat de especies), nuevo.
    # 2026-12-01: confirmado con el usuario, citando el documento fuente (Lineamientos
    # 4.1 "Tipo de Cobertura Vegetal" y 4.2 "Categorías de Manejo" de la Ley Orgánica del
    # Ambiente N.º 7554): M1.2.03 "Categorías de manejo" es bio_categorias_manejo (áreas
    # protegidas por su categoría legal: parques nacionales, zonas protectoras, etc. — NO
    # bio_biotopos, que el Índice_Maestro_PlanRegulador.xlsx había apuntado por error de
    # captura en esa celda). Los biotopos sensibles (manglares, bosque ripario, humedales)
    # son del Lineamiento 4.1, por eso se fusionaron como insumo dentro de M1.2.02
    # "Cobertura vegetal" (uso_cobertura ya trae el Registro Nacional de Humedales);
    # bio_biotopos queda en el catálogo solo por compatibilidad, marcado como fusionado.
    # 2026-12-02: Zonas de vida (antes aquí, M1.2.01) se trasladó al nuevo componente IFA
    # Cambio Climático — ver M1.4.01, más abajo.
    ("M1.2.02", "Cobertura vegetal", 3, "atlas", "uso_cobertura",
     True, None,
     "Cobertura forestal 2023 del SINAC (reemplaza a MAF2020, retirada el 21-nov-2026): "
     "bosque maduro, secundario, deciduo, manglar, yolillal y plantación forestal. Incluye "
     "también el Registro Nacional de Humedales (biotopos sensibles: manglares, bosque "
     "ripario, marismas) del Lineamiento 4.1; no cubre pasto, cultivo ni urbano como sí "
     "hacía MAF2020"),
    ("M1.2.03", "Categorías de manejo", 3, "atlas", "bio_categorias_manejo",
     False, None,
     "Áreas protegidas por su categoría de manejo legal (Ley Orgánica del Ambiente N.º "
     "7554, Lineamiento 4.2): parques nacionales, reservas biológicas, refugios, zonas "
     "protectoras, etc., y las limitantes de uso del suelo que implica cada categoría."),
    ("M1.2.04", "Corredores biológicos y conectividad", 3, "atlas", "bio_corredores",
     False, None,
     "Red nacional de corredores biológicos (SINAC), que conecta áreas silvestres "
     "protegidas y biotopos sensibles entre sí"),
    ("M1.2.05", "Hábitat de especies amenazadas o endémicas (biodiversidad)", 3, "atlas",
     "bio_gbif_amenazadas", False, None,
     "No es un mapa de hábitat (no existe esa capa oficial en el país): son registros "
     "puntuales de presencia dentro del cantón, de dos fuentes — especies en categoría "
     "CR/EN/VU de la Lista Roja UICN (GBIF, incluye los de CRBio) y árboles endémicos de "
     "Costa Rica evaluados en la Lista Roja (Geovisor del Grupo de Árboles Amenazados, "
     "arboles-costarica-listaroja.shinyapps.io)"),
    ("M1.2.90", "IFA Biológico", 3, "atlas", "ifa_bioaptitud",
     False, None, "Síntesis del componente"),

    # ---- Bloque 1 · Edafoaptitud
    # 2026-11-30: M1.3.01 cambia de "Unidades de suelo" (eda_tipo_suelo) a "Uso actual de la
    # tierra", ahora con dato real (eda_uso_actual, une bosque/urbano/cultivo). M1.3.03 se
    # renombra de "Limitantes edáficas" a "Potencial agrícola por fertilidad" para que el
    # nombre calce con lo que su atlas_id (eda_fertilidad) de verdad trae — "Limitantes
    # edáficas" (erosión, drenaje, profundidad, pedregosidad) no tiene todavía una capa propia
    # y queda pendiente, sin código por ahora.
    ("M1.3.01", "Uso actual de la tierra", 3, "atlas", "eda_uso_actual",
     False, None,
     "Bosque, urbano y cultivo, uniendo capas nacionales del IGN/SNIT y SINAC. No es "
     "cobertura completa (pastos y otros usos no mapeados quedan fuera) ni mapa de "
     "conflicto de uso (eso compararía esto contra la capacidad de uso). 2026-12-02: según "
     "la Matriz de entregables, se mantiene además como insumo de Sobreuso ambiental "
     "actual (M1.5, pendiente de incorporar)."),
    ("M1.3.02", "Capacidad de uso de las tierras", 3, "atlas", "eda_capacidad_uso",
     False, None,
     "DE 23214-MAG-MIRENEM donde hay levantamiento municipal (Montes de Oca, Liberia); "
     "en el resto del país, aproximada por orden de suelo MAG/INTA-ITCR 2015 (no sustituye "
     "el estudio oficial completo, que pide también pendiente, profundidad, drenaje y "
     "erosión a nivel nacional)."),
    ("M1.3.03", "Potencial agrícola por fertilidad", 3, "atlas", "eda_fertilidad",
     False, None,
     "Suelos con mayor potencial agrícola según sus condiciones de fertilidad, real donde "
     "hay levantamiento municipal (Montes de Oca, Liberia) y aproximado por orden de suelo "
     "en el resto del país."),
    # Capas de apoyo de Edafológico: taxonomía del suelo y cultivos, armadas en el atlas,
    # sin código M (son insumos que sustentan los mapas edáficos, no mapas del índice).
    # 2026-12-02: según la Matriz de entregables, Órdenes y Subórdenes se fusionan como
    # atributo dentro de la nueva "Tipos de suelo" (M1.3.A4) — se dejan aquí solo por
    # compatibilidad con selecciones anteriores.
    ("M1.3.A1", "Órdenes del suelo", 3, "atlas", "eda_tipo_suelo", False, None,
     "Órdenes taxonómicos del suelo (MAG/INTA-ITCR); fusionado dentro de Tipos de suelo "
     "(M1.3.A4). Capa de apoyo"),
    ("M1.3.A2", "Suborden del suelo", 3, "atlas", "eda_suborden", False, None,
     "Subórdenes del suelo (mayor detalle que los órdenes); fusionado dentro de Tipos de "
     "suelo (M1.3.A4). Capa de apoyo"),
    ("M1.3.A3", "Cultivos", 3, "atlas", "uso_cultivos", False, None,
     "Áreas de cultivo del cantón; complementa el uso actual de la tierra y la lectura "
     "edáfica. Capa de apoyo. 2026-12-02: la Matriz de entregables la traslada "
     "conceptualmente al diagnóstico productivo; se deja acá mientras ese bloque se "
     "define."),
    # Nueva (2026-12-02, Matriz de entregables): "Tipos de suelo / zonificación
    # edafológica" — fusiona Órdenes (M1.3.A1) y Subórdenes (M1.3.A2) en un solo mapa: el
    # mismo archivo nacional trae ambos campos, se colorea por suborden (detalle) y el
    # orden queda como atributo en la etiqueta.
    ("M1.3.A4", "Tipos de suelo (zonificación edafológica)", 3, "atlas", "eda_tipos_suelo",
     False, None,
     "Suborden del suelo (39 categorías, MAG/INTA-ITCR 2015) con su orden taxonómico como "
     "atributo visible en cada etiqueta. Fusión de Órdenes y Subórdenes. Capa de apoyo"),
    ("M1.3.90", "IFA de Aspectos Edafológicos", 3, "atlas", "eda_integrado",
     False, None, "Síntesis del componente"),

    # ---- Bloque 1 · Cambio climático (nuevo, 2026-12-02, Matriz de entregables)
    # Zonas de vida (antes M1.2.01, Biológico) se traslada aquí como insumo/mapa aparte.
    # Los otros tres son "Incorporar" según la matriz: no hay fuente de datos disponible
    # todavía (afectación por nivel del mar, sequía/desertificación, escenarios de cambio
    # climático requieren modelos/series que no están en WFS público al 2026-12), así que
    # quedan como tareas del equipo, sin mapa en el atlas por ahora.
    ("M1.4.01", "Zonas de vida (Holdridge)", 3, "atlas", "zonas_vida",
     False, None, "Mapa aparte, además de usarse como insumo de M1.4.90 IFA Cambio "
     "Climático. Trasladado desde M1.2.01 (Biológico) el 2026-12-02"),
    ("M1.4.02", "Afectación por aumento del nivel del mar", 3, "equipo", None, False,
     "si aplica", "Zonas costeras bajas expuestas a inundación por aumento del nivel del "
     "mar; requiere modelo de elevación costera y escenarios IPCC, no disponible en WFS "
     "público al 2026-12"),
    ("M1.4.03", "Sequía y desertificación", 3, "equipo", None, False, None,
     "Áreas con riesgo de sequía/desertificación; requiere series climáticas históricas "
     "y balance hídrico, no disponible en WFS público al 2026-12"),
    ("M1.4.04", "Escenarios de cambio climático", 3, "equipo", None, False, None,
     "Proyecciones climáticas (temperatura, precipitación) para el cantón; requiere datos "
     "de downscaling del IMN/CRRH, no disponible en WFS público al 2026-12"),
    ("M1.4.90", "IFA Cambio Climático", 3, "equipo", None, False, None,
     "Síntesis del componente; pendiente de armar hasta tener al menos una de las capas "
     "nuevas además de Zonas de vida"),

    # ---- Bloque 1 · Sobreuso ambiental y PRAI (nuevo, 2026-12-02, Matriz de entregables)
    # Los tres son "Incorporar" según la matriz, ninguno existe todavía. Sobreuso ambiental
    # se construiría comparando M1.3.01 (uso actual) contra la capacidad/aptitud de los
    # otros componentes del IFA; el PRAI y la Matriz Síntesis dependen de que el sobreuso
    # ya exista. Quedan documentados como tareas del equipo.
    ("M1.5.01", "Sobreuso ambiental actual", 3, "equipo", None, False, None,
     "Compara el uso actual de la tierra (M1.3.01) contra la capacidad/aptitud de los "
     "componentes del IFA; insumo base del PRAI. Por armar"),
    ("M1.5.02", "PRAI: áreas de readecuación, ajuste e incentivos", 3, "equipo", None,
     False, "cuando corresponda",
     "Áreas donde el uso actual excede la aptitud (sobreuso) y requieren medidas de "
     "readecuación, ajuste o incentivos; depende de M1.5.01"),
    ("M1.5.03", "Matriz Síntesis ambiental", 3, "equipo", None, False, None,
     "Producto documental (no es una lámina cartográfica): resume los hallazgos de los "
     "cinco componentes del IFA y el sobreuso ambiental"),

    # ---- Bloque 1 · Antropoaptitud
    # 2026-12-01: según el Índice_Maestro_PlanRegulador.xlsx, Antropoaptitud queda en solo
    # 4 códigos (sin los 8 que traía antes). Lo que se cayó (Desarrollo urbano,
    # Infraestructura y servicios, Áreas de administración especial, Ocupación futura) no
    # pierde su mapa: sigue disponible por sus otros códigos (M0.0.06, M2.2.08-10,
    # M0.0.09/M2.5.01) o, Ocupación futura, como tarea del equipo sin código numerado
    # todavía. 2026-12-02: corre de M1.4 a M1.6 (Matriz de entregables, confirmado con el
    # usuario) para dejarle el puesto a Cambio climático (M1.4) y Sobreuso/PRAI (M1.5).
    # 2026-12-02 (segunda entrega de la matriz, Bloque M2 Diagnóstico): se desarma el
    # componente. M1.6.90 (síntesis) se retira como lámina independiente — ya no hace
    # falta, porque M1.6.02, M1.6.03 y 1.6.20 se redistribuyen hacia el Diagnóstico y la
    # cartografía base. M1.6.01 "Uso actual del suelo" no viene en esta entrega de la
    # matriz, así que se deja como estaba (sin insumo propio todavía).
    ("M1.6.01", "Uso actual del suelo", 3, "atlas", "ant_uso_antropico", False, None,
     "Factor de antropoaptitud: grado de intervención del suelo (urbano, cultivos, "
     "cobertura natural) con áreas protegidas y patrimonio encima como restricción. "
     "2027-01-01: se le asigna la lámina que ya existía en el atlas (ant_uso_antropico); "
     "antes el índice lo daba por resuelto por el atlas y no se dibujaba nada. No repite a "
     "M2.2.01, que es el uso predio a predio del Diagnóstico, ni a M1.3.01, que es la "
     "cobertura de la tierra para lo edafológico."),
    ("M1.6.02", "Patrimonio arqueológico e histórico", 3, "atlas", "patrimonio_arqueologico",
     False, None,
     "Sitios del MNCR con área de influencia de 500 m. Sitios arqueológicos, "
     "históricos, científicos y culturales. 2026-12-02: la Matriz de entregables lo "
     "conserva, mostrado además como condicionante (insumo de M1.9.02 Condicionantes "
     "ambientales): los sitios con su área de influencia de 500 m restringen el uso del "
     "suelo alrededor."),
    # 2026-12-02: según la Matriz de entregables, se fusiona con la cartografía base — la
    # Red vial de M0.0.05 ya trae exactamente los mismos insumos (Red vial cantonal y
    # nacional MOPT), así que no hay nada nuevo que agregar allá; este código se retira
    # como lámina independiente y queda apuntando al mismo atlas_id de M0.0.05.
    ("M1.6.03", "Infraestructura vial", 3, "atlas", "ant_vialidad",
     False, None, "Factor de antropoaptitud: accesibilidad vial por anillos de distancia "
     "a la red existente (100 m, 300 m, 1 km). Lo ya servido por una vía está intervenido "
     "y es menos frágil. 2026-12-02 a 2027-01-01 estuvo fusionada con M0.0.05, pero las "
     "dos láminas responden preguntas distintas: M0.0.05 es el INVENTARIO de la red (qué "
     "vías hay, dónde) y esta es el FACTOR IFA (qué tan accesible es cada punto del "
     "cantón). Se separan de nuevo; el atlas ya tenía armado el mapa (ant_vialidad)."),
    ("M1.6.04", "Paisaje y presión", 3, "atlas", "ant_paisajismo",
     False, None,
     "Requiere cuencas visuales desde miradores. Unidades paisajísticas y "
     "valoración del potencial paisajístico."),
    # 2026-12-02: según la Matriz de entregables, se reclasifica como insumo de "uso
    # actual / sobreuso" en vez de capa de apoyo de Antropoaptitud — complementa tanto
    # M1.3.01 (Uso actual de la tierra) como M1.5.01 (Sobreuso ambiental actual, pendiente
    # de armar), con la mirada antrópica (uso + restricciones) que esas dos capas no traen
    # todavía. Se mueve de "1.6.20" a este código, cerca de Sobreuso.
    ("M1.5.A1", "Uso antrópico (capa combinada)", 3, "equipo", None, False, None,
     "Insumo de apoyo de Sobreuso ambiental actual (M1.5.01): cruza el uso del suelo con "
     "las restricciones antrópicas. 2027-01-01: deja de tener lámina propia en el atlas. "
     "La que usaba (ant_uso_antropico) pasó a M1.6.01, que es el mapa OFICIAL de ese mismo "
     "factor; mantener las dos apuntando a la misma imagen era imprimir la lámina dos veces "
     "con dos códigos. Acá el trabajo que queda es el cruce contra la capacidad de uso, que "
     "es lo que convierte 'uso antrópico' en 'sobreuso', y eso lo arma el equipo"),
    # 2026-12-02: según la Matriz de entregables, se retira como lámina independiente — ya
    # no hace falta como síntesis propia de Antropoaptitud, porque sus factores se
    # redistribuyeron (M1.6.02 a condicionantes, M1.6.03 a cartografía base, 1.6.20/M1.5.A1
    # a uso actual/sobreuso). Se deja documentada solo por compatibilidad.
    ("M1.6.90", "IFA Antropoaptitud (retirada como lámina independiente)", 3, "atlas",
     "ant_integrado", False, None,
     "Síntesis del componente. Retirada como lámina independiente desde el 2026-12-02; "
     "se deja en el catálogo solo por compatibilidad con selecciones anteriores."),

    # ---- Bloque 1 · Síntesis ambiental
    ("M1.9.01", "IFA Integrado", 3, "atlas", "ifa_integrado",
     False, None, "Síntesis del bloque; se reutiliza en los bloques 2 y 4 con este mismo código"),
    ("M1.9.02", "Condicionantes ambientales", 3, "atlas", "amb_condicionantes",
     False, None, "Cierre del EsIVA: dónde el ambiente pone condiciones al uso del suelo, "
     "leyendo junto lo protegido por ley, lo restringido por el recurso hídrico y lo "
     "amenazado. Hasta el 2027-01-01 compartía lámina con M0.0.08, que es otra cosa: el "
     "inventario de amenazas conocidas del Mapa Base. Se reutiliza en los bloques 2 y 4"),
    ("M1.9.03", "Compatibilidad zonificación × IFA (AAA)", 6, "calibrador", None,
     False, None, "Matriz C; requiere el borrador de zonificación M4.1.01"),
    ("M1.9.04", "Capacidad de carga por sector", 6, "calibrador", None,
     False, None, "AAA; el calibrador ya calcula agua, saneamiento y densidad por zona"),

    # ---- Bloque 2 · Eje social
    # 2026-12-05 (tercera pasada): el usuario aclaró el formato de "mapa de apoyo": SÍ llevan
    # "M" (no se les quita), pero con un código no exacto terminado en "00", compartido por
    # todos los mapas de apoyo de un mismo componente (se distinguen entre sí solo por el
    # nombre, con "(apoyo)" al final). Reemplaza el esquema de la segunda pasada de hoy
    # (sin "M", numerado "X.X.2X"), que el usuario corrigió porque el PNG exportado los
    # mostraba sin "M".
    #  DAE-001 Diagnóstico de Población  -> M2.1.01 + M2.1.02 (población total/distribución
    #                                       y tasas de crecimiento, ambas nombradas en el
    #                                       propio texto del entregable)
    #  DAE-002 Análisis Cultural y Social -> M2.1.03 (antes M2.1.05; se corre para que los
    #                                       tres oficiales del eje queden contiguos)
    # Pobreza/NBI y Déficit de vivienda no los pide ningún DAE del eje social como
    # entregable con nombre propio: quedan de apoyo (banda M2.1.A). La síntesis interna del eje
    # tampoco es un DAE: también de apoyo, en la banda M2.1.A, paso previo a M2.9.01, que sí es oficial.
    ("M2.1.01", "Densidad de población", 4, "atlas", "soc_densidad", False, None,
     "Junto con M2.1.02, corresponde a DAE-001 'Diagnóstico de Población' (Tabla 11, "
     "MAPRIOT): población total y distribución por edad/sexo salen de la estimación "
     "INEC 2022 por distrito; urbana/rural, de la UGM 2025."),
    ("M2.1.02", "Crecimiento y proyección de población por distrito", 4, "atlas", "soc_crecimiento",
     False, None,
     "Es la tasa de crecimiento intercensal del INEC por distrito (no una "
     "proyección futura independiente: el INEC no publica series de tiempo "
     "distritales adicionales). Junto con M2.1.01, corresponde a DAE-001."),
    ("M2.1.03", "Análisis cultural y social del territorio", 4, "equipo", None,
     False, None,
     "Corresponde a DAE-002 'Análisis Cultural y Social del Territorio' (Tabla 11, "
     "MAPRIOT): prácticas culturales dominantes, sitios históricos, estructura "
     "social, actores clave (comunales y económicos) y, donde existan, territorios "
     "indígenas. Es sobre todo un informe narrativo (talleres, entrevistas, fuentes "
     "documentales); la única pieza con geometría propia ya cargada en el atlas son "
     "los Territorios indígenas (ICE/CONAI), reutilizados de M0.0.09 ABRE. "
     "Renumerado desde M2.1.05 el 2026-12-05 para dejar contiguos los tres oficiales "
     "del eje."),
    ("M2.1.A1", "Pobreza y vulnerabilidad social (apoyo)", 4, "atlas", "soc_pobreza_nbi",
     False, None,
     "Usa Necesidades Básicas Insatisfechas (NBI) del INEC como proxy oficial; no "
     "es la línea de pobreza por ingreso (esa no tiene geometría distrital pública). "
     "Ningún DAE del eje social lo pide con nombre propio: queda de apoyo (antes "
     "M2.1.03) complementando el Diagnóstico de Población."),
    ("M2.1.A2", "Déficit de vivienda (apoyo)", 4, "atlas", "soc_deficit_vivienda",
     False, None,
     "Es solo el déficit CUALITATIVO (viviendas con carencias); no incluye el "
     "déficit cuantitativo (unidades nuevas que faltan), que el INEC no publica con "
     "geometría distrital. Ningún DAE del eje social lo pide con nombre propio: "
     "queda de apoyo (antes M2.1.04)."),
    ("M2.1.A3", "Resultados del eje social (apoyo)", 4, "equipo", None,
     False, None,
     "Síntesis interna del componente, paso previo a M2.9.01 (Mapa Unificado del "
     "Diagnóstico, que sí es oficial). No es en sí misma un entregable del MAPRIOT: "
     "queda de apoyo (antes M2.1.90)."),
    ("M2.1.A4", "Vivienda de interés social registrada (apoyo)", 4, "atlas",
     "soc_vivienda_interes_social", False, None,
     "Metros cuadrados de vivienda de interés social que entraron a trámite ante el CFIA "
     "entre 2021 y 2025, por distrito. Se lee junto al déficit de vivienda (M2.1.A2): uno "
     "dice cuánta falta y el otro cuánta se está tramitando. 2027-01-01: el atlas ya "
     "dibujaba esta lámina pero no tenía código, así que no se podía citar ni nombrar su "
     "archivo; se le da el suyo"),

    # ---- Bloque 2 · Eje físico-espacial
    # 2026-12-05 (tercera pasada): de los 14 mapas que tenía este componente, solo 7 son
    # literalmente los 7 entregables DAE-003 a DAE-009 de la Tabla 11 del MAPRIOT —
    # exactamente uno por DAE. Se renumeran contiguos (M2.2.01-07) en el orden de la tabla;
    # el resto queda de apoyo, en la banda M2.2.A: un código propio por lámina, y la letra
    # A avisa que no es un entregable que se cite ante el INVU. Donde un mismo DAE tenía
    # más de un código (circulación/jerarquía vial;
    # servicios 08-09-10), se deja oficial el que lleva el nombre más literal del
    # entregable y el resto queda como detalle de apoyo del mismo.
    #  DAE-003 Uso Actual del Suelo                      -> M2.2.01 (sin cambio)
    #  DAE-004 Asentamientos Informales                  -> M2.2.02 (antes M2.2.13)
    #  DAE-005 Intervención Potencial por Renovación Urb. -> M2.2.03 (antes M2.2.12)
    #  DAE-006 Circulación y Transporte                   -> M2.2.04 (antes M2.2.06)
    #  DAE-007 Servicios Públicos                         -> M2.2.05 (antes M2.2.08)
    #  DAE-008 Servicios Comunales                        -> M2.2.06 (antes M2.2.14)
    #  DAE-009 Espacios Públicos Comercio al Aire Libre    -> M2.2.07 (antes M2.2.05)
    ("M2.2.01", "Uso actual del suelo (detalle)", 4, "atlas", "uso_actual_suelo",
     True, None,
     "Corresponde a DAE-003 'Informe del Uso Actual del Suelo' (Tabla 11, MAPRIOT): "
     "usos urbanos y no urbanos, agropecuarios, Áreas Silvestres Protegidas y régimen "
     "especial. El resto de lo que pide ese informe (estructura urbana, expansión, "
     "amenazas, pendientes, costo del suelo) sale en los mapas de apoyo de este "
     "componente (banda M2.2.A) y en otros bloques (M1.x, M1.1.A1, banda M2.3.A)."),
    ("M2.2.02", "Asentamientos informales e irregulares", 4, "atlas", "soc_asentamientos_informales",
     True, None,
     "Fuente: MIVAH (574 asentamientos identificados a nivel nacional, capa pública "
     "GeoExplora+i). Corresponde a DAE-004 'Informe de Asentamientos Informales e "
     "Irregulares' (Tabla 11, MAPRIOT); movido del Eje social el 2026-12-05 (pasó por "
     "M2.1.04 y M2.2.13) porque el MAPRIOT lo ubica en el Eje Físico-Espacial, y "
     "renumerado a M2.2.02 en la revisión de ese mismo día para dejar contiguos los "
     "7 oficiales del eje."),
    ("M2.2.03", "Áreas con potencial de renovación urbana", 4, "calibrador", None,
     True, None,
     "Alimenta el Reglamento de Renovación Urbana. Corresponde a DAE-005 'Informe de "
     "Intervención Potencial por Renovación Urbana' (Tabla 11, MAPRIOT). Renumerado "
     "desde M2.2.12 el 2026-12-05 para dejar contiguos los 7 oficiales del eje."),
    ("M2.2.04", "Circulación y transporte", 4, "atlas", "circulacion_transporte",
     True, None,
     "Trae paradas de autobús (CTP); falta el trazado de las rutas (sin GTFS público "
     "todavía). Corresponde a DAE-006 'Estudio Básico de Circulación y Transporte' "
     "(Tabla 11, MAPRIOT). 2026-12-05: se retira 'Jerarquía vial (apoyo)' como mapa "
     "aparte del índice — la clasificación funcional de la red vial ya se describía "
     "como detalle de este mismo entregable; mantenerla como entrada propia solo "
     "duplicaba el insumo. Renumerado desde M2.2.06 el 2026-12-05. Sigue faltando el "
     "conteo de tránsito promedio diario (TPDA): el MOPT (Dirección de Planificación "
     "Sectorial) solo mantiene 13 estaciones permanentes y publica el dato en el "
     "Anuario Estadístico del Sector Transporte (tabla, no geoservicio); LANAME hace "
     "conteos puntuales por proyecto, tampoco como capa pública. Checklist: FP05."),
    ("M2.2.05", "Servicios públicos", 4, "atlas", "servicios",
     True, None,
     "Agua potable (ASADAS, concesiones y tomas registradas, más —desde el "
     "2026-12-05— la capa consolidada 'Sistemas de agua potable: AyA y ASADAS' "
     "del geoservicio de ARESEP, que junta puntos de ambos tipos de operador en "
     "un mismo registro), red y postes eléctricos (ARESEP) con su cobertura, "
     "radiobases de telecomunicaciones (torres/antenas de los 4 operadores: "
     "Claro, ICE, Liberty, RACSA; tomadas del visor propio de SUTEL, "
     "sig.sutel.go.cr, que no las publica como WFS ni archivo descargable) e "
     "hidrantes (desde el 2026-12-05: geoservicio ArcGIS de la Comisión de "
     "Hidrantes — ARESEP, AyA, ESPH y Bomberos — con dirección, cantón/distrito, "
     "fuente institucional y estado físico/operativo). Sin fuente nacional "
     "georreferenciada de alcantarillado sanitario ni pluvial todavía, así que "
     "este mapa sale sin esa capa. 2026-12-05: se retiran como mapas aparte del "
     "índice 'Servicios públicos: saneamiento y pluvial (apoyo)' (no había insumo "
     "propio que mostrar, solo la ausencia documentada aquí mismo) y 'Servicios "
     "públicos: energía y telecomunicaciones (apoyo)' (ya descrito arriba) — cada "
     "capa (agua, AyA/ASADAS, energía, radiobases, hidrantes) sigue con su propio "
     "color y radio de punto más grande en simbologia.json, así que al fusionarlas "
     "en un solo mapa no se pierde la diferenciación en la leyenda, solo se deja "
     "de duplicar la entrada en el índice. Corresponde a DAE-007 "
     "'Informe de Servicios Públicos' (Tabla 11, MAPRIOT). Renumerado desde M2.2.08 "
     "el 2026-12-05."),
    ("M2.2.06", "Facilidades comunales", 4, "atlas", "soc_poblacion",
     True, None,
     "Trae salud (sedes CCSS + centros INEC) y centros educativos públicos (MEP). "
     "2026-12-05: se retiran como mapas aparte del índice 'Sedes de salud (apoyo)' "
     "(fusionada aquí y en Servicios públicos, M2.2.05) y 'Espacio público y áreas "
     "verdes (apoyo)' (contenido de DAE-008: áreas de parque, juegos infantiles, "
     "áreas verdes, plazas) — mantenerlas como entradas propias solo duplicaba el "
     "mismo insumo. Desde el 2026-12-05 suma 'Facilidades comunales: deporte, cultura y mercados "
     "(OSM)' (Overpass API): canchas, gimnasios, salones comunales, museos, mercados "
     "y similares, tomados de OpenStreetMap — cierra, con la salvedad de que la "
     "cobertura de OSM es despareja por cantón, el vacío que tenía de instalaciones "
     "deportivas, comunales/culturales y mercados (no hay fuente nacional OFICIAL "
     "para esos usos). Corresponde a DAE-008 'Informe de Servicios Comunales' (Tabla "
     "11, MAPRIOT); movido del Eje social el 2026-12-05 (pasó por M2.1.05 y M2.2.14) "
     "y renumerado a M2.2.06 en la revisión de ese mismo día."),
    ("M2.2.07", "Espacios públicos para comercio al aire libre", 4, "equipo", None,
     True, None,
     "Confirmado por la Matriz de entregables del 2026-12-02 (la pedía como 'Nuevo: "
     "Incorporar') y corresponde a DAE-009 'Informe de Espacios Públicos para "
     "Comercio al Aire Libre' (Tabla 11, MAPRIOT). Renumerado desde M2.2.05 el "
     "2026-12-05 para dejar contiguos los 7 oficiales del eje."),
    ("M2.2.A1", "Huella y crecimiento urbano multitemporal (apoyo)", 4, "equipo", None,
     False, None,
     "Requiere series históricas de cobertura. Contenido de DAE-003 ('patrones de "
     "crecimiento urbano'), pero no es en sí mismo uno de los 7 entregables con "
     "nombre propio: queda de apoyo de M2.2.01 (antes M2.2.02)."),
    ("M2.2.A2", "Estructura y morfología urbana (apoyo)", 4, "calibrador", None,
     False, None,
     "El transecto T0-T6 del calibrador es justamente esta lectura. Contenido de "
     "DAE-003 ('estructura urbana'), pero no es en sí mismo uno de los 7 entregables "
     "con nombre propio: queda de apoyo de M2.2.01 (antes M2.2.03)."),
    ("M2.2.A3", "Patrimonio urbano (apoyo)", 4, "equipo", None, False, None,
     "Ningún DAE del eje físico-espacial lo pide con nombre propio: queda de apoyo "
     "(antes M2.2.11)."),
    ("M2.2.A4", "Alumbrado público (apoyo)", 4, "equipo", None, False, None,
     "ARESEP regula la tarifa y la calidad del servicio, pero el inventario "
     "georreferenciado de luminarias lo lleva cada distribuidora eléctrica (ICE, "
     "CNFL, ESPH o la cooperativa rural según el cantón), no una fuente nacional "
     "única; no hay geoservicio público. Complementa la red y postes eléctricos que "
     "ya trae M2.2.05 (Servicios públicos): esos son la infraestructura de "
     "distribución, esto sería la cobertura real del servicio de iluminación de "
     "calles y espacio público, útil para los informes de seguridad y espacio "
     "público del eje físico-espacial. Checklist: FP06."),
    ("M2.2.A5", "Resultados del eje físico-espacial (apoyo)", 4, "equipo", None,
     False, None,
     "Síntesis interna del componente, paso previo a M2.9.01. No es en sí misma un "
     "entregable del MAPRIOT: queda de apoyo (antes M2.2.90)."),
    ("M2.2.A6", "Actividad constructiva registrada (apoyo)", 4, "atlas",
     "fis_actividad_constructiva", False, None,
     "Cuánto se construye en cada distrito y de qué altura, según los permisos registrados "
     "ante el CFIA entre 2021 y 2025. Es el pulso reciente del crecimiento, que la huella "
     "urbana multitemporal (M2.2.A1) no alcanza a mostrar. 2027-01-01: el atlas ya "
     "dibujaba esta lámina sin código; se le da el suyo"),

    # ---- Bloque 2 · Eje económico
    # 2026-12-05 (tercera pasada): DAE-010 es un solo entregable para todo el eje. Se deja
    # oficial M2.3.01 (el que más calza con "principales actividades económicas"); Turismo
    # y Valores de suelo quedan de apoyo del mismo entregable (banda M2.3.A), igual que la
    # síntesis interna.
    ("M2.3.01", "Actividades económicas", 4, "atlas", "eco_actividades",
     True, None,
     "Desde el 2026-12-05 trae 'Actividades económicas (OSM)' (Overpass API): "
     "comercios, oficinas, talleres y servicios (restaurantes, bancos, gasolineras, "
     "hospedaje) georreferenciados en OpenStreetMap. Sigue faltando el directorio de "
     "empresas/patentes municipal para cifras de empleo formal por actividad; OSM da "
     "ubicación, no empleo. Corresponde a DAE-010 'Informe de Diagnóstico Económico' "
     "(Tabla 11, MAPRIOT); Turismo y Valores de suelo quedan de apoyo del mismo "
     "entregable (banda M2.3.A) — ver el mapa de Resultados del eje para lo que falta de "
     "él."),
    ("M2.3.A1", "Turismo (apoyo)", 4, "atlas", "eco_turismo", False, None,
     "Parte de DAE-010 (actividades agropecuarias y turísticas); apoyo de M2.3.01. "
     "2026-12-05: nace con una sola capa de OSM y ese mismo día se refuerza a 11 "
     "insumos, organizados en las cuatro preguntas que un plan regulador necesita "
     "contestar sobre turismo. OFERTA: 'Turismo (OSM)' (Overpass API), ampliada de 6 "
     "a 24 selectores — hospedaje, atracciones, cultura visitable, naturaleza "
     "(playas, termales, volcanes, cuevas, cataratas), patrimonio, servicios al "
     "turista, deporte y aventura, marinas, mariposarios y centros de visitantes. "
     "ATRACTIVO: áreas silvestres protegidas, humedales, corredores biológicos y "
     "sitios arqueológicos (capas que el atlas ya traía para otros mapas y acá se "
     "reutilizan). COSTA: zona marítimo terrestre y playas con Bandera Azul. ACCESO: "
     "aeropuertos, aeródromos, red vial nacional y paradas de autobús — sin acceso no "
     "hay turismo, y el acceso es lo que el plan sí puede ordenar. Falta la cuarta "
     "pregunta, DEMANDA: la visitación del SINAC por área protegida (mensual/anual, "
     "residentes y no residentes) daría magnitud y estacionalidad, pero no hay "
     "geoservicio y la tabla hay que armarla a mano. Del ICT no se espera una capa de "
     "puntos: sus cifras de hospedaje salen de registros voluntarios (declaratoria, "
     "contrato, CST), no incluyen alquiler vacacional, y hay criterio legal que le "
     "impide informar sobre empresas sin declaratoria ni CST."),
    ("M2.3.A2", "Valores de suelo (apoyo)", 4, "atlas", "eco_valores_zh",
     False, None,
     "Plataforma de Valores de Terrenos por Zonas Homogéneas del ONT (Ministerio de "
     "Hacienda), geoservicio ArcGIS, recortada al cantón. No se usan los valores de "
     "los remates judiciales: son una muestra sesgada (solo donde hubo un remate), "
     "no representativa del mercado. Parte de DAE-010 (valor del suelo urbano y "
     "rural); apoyo de M2.3.01 (antes M2.3.03)."),
    ("M2.3.A3", "Resultados del eje económico (apoyo)", 4, "equipo", None,
     False, None,
     "Síntesis interna del componente; cierra DAE-010. De lo que pide ese "
     "entregable, falta por armar: tendencia del mercado del suelo (serie histórica, "
     "no solo el valor puntual), tenencia de la tierra (catastro ya cargado en "
     "M0.0.10, falta cruzarlo por régimen de propiedad) y la relación economía-uso "
     "del suelo, que se redacta a mano cruzando este eje con M2.2.01. No es en sí "
     "misma un entregable del MAPRIOT: queda de apoyo (antes M2.3.90)."),
    ("M2.3.A4", "Puntos calientes de valor de terreno (apoyo)", 4, "atlas",
     "eco_valores_zh_calientes", False, None,
     "Dónde hay clústeres reales de valor alto o bajo, según el análisis Getis-Ord Gi* que "
     "el propio ONT hizo sobre sus muestras 2015-2022. Complementa los valores por zona "
     "homogénea (M2.3.A2), que son el dato crudo. 2027-01-01: el atlas ya dibujaba esta "
     "lámina sin código; se le da el suyo"),

    # ---- Bloque 2 · Eje político-institucional
    # 2026-12-05 (tercera pasada): DAE-011 es un solo entregable para todo el eje. Se deja
    # oficial M2.4.01 (identificación de entidades, lo más cercano al nombre del
    # entregable); el resto —capacidad de gestión, instrumentos vigentes, articulación— son
    # partes del mismo informe narrativo, no mapas aparte: quedan de apoyo (banda M2.4.A).
    ("M2.4.01", "Actores e instituciones", 4, "equipo", None, True, "opcional",
     "Corresponde a DAE-011 'Informe Político Institucional' (Tabla 11, MAPRIOT): "
     "entidades políticas y administrativas (local, regional, nacional) con "
     "competencia directa sobre el territorio. Capacidad de gestión municipal, "
     "instrumentos de planificación y articulación interinstitucional son partes "
     "del mismo informe, no mapas aparte: quedan de apoyo (banda M2.4.A)."),
    ("M2.4.A1", "Capacidad de gestión municipal (apoyo)", 4, "equipo", None,
     False, None,
     "Personal técnico y presupuesto de la unidad de planificación, nivel de "
     "digitalización del catastro y los trámites. Parte de DAE-011; apoyo de "
     "M2.4.01."),
    ("M2.4.A2", "Instrumentos de planificación vigentes (apoyo)", 4, "equipo", None,
     False, None,
     "Plan regulador anterior y reglamentos conexos que siguen rigiendo mientras se "
     "publica el nuevo, plan de desarrollo cantonal, convenios de delegación de "
     "competencias. Parte de DAE-011; apoyo de M2.4.01 (antes M2.4.03)."),
    ("M2.4.A3", "Articulación interinstitucional (apoyo)", 4, "equipo", None,
     False, None,
     "Competencias concurrentes con SETENA, INVU, AyA, ICE, MOPT, CNE y demás "
     "instituciones con presencia en el territorio, y los mecanismos de "
     "coordinación que ya existen. Parte de DAE-011; apoyo de M2.4.01 (antes "
     "M2.4.04)."),
    ("M2.4.A4", "Resultados del eje político-institucional (apoyo)", 4, "equipo", None,
     False, None,
     "Síntesis interna del componente; cierra DAE-011 con las políticas públicas "
     "vigentes que inciden en el territorio, su eficacia y áreas de mejora (Ley "
     "N.°4240, art. 16 inc. a; Ley N.°7554, art. 28). No es en sí misma un "
     "entregable del MAPRIOT: queda de apoyo (antes M2.4.90)."),

    # ---- Bloque 2 · Eje jurídico
    # 2026-12-05 (tercera pasada): DAE-012 es un solo entregable para todo el eje, y es
    # fundamentalmente una revisión NORMATIVA (leyes, decretos, reglamentos,
    # jurisprudencia), así que el oficial pasa a ser M2.5.01 "Normativa y zonificación
    # vigentes" (antes era el oficial el de restricciones espaciales — pero las
    # Restricciones legales y ABRE son la parte espacial de apoyo, no el entregable en sí).
    ("M2.5.01", "Normativa y zonificación vigentes", 4, "equipo", None,
     True, None,
     "DAE-012 'Análisis Legal del Área a Planificar' (Tabla 11, MAPRIOT): revisión de "
     "leyes, decretos, reglamentos municipales y jurisprudencia que rigen el cantón, con "
     "su expresión en el mapa. 2027-01-01: pasa a 'lo resuelve el equipo'. Su parte "
     "espacial supramunicipal SÍ está en el atlas (M2.5.A1 Restricciones legales), pero "
     "el corazón del entregable es la ZONIFICACIÓN VIGENTE del cantón, y ese dato no "
     "existe digital: el atlas solo sabe si el cantón tiene plan regulador, no qué dice "
     "su plano. Hay que pedirlo a la Municipalidad (insumo I32) y, como casi siempre "
     "viene en papel, escanearlo y georreferenciarlo"),
    ("M2.5.A1", "Restricciones legales y ABRE, detalle (apoyo)", 4, "atlas", "jur_restricciones",
     False, None,
     "Dónde rigen las restricciones (ABRE, zonas de protección, retiros). Parte "
     "espacial de apoyo de DAE-012 / M2.5.01 (antes M2.5.01 era el código oficial; "
     "pasado a apoyo el 2026-12-05 porque el entregable en sí es la revisión "
     "normativa, no el mapa de restricciones)."),
    ("M2.5.A2", "Resultados del eje jurídico (apoyo)", 4, "equipo", None,
     False, None,
     "Síntesis interna del componente; cierra DAE-012. No es en sí misma un "
     "entregable del MAPRIOT: queda de apoyo (antes M2.5.90)."),

    # ---- Bloque 2 · Síntesis
    # ---- Bloque 2 · Síntesis
    # ---- Bloque 2 · Síntesis
    # ---- Bloque 2 · Síntesis
    ("M2.9.01", "Mapa Unificado del Diagnóstico", 4, "equipo", None,
     False, None, "Síntesis del bloque"),
    ("M2.9.02", "Potencialidades y limitantes", 4, "equipo", None, False, None, ""),

    # ---- Bloque 3 · Pronóstico
    ("M3.1.01", "Tendencias de crecimiento", 5, "equipo", None, False, None, ""),
    ("M3.2.01", "Escenario tendencial", 5, "calibrador", None, False, None, ""),
    ("M3.2.02", "Escenario deseable", 5, "calibrador", None,
     False, None, "Se construye en taller de visión"),
    ("M3.2.03", "Escenario posible o concertado", 5, "calibrador", None,
     False, None, "Limitado por capacidad de carga y finanzas municipales"),
    ("M3.3.01", "Demanda de suelo", 5, "calibrador", None,
     False, None, "El calibrador ya calcula hectáreas por uso y densidad"),
    ("M3.9.01", "Modelo territorial", 5, "calibrador", None,
     False, None, "Síntesis del bloque"),

    # ---- Bloque 4 · Propuesta
    # Se retiran M4.1.03 (Densidades) y M4.9.01 (Plano síntesis del PR): el usuario los
    # quitó del índice maestro al actualizarlo.
    ("M4.1.01", "Zonificación", 6, "calibrador", None,
     True, None, "Colores en códigos RGB de la Tabla 3 de la Guía de Cartografía"),
    ("M4.1.02", "Cuadrantes urbanos y de ciudad", 6, "calibrador", None,
     False, None, "Art. 40 Ley 4240; base de la cesión de áreas"),
    ("M4.2.01", "Vialidad", 6, "calibrador", None,
     True, None, "Jerarquía nacional y cantonal, vías propuestas"),
    ("M4.3.01", "Mapa Oficial", 6, "calibrador", None,
     True, None, "Debe coincidir con el catastro"),
    ("M4.4.01", "Áreas de Renovación Urbana", 6, "calibrador", None,
     False, None, "No es un uso de suelo, es una capa superpuesta"),
    ("M4.5.01", "Condicionantes normativas ambientales (RDS)", 6, "calibrador", None,
     False, None, "Deriva de M1.9.02 y de la viabilidad ambiental"),

]

# --------------------------------------------------------------------------------------
# Matriz C — compatibilidad de la zona propuesta con la clase IFA
# --------------------------------------------------------------------------------------
# P compatible · C condicionado a estudio o medidas · R restringido a baja intensidad ·
# X incompatible. Las columnas van de la clase I (menos frágil) a la V (más frágil).
MATRIZ_C = [
    ("Centro urbano / mixta de alta densidad", ["P", "P", "C", "X", "X"]),
    ("Residencial de densidad media", ["P", "P", "C", "X", "X"]),
    ("Residencial de baja densidad", ["P", "P", "C", "R", "X"]),
    ("Comercial y de servicios", ["P", "P", "C", "X", "X"]),
    ("Industrial y logística", ["P", "C", "C", "X", "X"]),
    ("Turística", ["P", "P", "C", "R", "X"]),
    ("Agropecuaria", ["P", "P", "P", "C", "X"]),
    ("Agroforestal / rural de amortiguamiento", ["P", "P", "P", "P", "R"]),
    ("Protección y conservación", ["P", "P", "P", "P", "P"]),
    ("Equipamiento e infraestructura pública", ["P", "P", "C", "C", "X"]),
]

# --------------------------------------------------------------------------------------
# Matriz D — de la condicionante ambiental a la norma
# --------------------------------------------------------------------------------------
# (condicionante, ambito, norma, reglamento, instrumento_de_control)
MATRIZ_D = [
    ("Susceptibilidad a deslizamientos", "IFA III-V geoaptitud",
     "Estudio geotécnico previo; cobertura y movimientos de tierra limitados",
     "Zonificación y Construcciones", "Certificado de uso de suelo + permiso de construcción"),
    ("Inundación", "Planicies y zonas CNE",
     "Prohibición de vivienda; usos recreativos o agrícolas; nivel mínimo de piso",
     "Zonificación", "Certificado de uso de suelo"),
    ("Vulnerabilidad alta de acuíferos", "IFA-hidro IV-V",
     "Restricción de usos contaminantes y densidad según criterio SENARA; tratamiento de "
     "aguas obligatorio", "Zonificación y Fraccionamiento",
     "Visado y aprobación de urbanizaciones"),
    ("Zonas de recarga", "Recarga alta",
     "Cobertura y índice de permeabilidad mínimos", "Zonificación", "Revisión de planos"),
    ("Nacientes y riberas", "Ley Forestal art. 33",
     "Retiros de protección; cesión como parque lineal",
     "Fraccionamiento y Mapa Oficial", "Plano catastrado y visado"),
    ("Fallas activas", "Protocolo de fallas", "Franja de retiro sin edificación",
     "Zonificación y Construcciones", "Permiso de construcción"),
    ("Ecosistemas frágiles y corredores", "Bioaptitud IV-V",
     "Zona de protección; lote mínimo amplio en amortiguamiento", "Zonificación",
     "Certificado de uso de suelo"),
    ("Suelos de alta capacidad agrícola", "Edafoaptitud",
     "Freno a la urbanización fuera de cuadrantes", "Zonificación y Fraccionamiento",
     "Fraccionamiento con fines urbanísticos"),
    ("Patrimonio arqueológico", "Antropoaptitud", "Evaluación arqueológica previa",
     "Construcciones", "Requisito del permiso"),
    ("Exposición costera y climática", "Costa y zonas expuestas",
     "Retiros, cotas mínimas, soluciones basadas en naturaleza",
     "Zonificación y Renovación Urbana", "Certificado de uso de suelo"),
]

# --------------------------------------------------------------------------------------
# Los cinco reglamentos obligatorios
# --------------------------------------------------------------------------------------
REGLAMENTOS = [
    ("Zonificación",
     "Zonas de uso y su función; ubicación; área y frente mínimo de lote; altura, área de "
     "piso, retiros y cobertura por zona; densidad; usos conformes, condicionales, no "
     "conformes y prohibidos; zonas especiales; publicidad; certificado de uso de suelo; "
     "cuadrantes de ciudad y urbanos para la cesión (art. 40)",
     "Núcleo del RDS: Matrices B, C y D; condiciones por clase IFA en cada ficha de zona"),
    ("Fraccionamientos y Urbanizaciones",
     "Acceso a vía pública, lotificación, servicios, derechos de vía; fraccionamiento "
     "simple, con fines urbanísticos y excepcional; cesión de área pública entre 5 % y "
     "20 %; tope de 45 % para calles, juegos, parques y facilidades; visados y "
     "aprobaciones; garantía de cumplimiento a 5 años",
     "Riberas y nacientes como cesión o retiro; restricción en zonas de recarga y "
     "vulnerabilidad"),
    ("Mapa Oficial",
     "Áreas para vías, parques, plazas y edificios comunales, existentes y previstas; "
     "reservas y adquisición; base catastral y datos por predio",
     "Parques lineales y áreas de protección públicas"),
    ("Renovación Urbana",
     "Normas para conservar, rehabilitar, remodelar o regenerar; Áreas de Renovación "
     "Urbana como capa superpuesta; restricciones por 5 años; apertura o rectificación de "
     "calles; reajuste de terrenos e instrumentos de gestión del suelo",
     "Reubicación desde zonas de amenaza; soluciones basadas en naturaleza"),
    ("Construcciones",
     "Requisitos mínimos de edificación e infraestructura; permiso de construcción; "
     "remisión a la normativa nacional",
     "Estudios geotécnicos, arqueológicos e hidrológicos como requisito según clase IFA"),
]

# --------------------------------------------------------------------------------------
# Catálogo de municipalidades (82 cantones de Costa Rica)
# Campos por cantón:
#   provincia       — provincia a la que pertenece
#   estado_pr       — estado del plan regulador:
#                       "vigente"   = PR aprobado y en aplicación
#                       "proceso"   = PR en elaboración o trámite ante INVU
#                       "desactualizado" = PR existe pero anterior a 2000 o sin visado SETENA
#                       "sin_pr"    = no tiene plan regulador aprobado
#   vigencia_pr     — año de aprobación o "s.d." (sin dato)
#   convenio_invu   — True si tiene convenio de asistencia técnica con INVU vigente
#   utm_activa      — True si la UTGV (Unidad Técnica de Gestión Vial) está activa
#                     (obligatoria por Ley 9329; muchos cantones pequeños no la tienen operativa)
#   plataforma_valores — estado de la plataforma de valores de inmuebles:
#                       "actualizada" = valoración posterior a 2015
#                       "desactualizada" = valoración anterior a 2015
#                       "s.d."         = sin dato confirmado
#   observacion     — nota libre; "" si no hay
#
# `estado_pr` y `utm_activa` son los campos de mayor valor para el atlas:
# definen si el cantón está en posición de iniciar un PR y si puede colaborar con
# el inventario vial (FM04 del checklist de fuentes pendientes).
#
# Fuentes base: INVU (registro de planes reguladores, 2024), IFAM (diagnóstico
# municipal 2023), MOPT-COSEVI (registro UTGV), Ministerio de Hacienda (plataformas
# de valores). Se actualiza a mano conforme cambia la situación de cada cantón.
# --------------------------------------------------------------------------------------
# (canton, provincia, estado_pr, vigencia_pr, convenio_invu, utm_activa,
#  plataforma_valores, observacion)
MUNICIPALIDADES = [
    # ── SAN JOSÉ (20 cantones) ──────────────────────────────────────────────────────────
    ("San José",             "San José", "vigente",        "2016", True,  True,  "actualizada",    "PR vigente con modificaciones; zona costera inexistente"),
    ("Escazú",               "San José", "vigente",        "2012", False, True,  "actualizada",    "PR de los más completos del GAM; en revisión para actualización 2024"),
    ("Desamparados",         "San José", "vigente",        "2009", False, True,  "desactualizada", "PR parcial; algunos distritos sin cobertura"),
    ("Puriscal",             "San José", "proceso",        "s.d.", False, False, "desactualizada", "En elaboración con apoyo de INVU"),
    ("Tarrazú",              "San José", "sin_pr",         "s.d.", False, False, "desactualizada", "Cantón rural; sin PR aprobado"),
    ("Aserrí",               "San José", "proceso",        "s.d.", False, False, "desactualizada", "Proceso iniciado; pendiente de etapas diagnóstico"),
    ("Mora",                 "San José", "vigente",        "2003", False, False, "desactualizada", "PR antiguo, anterior al DE 32967; requiere actualización urgente"),
    ("Goicoechea",           "San José", "vigente",        "2011", False, True,  "actualizada",    "PR del GAM con buen nivel de cobertura"),
    ("Santa Ana",            "San José", "vigente",        "2013", False, True,  "actualizada",    "Revisión 2023 en curso"),
    ("Alajuelita",           "San José", "proceso",        "s.d.", False, True,  "desactualizada", "Inicio de proceso con INVU 2023"),
    ("Vásquez de Coronado",  "San José", "vigente",        "2008", False, True,  "desactualizada", "PR parcial; distrito San Isidro con mejor cobertura"),
    ("Acosta",               "San José", "sin_pr",         "s.d.", False, False, "desactualizada", "Cantón rural sin PR; territorio con fragmentación de usos"),
    ("Tibás",                "San José", "vigente",        "2010", False, True,  "actualizada",    "Cantón urbano consolidado; PR vigente"),
    ("Moravia",              "San José", "vigente",        "2007", False, True,  "actualizada",    "PR vigente; pendiente actualización post-2020"),
    ("Montes de Oca",        "San José", "vigente",        "2015", False, True,  "actualizada",    "Uno de los PR más completos y recientes del GAM"),
    ("Turrubares",           "San José", "sin_pr",         "s.d.", False, False, "desactualizada", "Cantón rural; sin PR; densidad muy baja"),
    ("Dota",                 "San José", "sin_pr",         "s.d.", False, False, "desactualizada", "Zona de Los Santos; sin PR aprobado"),
    ("Curridabat",           "San José", "vigente",        "2012", False, True,  "actualizada",    "PR vigente; cantón urbano con alta densidad"),
    ("Pérez Zeledón",        "San José", "proceso",        "s.d.", True,  True,  "desactualizada", "Proceso activo con convenio INVU; cantón extenso"),
    ("León Cortés",          "San José", "sin_pr",         "s.d.", False, False, "desactualizada", "Zona de Los Santos; sin PR"),
    # ── ALAJUELA (16 cantones) ──────────────────────────────────────────────────────────
    ("Alajuela",             "Alajuela", "vigente",        "2014", True,  True,  "actualizada",    "PR vigente zona urbana central; distritos periféricos sin cobertura"),
    ("San Ramón",            "Alajuela", "proceso",        "s.d.", False, True,  "desactualizada", "Proceso de elaboración activo"),
    ("Grecia",               "Alajuela", "vigente",        "2006", False, True,  "desactualizada", "PR antiguo; en gestiones para actualización"),
    ("San Mateo",            "Alajuela", "sin_pr",         "s.d.", False, False, "desactualizada", "Cantón pequeño sin PR"),
    ("Atenas",               "Alajuela", "proceso",        "s.d.", False, False, "desactualizada", "Inicio de proceso 2022-2023"),
    ("Naranjo",              "Alajuela", "vigente",        "2004", False, False, "desactualizada", "PR desactualizado; sin viabilidad SETENA bajo nuevo marco"),
    ("Palmares",             "Alajuela", "proceso",        "s.d.", False, True,  "desactualizada", "En elaboración"),
    ("Poás",                 "Alajuela", "sin_pr",         "s.d.", False, False, "desactualizada", "Sin PR; presión de urbanización en ladera volcánica"),
    ("Orotina",              "Alajuela", "sin_pr",         "s.d.", False, False, "desactualizada", "Sin PR; zona de expansión costera e industrial"),
    ("San Carlos",           "Alajuela", "proceso",        "s.d.", True,  True,  "desactualizada", "Proceso activo; cantón más extenso de CR; complejidad alta"),
    ("Zarcero",              "Alajuela", "sin_pr",         "s.d.", False, False, "desactualizada", "Cantón pequeño; sin PR"),
    ("Sarchí",               "Alajuela", "sin_pr",         "s.d.", False, False, "desactualizada", "Sin PR; presión turística"),
    ("Upala",                "Alajuela", "sin_pr",         "s.d.", False, False, "desactualizada", "Zona norte; sin PR"),
    ("Los Chiles",           "Alajuela", "sin_pr",         "s.d.", False, False, "desactualizada", "Zona norte fronteriza; sin PR"),
    ("Guatuso",              "Alajuela", "sin_pr",         "s.d.", False, False, "desactualizada", "Sin PR; territorio indígena parcial"),
    ("Río Cuarto",           "Alajuela", "sin_pr",         "s.d.", False, False, "desactualizada", "Cantón nuevo (2015); sin PR"),
    # ── CARTAGO (8 cantones) ────────────────────────────────────────────────────────────
    ("Cartago",              "Cartago",  "vigente",        "2010", True,  True,  "actualizada",    "PR del GAM con modificaciones; cabecera bien cubierta"),
    ("Paraíso",              "Cartago",  "vigente",        "2008", False, True,  "desactualizada", "PR parcial zona urbana"),
    ("La Unión",             "Cartago",  "vigente",        "2011", False, True,  "actualizada",    "Cantón conurbado con GAM; PR vigente"),
    ("Jiménez",              "Cartago",  "sin_pr",         "s.d.", False, False, "desactualizada", "Cantón rural; sin PR"),
    ("Turrialba",            "Cartago",  "proceso",        "s.d.", True,  True,  "desactualizada", "Proceso activo; convenio INVU"),
    ("Alvarado",             "Cartago",  "sin_pr",         "s.d.", False, False, "desactualizada", "Pequeño; sin PR"),
    ("Oreamuno",             "Cartago",  "vigente",        "2007", False, True,  "desactualizada", "PR antiguo; falda del Irazú"),
    ("El Guarco",            "Cartago",  "vigente",        "2009", False, True,  "desactualizada", "PR parcial zona urbana"),
    # ── HEREDIA (10 cantones) ───────────────────────────────────────────────────────────
    ("Heredia",              "Heredia",  "vigente",        "2016", True,  True,  "actualizada",    "PR vigente GAM; uno de los mejor mantenidos"),
    ("Barva",                "Heredia",  "vigente",        "2009", False, True,  "desactualizada", "PR parcial"),
    ("Santo Domingo",        "Heredia",  "vigente",        "2013", False, True,  "actualizada",    "PR vigente"),
    ("Santa Bárbara",        "Heredia",  "vigente",        "2008", False, True,  "desactualizada", "PR parcial"),
    ("San Rafael",           "Heredia",  "proceso",        "s.d.", False, True,  "desactualizada", "En actualización"),
    ("San Isidro",           "Heredia",  "vigente",        "2010", False, False, "desactualizada", "PR parcial zona central"),
    ("Belén",                "Heredia",  "vigente",        "2015", False, True,  "actualizada",    "Cantón pequeño con alta actividad industrial; PR actualizado"),
    ("Flores",               "Heredia",  "vigente",        "2012", False, True,  "actualizada",    "Cantón pequeño; PR vigente"),
    ("San Pablo",            "Heredia",  "vigente",        "2011", False, True,  "actualizada",    "PR del GAM"),
    ("Sarapiquí",            "Heredia",  "sin_pr",         "s.d.", False, False, "desactualizada", "Cantón extenso zona norte; sin PR"),
    # ── GUANACASTE (11 cantones) ────────────────────────────────────────────────────────
    ("Liberia",              "Guanacaste", "vigente",      "2011", False, True,  "desactualizada", "PR vigente; presión de expansión aeropuerto Liberia"),
    ("Nicoya",               "Guanacaste", "proceso",      "s.d.", True,  True,  "desactualizada", "Proceso activo con apoyo INVU; zona costera compleja"),
    ("Santa Cruz",           "Guanacaste", "proceso",      "s.d.", True,  True,  "desactualizada", "En elaboración; presión turística Tamarindo/Flamingo"),
    ("Bagaces",              "Guanacaste", "sin_pr",       "s.d.", False, False, "desactualizada", "Sin PR"),
    ("Carrillo",             "Guanacaste", "proceso",      "s.d.", False, True,  "desactualizada", "Proceso iniciado; Playa del Coco con alta demanda"),
    ("Cañas",                "Guanacaste", "sin_pr",       "s.d.", False, False, "desactualizada", "Sin PR; zona agropecuaria"),
    ("Abangares",            "Guanacaste", "sin_pr",       "s.d.", False, False, "desactualizada", "Sin PR"),
    ("Tilarán",              "Guanacaste", "sin_pr",       "s.d.", False, False, "desactualizada", "Sin PR; zona de lago Arenal"),
    ("Nandayure",            "Guanacaste", "sin_pr",       "s.d.", False, False, "desactualizada", "Sin PR; ZMT con PRC propio en algunas playas"),
    ("La Cruz",              "Guanacaste", "sin_pr",       "s.d.", False, False, "desactualizada", "Sin PR; zona fronteriza norte"),
    ("Hojancha",             "Guanacaste", "sin_pr",       "s.d.", False, False, "desactualizada", "Sin PR; cantón pequeño"),
    # ── PUNTARENAS (11 cantones) ────────────────────────────────────────────────────────
    ("Puntarenas",           "Puntarenas", "desactualizado", "1998", False, True,  "desactualizada", "PR existe pero anterior a 2000 y al DE 32967; urge actualización"),
    ("Esparza",              "Puntarenas", "proceso",      "s.d.", False, False, "desactualizada", "Proceso iniciado"),
    ("Buenos Aires",         "Puntarenas", "sin_pr",       "s.d.", False, False, "desactualizada", "Cantón extenso con territorios indígenas; sin PR"),
    ("Montes de Oro",        "Puntarenas", "sin_pr",       "s.d.", False, False, "desactualizada", "Sin PR"),
    ("Osa",                  "Puntarenas", "proceso",      "s.d.", True,  False, "desactualizada", "Proceso activo con convenio INVU; Área de Conservación Osa"),
    ("Quepos",               "Puntarenas", "vigente",      "2015", False, True,  "desactualizada", "PR vigente zona costera; Parque Nacional Manuel Antonio"),
    ("Golfito",              "Puntarenas", "proceso",      "s.d.", False, False, "desactualizada", "En elaboración; Zona Libre Golfito"),
    ("Coto Brus",            "Puntarenas", "sin_pr",       "s.d.", False, False, "desactualizada", "Sin PR; zona agropecuaria fronteriza"),
    ("Parrita",              "Puntarenas", "sin_pr",       "s.d.", False, False, "desactualizada", "Sin PR; zona de palma africana y costa"),
    ("Corredores",           "Puntarenas", "sin_pr",       "s.d.", False, False, "desactualizada", "Sin PR; zona sur fronteriza"),
    ("Garabito",             "Puntarenas", "proceso",      "s.d.", False, True,  "desactualizada", "Proceso activo; Jacó con alta presión turística"),
    # ── LIMÓN (6 cantones) ──────────────────────────────────────────────────────────────
    ("Limón",                "Limón",    "proceso",        "s.d.", True,  True,  "desactualizada", "Proceso activo con apoyo INVU; Puerto Moín"),
    ("Pococí",               "Limón",    "sin_pr",         "s.d.", False, True,  "desactualizada", "Sin PR; segundo cantón más extenso; Tortuguero"),
    ("Siquirres",            "Limón",    "sin_pr",         "s.d.", False, False, "desactualizada", "Sin PR; zona de tránsito a Caribe"),
    ("Talamanca",            "Limón",    "sin_pr",         "s.d.", False, False, "desactualizada", "Sin PR; territorio indígena Bribri/Cabécar; ZMT Caribe"),
    ("Matina",               "Limón",    "sin_pr",         "s.d.", False, False, "desactualizada", "Sin PR; zona agropecuaria"),
    ("Guácimo",              "Limón",    "sin_pr",         "s.d.", False, False, "desactualizada", "Sin PR"),
]

# --------------------------------------------------------------------------------------
# Checklist de fuentes pendientes — datos que fortalecerían un mapa de apoyo pero que no
# tienen geoservicio público: hay que pedirlos aparte, a una institución o a la propia
# municipalidad. `tipo_fuente` separa las dos canastas porque se piden distinto: lo
# institucional (CFIA, SINAC, ICT) casi siempre es un trámite o una descarga pública; lo
# municipal exige un oficio, porque la municipalidad es la contraparte del propio plan
# regulador (art. 15, Ley 4240), no un tercero al que hay que convencer.
# `estado` se actualiza a mano conforme se va consiguiendo cada dato real: pendiente ->
# solicitado -> disponible. Nace en "pendiente" para los once.
# `municipalidades` es la lista de cantones que ya han entregado ese dato (o para los
# que se tiene confirmación de disponibilidad). Se actualiza a mano igual que `estado`.
# --------------------------------------------------------------------------------------
# (id, nombre, fuente, tipo_fuente, fortalece, para_que_sirve, como_solicitarlo,
#  formato_esperado, estado, municipalidades)
FUENTES_PENDIENTES = [
    ("FP01", "Metros cuadrados tramitados por uso y cantón", "CFIA",
     "institucional", ["M2.3.01 Actividades económicas", "la banda M2.3.A Valores de suelo (apoyo)"],
     "Intención de construcción por cantón/año y por uso (vivienda, comercio, industria, "
     "turismo): dinamismo económico real, más fino que un valor de zona homogénea estático.",
     "Descarga directa en cfia.or.cr (estadísticas del sector construcción, áreas "
     "tramitadas); es información pública, no necesita oficio.",
     "Excel por cantón/año/uso", "pendiente", []),
    ("FP02", "Informe de obras sin permiso", "CFIA",
     "institucional", ["M2.2.01 Uso actual del suelo (detalle)"],
     "Cuánta construcción no tiene licencia municipal, por cantón: mide dónde la "
     "municipalidad perdió control del territorio, algo que un plan regulador necesita "
     "nombrar.",
     "Mismo portal de estadísticas del CFIA que FP01.",
     "Tabla por cantón con m² y etapa de obra", "pendiente", []),
    ("FP03", "Visitación del SINAC por área protegida", "SINAC (MINAE)",
     "institucional", ["la banda M2.3.A Turismo (apoyo)"],
     "Magnitud y estacionalidad real de la demanda turística por área protegida — la "
     "cuarta pregunta (DEMANDA) que hoy falta en el mapa de Turismo.",
     "Solicitud directa al Área de Conservación del cantón o a la oficina central de "
     "SINAC; no hay geoservicio ni API, la cifra se transcribe a mano.",
     "Tabla mensual o anual por ASP, residentes y no residentes", "pendiente", []),
    ("FP04", "Oferta de hospedaje con declaratoria o CST", "ICT",
     "institucional", ["la banda M2.3.A Turismo (apoyo)"],
     "Universo formal de hospedaje declarado. No sustituye un dato de ocupación o precio: "
     "el ICT no cubre alquiler vacacional (Airbnb/Booking) y hay criterio legal que le "
     "impide informar sobre negocios sin declaratoria ni CST.",
     "Consulta directa a la Dirección de Planeamiento del ICT, aclarando que se busca el "
     "listado de establecimientos declarados del cantón, no el universo completo.",
     "Listado de establecimientos por cantón", "pendiente", []),
    ("FP05", "Conteos de tránsito promedio diario (TPDA) por estación", "MOPT",
     "institucional", ["M2.2.04 Circulación y transporte"],
     "Volumen vehicular real en los puntos de mayor flujo del cantón: hoy el mapa de "
     "circulación solo tiene paradas de autobús y la red vial, sin ninguna medida de "
     "demanda o congestión.",
     "El MOPT (Dirección de Planificación Sectorial) solo opera 13 estaciones "
     "permanentes a nivel nacional y publica el dato en el Anuario Estadístico del "
     "Sector Transporte (tabla, no geoservicio); para cantones sin estación permanente, "
     "LANAME hace conteos puntuales por proyecto — consultar si hay alguno reciente "
     "del cantón en su repositorio institucional.",
     "Tabla por estación/punto con coordenadas y TPDA del año más reciente disponible",
     "pendiente", []),
    ("FP06", "Inventario de alumbrado público", "Distribuidora eléctrica (ICE, CNFL, ESPH "
     "o cooperativa rural, según el cantón)",
     "institucional", ["la banda M2.2.A Alumbrado público (apoyo)"],
     "Cobertura real del servicio de iluminación de calles y espacio público — un "
     "insumo típico de los informes de seguridad urbana y espacio público, distinto de "
     "la red y postes eléctricos (infraestructura de distribución) que ya trae M2.2.05.",
     "ARESEP regula la tarifa y calidad del servicio pero no publica el inventario "
     "georreferenciado; hay que pedirlo directo a la distribuidora que atiende el "
     "cantón (ICE, CNFL, ESPH o la cooperativa rural correspondiente).",
     "Tabla o capa de puntos de luminarias, con estado si lo manejan así",
     "pendiente", []),
    ("FM01", "Valor declarado de bienes inmuebles (Plataforma de Valores)", "Municipalidad",
     "municipal", ["la banda M2.3.A Valores de suelo (apoyo)"],
     "Valor real declarado por finca para el impuesto de bienes inmuebles: a nivel de "
     "predio, no de zona homogénea. Compara contra el valor del ONT y evidencia "
     "subdeclaración, que es un hallazgo propio del diagnóstico.",
     "Oficio a la Plataforma de Valores municipal, citando la Ley del Impuesto sobre "
     "Bienes Inmuebles (Ley 7509) y el propio convenio de elaboración del PR: la "
     "municipalidad es contraparte, no un tercero.",
     "Tabla o capa por finca (valor, área, fecha de declaración)", "pendiente", []),
    ("FM02", "Huella de construcciones año a año (SHP)", "Municipalidad",
     "municipal", ["la banda M2.2.A Huella y crecimiento urbano multitemporal (apoyo)"],
     "Serie histórica real de crecimiento urbano, con fecha o año de registro por "
     "edificación: hoy ese mapa de apoyo no tiene series, solo una cobertura puntual.",
     "Oficio a la Dirección de Ingeniería o Catastro municipal; preguntar si lo llevan "
     "georreferenciado por permiso de construcción o solo en expediente físico.",
     "SHP o geodatabase, por año de registro", "pendiente", []),
    ("FM03", "Patentes municipales (directorio de actividades económicas)", "Municipalidad",
     "municipal", ["M2.3.01 Actividades económicas"],
     "Universo formal de actividad económica con ubicación, tipo de patente y vigencia — "
     "lo que OSM no puede dar (empleo formal, actividad declarada, si sigue activa).",
     "Oficio al Departamento de Patentes; pedir el padrón con dirección o coordenadas, "
     "actividad (CIIU si lo manejan así) y estado (activa/suspendida).",
     "Tabla (Excel o CSV) con dirección o coordenadas", "pendiente", []),
    ("FM04", "Red vial cantonal (inventario municipal)", "Municipalidad",
     "municipal", ["M2.2.04 Circulación y transporte",
                   "M0.0.05 Infraestructura vial, vías férreas y puentes"],
     "El atlas ya trae la red nacional del MOPT; la cantonal con clasificación y estado de "
     "superficie (asfalto, lastre, tierra) solo la tiene la municipalidad, vía su Unidad "
     "Técnica de Gestión Vial (UTGV), y es la que de verdad ordena el plan regulador.",
     "Oficio a la UTGV municipal, que por ley (N.º 9329 y N.º 8114) debe mantener el "
     "inventario de la red cantonal.",
     "SHP o geodatabase con clasificación y estado", "pendiente", []),
    ("FM05", "Permisos de construcción municipales (bitácora)", "Municipalidad",
     "municipal", ["la banda M2.2.A Huella y crecimiento urbano multitemporal (apoyo)",
                   "M2.3.01 Actividades económicas"],
     "El CFIA (FP01) da intención de construir; la municipalidad da el permiso realmente "
     "otorgado. La brecha entre ambos mide cuánto de lo tramitado se construye de verdad.",
     "Oficio a la Dirección de Ingeniería o Ventanilla Única municipal.",
     "Tabla o SHP por expediente, con fecha, uso y área", "pendiente", []),
    ("FM06", "Catastro municipal actualizado (fincas)", "Municipalidad",
     "municipal", ["M0.0.10 Mosaico catastral", "la banda M2.3.A Resultados del eje económico (apoyo)"],
     "El SNIT/Registro Inmobiliario da catastro nacional, pero suele ir rezagado frente al "
     "catastro propio de la municipalidad (segregaciones y fincas nuevas recientes).",
     "Oficio a la Plataforma de Valores o Catastro municipal (suele ser la misma oficina "
     "que atiende FM01).",
     "SHP o geodatabase de fincas", "pendiente", []),
    ("FM07", "Cobertura y rutas de recolección de residuos", "Municipalidad",
     "municipal", ["M2.2.05 Servicios públicos"],
     "Completa el eje de servicios públicos (hoy agua, energía, hidrantes) con el servicio "
     "que falta, aseo urbano. Rutas y cobertura casi nunca están en una fuente nacional.",
     "Oficio a la Unidad de Gestión Ambiental o Aseo de Vías municipal.",
     "SHP de rutas/cobertura o tabla de distritos cubiertos", "pendiente", []),
]

# --------------------------------------------------------------------------------------
# Procesos transversales y puntos a verificar
# --------------------------------------------------------------------------------------
TRANSVERSALES = [
    ("Participación ciudadana",
     "Talleres por etapa; el MAPRIOT 2025 la trata como proceso continuo, no solo como la "
     "audiencia final"),
    ("Consulta indígena",
     "Obligatoria cuando el Área de Planificación toca territorios indígenas"),
    ("Comunicación y coordinación interinstitucional",
     "Guía de comunicación INVU; SETENA, SENARA, ICT si hay ZMT, CNE, MOPT, AyA, Museo "
     "Nacional"),
    ("Revisión por etapas del INVU",
     "Servicio de acompañamiento que adelanta observaciones antes del trámite formal"),
]

VERIFICAR = [
    "Texto íntegro del Anexo 1 (IFA) del DE 44710: factores, ponderaciones, escalas "
    "(se admite 1:50.000), uso obligatorio de Schosinsky y tratamiento del cambio "
    "climático.",
    "Anexo 4 (guía del cliente) y Anexo 5 (guía de revisión de SETENA): formatos de capas, "
    "formularios y lista de verificación.",
    "Acción de inconstitucionalidad contra el art. 31 del DE 44710 "
    "(exp. 25-035276-0007-CO, Boletín Judicial N.º 225 del 28-nov-2025).",
    "Transitorios del DE 44710: cómo siguen los estudios iniciados bajo el DE 32967.",
    "Texto completo del MAPRIOT 2025: tabla de Productos Mínimos Requeridos por etapa y "
    "matriz de criterios mínimos de revisión.",
    "Guía de la Política de Desarrollo Urbano 2026: cruzar el contenido mínimo de la PDU.",
    "Casos especiales del cantón: criterio de SENARA sobre acuíferos, consulta indígena y, "
    "si hay ZMT, el PRC costero con su propio manual del ICT.",
    "Dirección del numeral de las clases IFA: acá I es la menos frágil y V la más frágil, "
    "siguiendo la Matriz B de la guía. La Tabla Nº 3 del derogado 32967 puntúa al revés "
    "porque puntúa aptitud; confirmar contra el Anexo 1 del 44710 antes de cerrar los TdR.",
    "Apartados del eje político-institucional (M2.4.02 a M2.4.04): se redactaron con el "
    "criterio del equipo, a falta del texto completo del MAPRIOT 2025 citado arriba. "
    "Cruzarlos contra la tabla de Productos Mínimos Requeridos antes de darlos por cerrados.",
]

NORMAS = [
    ("Ley de Planificación Urbana N.º 4240",
     "Competencia municipal (art. 15), contenido mínimo del PR (art. 16), requisitos de "
     "adopción (art. 17) y los cinco reglamentos de desarrollo urbano (art. 19 y ss.)",
     "Vigente"),
    ("MAPRIOT 2025 (INVU) + guías 2026",
     "Etapas, productos mínimos requeridos, trámite de revisión por etapas, adopción y "
     "seguimiento",
     "Aprobado en sesión JDINVU-028-2025 (6-nov-2025); guías en el Alcance 29 a La Gaceta "
     "53 (18-mar-2026)"),
    ("DE 44710-MINAE (RIVAIOT)",
     "EsIVA y su viabilidad ambiental ante SETENA; dos metodologías: Anexo 1 IFA y "
     "Anexo 2 RIVAIOT",
     "Publicado el 17-feb-2025; vigente desde el 18-ago-2025; deroga el DE 32967-MINAE"),
    ("Complementarios",
     "Guía INVU de Gestión del Riesgo y Acción Climática; Guía de comunicación; Cuadrantes "
     "Urbanos; criterio SENARA sobre acuíferos; consulta indígena donde aplique",
     "Vigentes; aplicar según el cantón"),
]


def construir() -> dict:
    """Arma el diccionario completo que se publica como JSON."""
    clases = [
        {
            "orden": v, "numeral": n, "fragilidad": f, "color": c,
            "lectura": lec, "uso": uso, "estrategia": est, "zonificacion": zon,
        }
        for v, n, f, c, lec, uso, est, zon in CLASES_IFA
    ]

    etapas = [
        {
            "numero": num, "nombre": nom, "bloque": blo, "lidera": lid, "revisa": rev,
            "cierra": cie,
        }
        for num, nom, blo, lid, rev, cie in ETAPAS
    ]

    productos = [
        {
            "codigo": cod, "etapa": et, "actividad": act, "entregable": ent,
            "contenido": con, "responsable": res, "resuelve": resu,
        }
        for cod, et, act, ent, con, res, resu in PRODUCTOS
    ]

    # El hito de pago lo manda la tabla HITOS, no el entregable: así un hito que cubre
    # varios entregables aparece en todos ellos y ninguno queda sin pago.
    por_entregable = {}
    for hito, mes, pct, cubre, cond in HITOS:
        for n in cubre:
            por_entregable[n] = {"hito": hito, "mes": mes, "porcentaje": pct,
                                 "condicion_de_pago": cond,
                                 "hito_cubre": [c for c in cubre]}
    entregables = [
        {
            "numero": num, "etapa": et, "nombre": nom, "componentes": comp, "norma": nor,
            "revisa": rev, "depende": dep,
            "hito": por_entregable.get(num, {}).get("hito"),
            "mes": por_entregable.get(num, {}).get("mes"),
            "porcentaje": por_entregable.get(num, {}).get("porcentaje"),
            "condicion_de_pago": por_entregable.get(num, {}).get("condicion_de_pago"),
            "hito_cubre": por_entregable.get(num, {}).get("hito_cubre", []),
        }
        for num, et, nom, comp, nor, rev, dep, _h, _m, _p, _c in ENTREGABLES
    ]
    suma = sum(pct for _h, _m, pct, _cu, _co in HITOS)
    if suma != 100:
        raise SystemExit(f"Los hitos de pago suman {suma} %, no 100 %.")

    bloques = [
        {"codigo": cod, "nombre": nom, "etapa": et, "icono": ico, "descripcion": desc}
        for cod, nom, et, ico, desc in BLOQUES
    ]

    componentes = [
        {"codigo": cod, "bloque": blo, "nombre": nom}
        for cod, blo, nom in COMPONENTES
    ]

    mapas = []
    for cod, nom, et, resu, aid, guia, condi, obs in MAPAS:
        partes = cod.lstrip("M").split(".")
        mapas.append({
            "codigo": cod,
            "nombre": nom,
            "bloque": partes[0],
            "componente": f"{partes[0]}.{partes[1]}",
            "correlativo": partes[2],
            "etapa": et,
            "resuelve": resu,
            "atlas": aid,
            "guia_invu": guia,
            "condicion": condi,
            "observacion": obs,
            "sintesis": partes[2] == "90" or partes[1] == "9",
            # "Mapa de apoyo": no es un entregable que se cite en el INVU, es una capa de
            # detalle o una síntesis interna que alimenta a un mapa oficial.
            #
            # 2027-01-01: una sola convención para todos. El correlativo empieza con "A"
            # (M2.2.A1, M2.2.A2...): es único por lámina, así que cada una se puede citar,
            # ordenar y nombrar su archivo sola, y la letra avisa de un vistazo que NO es un
            # código oficial. Sustituye a las dos convenciones que convivían antes: la vieja
            # sin "M" ("M1.1.A1" Pendientes) y la de 2026-12-05, que usaba el correlativo "00"
            # compartido por todos los mapas de apoyo de un mismo componente —cinco láminas
            # distintas se llamaban todas "la banda M2.2.A" y solo se distinguían por el nombre—.
            # Ver codigoOficial()/codigoApoyo() en app.js, que leen este campo en vez de
            # mirar si el código empieza con "M".
            "apoyo": partes[2].upper().startswith("A"),
        })

    # El índice maestro se lee y se muestra por código M (la pestaña Mapas lo agrupa por
    # componente y adentro espera orden numérico); MAPAS arriba sigue el orden del Excel
    # fuente, que no siempre coincide (ya pasó con M4.1.01/M4.1.02). Se ordena acá, una sola
    # vez, para que ese desorden no se cuele de nuevo en un futuro ajuste manual de MAPAS.
    def _clave_codigo(mp: dict) -> tuple:
        """Bloque, componente y correlativo, con los de apoyo (A1, A2...) al final.

        El correlativo ya no es siempre un número: los mapas de apoyo usan "A1", "A2"...
        Comparar 2 contra "A1" en una tupla revienta en Python 3 (no se pueden ordenar
        int y str juntos), así que cada parte se convierte en un par (grupo, valor):
        grupo 0 para lo numérico y grupo 1 para lo que empieza con letra. Resultado: dentro
        de cada componente salen primero los oficiales en orden (01, 02... 90) y después
        los de apoyo (A1, A2...), que es como se leen el índice y el atlas.
        """
        partes = mp["codigo"].lstrip("M").split(".")
        clave = []
        for p in partes:
            if p.isdigit():
                clave.append((0, int(p), ""))
            else:
                # "A10" ordena después de "A2": se separa la letra del número.
                letra = p[:1].upper()
                resto = p[1:]
                clave.append((1, int(resto) if resto.isdigit() else 0, letra))
        return tuple(clave)
    mapas.sort(key=_clave_codigo)

    matriz_c = {
        "leyenda": {
            "P": "compatible",
            "C": "condicionado a estudio o medidas",
            "R": "restringido a baja intensidad",
            "X": "incompatible",
        },
        "columnas": [n for _, n, *_ in CLASES_IFA],
        "filas": [{"zona": z, "clases": v} for z, v in MATRIZ_C],
        "nota": "Toda celda C o R debe tener su condición escrita en el RDS. Toda celda X "
                "que la propuesta ocupe debe corregirse en la zonificación o justificarse "
                "con estudio de detalle.",
    }

    matriz_d = [
        {
            "condicionante": c, "ambito": a, "norma": n, "reglamento": r,
            "control": ctrl,
        }
        for c, a, n, r, ctrl in MATRIZ_D
    ]

    reglamentos = [
        {"nombre": n, "contenido": c, "variable_ambiental": v}
        for n, c, v in REGLAMENTOS
    ]

    return {
        "version": "1.0",
        "generado": "2026-11-18",
        "fuente": FUENTE,
        "nota": "Estructura del Plan Regulador compartida por atlas.planoexactocr.com y "
                "calibrador.planoexactocr.com. Un solo archivo para que los códigos de "
                "mapa, las etapas y los entregables sean los mismos en los dos sitios y "
                "en el expediente que llega al INVU.",
        "proyeccion": "CRTM05 (EPSG:5367)",
        "codificacion": {
            "patron": "M[bloque].[componente].[correlativo]",
            "ejemplo": "M1.1.04 = bloque 1 (variable ambiental), componente 1 "
                       "(geoaptitud), mapa 04 (susceptibilidad a deslizamientos)",
            "reglas": [
                "El código es permanente. Un mapa que se reutiliza en otro producto "
                "conserva su código de origen.",
                "Un código no se recicla. Si un mapa se elimina, su código se retira.",
                "Mapas de varias hojas: sufijo -h1, -h2.",
                "Versiones: sufijo _v01, _v02 en el archivo; versión y fecha en el cajetín.",
                "Nombre de PDF: M1.1.04_SusceptibilidadDeslizamientos_v01.pdf; de capa: "
                "m1_1_04_susc_desliz.shp (minúsculas, guión bajo, sin tildes ni espacios).",
                "Correlativo 90 reservado para el mapa que integra el componente.",
                "Correlativo que empieza con A (A1, A2...) reservado para los mapas de "
                "apoyo: capas de detalle o síntesis internas que alimentan a un mapa "
                "oficial pero no se entregan ni se citan ante el INVU. Son únicos por "
                "lámina y la letra los distingue a simple vista de un código oficial.",
                "Carpetas: PR_[código]_[NC] con una subcarpeta por bloque (0_MapaBase, "
                "1_Ambiental, 2_Diagnostico, 3_Pronostico, 4_Propuesta).",
                "Ficha técnica por mapa: código, título, objetivo, insumos y fechas, "
                "método, escala, unidad mínima cartografiable, responsable, validación y "
                "limitaciones.",
            ],
        },
        "escalas": {
            "trabajo": "1:10.000 base cantonal; 1:5.000 en áreas urbanas y costeras",
            "lienzo_horizontal": ["1:5.000", "1:10.000", "1:25.000"],
            "lienzo_vertical": ["1:50.000", "1:100.000"],
            "nota": "El Anexo 1 del DE 44710 admite 1:50.000; usarla solo en sectores "
                    "rurales extensos y justificarlo.",
        },
        "normas": [{"instrumento": i, "fija": f, "estado": e} for i, f, e in NORMAS],
        "clases_ifa": clases,
        "clases_ifa_nota": "El numeral romano es el oficial y el que citan los reglamentos: "
                           "Zona I es la MENOS frágil y Zona V la más frágil. `orden` es el "
                           "rango por fragilidad, no el valor del ráster: el ráster del "
                           "atlas numera al revés (1 = más frágil), porque sigue la escala "
                           "de puntos de la Tabla Nº 3 del 32967. Lo que coincide en los dos "
                           "lados, y lo único que sale impreso, es el par nombre + color.",
        "etapas": etapas,
        "productos": productos,
        "entregables": entregables,
        "bloques": bloques,
        "componentes": componentes,
        "mapas": mapas,
        "matriz_compatibilidad": matriz_c,
        "condicionantes": matriz_d,
        "reglamentos": reglamentos,
        "transversales": [{"proceso": p, "descripcion": d} for p, d in TRANSVERSALES],
        "verificar": VERIFICAR,
        "municipalidades": [
            {
                "canton": can, "provincia": prov, "estado_pr": epr,
                "vigencia_pr": vig, "convenio_invu": conv, "utm_activa": utm,
                "plataforma_valores": pval, "observacion": obs,
            }
            for can, prov, epr, vig, conv, utm, pval, obs in MUNICIPALIDADES
        ],
        "municipalidades_nota": (
            "Catálogo de los 82 cantones de Costa Rica con su situación ante el plan "
            "regulador. `estado_pr`: 'vigente' = PR aprobado y en aplicación; 'proceso' = "
            "en elaboración o trámite ante INVU; 'desactualizado' = PR existe pero es "
            "anterior a 2000 o no tiene viabilidad SETENA bajo el marco actual; 'sin_pr' = "
            "sin plan regulador aprobado. `convenio_invu`: True si tiene convenio de "
            "asistencia técnica vigente con INVU. `utm_activa`: True si la UTGV (Unidad "
            "Técnica de Gestión Vial, obligatoria por Ley 9329) está operativa. "
            "`plataforma_valores`: estado de la valoración de bienes inmuebles. Se "
            "actualiza a mano conforme cambia la situación de cada cantón. Fuentes base: "
            "INVU (registro PR 2024), IFAM (diagnóstico municipal 2023), MOPT-COSEVI "
            "(UTGV), Ministerio de Hacienda (plataformas de valores)."
        ),
        "fuentes_pendientes": [
            {
                "id": fid, "nombre": nom, "fuente": fue, "tipo_fuente": tf,
                "fortalece": fort, "para_que_sirve": pqs, "como_solicitarlo": cs,
                "formato_esperado": fe, "estado": est, "municipalidades": munis,
            }
            for fid, nom, fue, tf, fort, pqs, cs, fe, est, munis in FUENTES_PENDIENTES
        ],
        "fuentes_pendientes_nota": "Checklist de datos que fortalecerían un mapa de apoyo "
            "pero no tienen geoservicio público: 'institucional' (CFIA, SINAC, ICT) se "
            "pide por descarga o trámite directo; 'municipal' exige oficio, porque la "
            "municipalidad es contraparte del propio plan regulador (art. 15, Ley 4240), "
            "no un tercero. `estado` se actualiza a mano conforme se consigue cada dato: "
            "pendiente -> solicitado -> disponible. `municipalidades` lista los cantones "
            "que ya han entregado ese dato; nace vacío y se va llenando.",
    }


def main() -> None:
    datos = construir()
    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    SALIDA.write_text(
        json.dumps(datos, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )

    mapas = datos["mapas"]
    por_quien: dict[str, int] = {}
    for m in mapas:
        por_quien[m["resuelve"]] = por_quien.get(m["resuelve"], 0) + 1
    con_atlas = sum(1 for m in mapas if m["atlas"])

    print(f"Escrito {SALIDA.relative_to(RAIZ)}")
    print(f"  {len(datos['etapas'])} etapas, {len(datos['productos'])} productos, "
          f"{len(datos['entregables'])} entregables formales")
    print(f"  {len(mapas)} mapas en el índice maestro")
    for quien in ("atlas", "calibrador", "equipo"):
        print(f"    {quien:<11} {por_quien.get(quien, 0)}")
    print(f"  {con_atlas} ya tienen lámina en el atlas")

    # La Matriz PR (atlas/datos/matriz_pr.json) es una vista distinta de estos mismos mapas,
    # con un estado más fino e insumos propios — se reconstruye siempre acá, en el mismo
    # paso, para que nunca quede desactualizada por un paso manual que alguien olvidó correr.
    print()
    import sys
    sys.path.insert(0, str(RAIZ / "scripts"))  # -I no agrega esto solo
    import sincronizar_matriz_pr
    sincronizar_matriz_pr.sincronizar()


if __name__ == "__main__":
    main()
