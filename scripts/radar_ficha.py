#!/usr/bin/env python3
"""RADAR — arma la ficha por municipalidad: junta los cinco momentos (SIPP +
SICOP + La Gaceta) que ya están bajados y consolidados, y los parte en un
archivo liviano por cantón.

Por qué un archivo por cantón y no uno solo: SIPP + SICOP + Gaceta consolidados
pesan juntos más de 30 MB, y la ficha solo necesita un cantón a la vez. Partirlo
acá (una sola vez, al consolidar) en vez de en el navegador (cada vez que alguien
abre la ficha) es la diferencia entre bajar 30 MB o bajar 100-300 KB.

No se inventa ningún dato nuevo: cada registro es el mismo que ya vive en
sipp.json / programas.json / gaceta.json, solo filtrado por cantón. Lo único que
se agrega acá es la bandera de "posible correspondencia" — qué palabra clave de
la lista de ATAJOS aparece en el texto libre de cada registro, y el nombre de
programa presupuestario normalizado (para agruparlo del lado del cliente) — y
eso se marca siempre como posible, nunca como hecho probado: no hay un
identificador común entre las tres fuentes.

Uso:
  python3 scripts/radar_ficha.py
"""
from __future__ import annotations

import datetime as dt
import json
import pathlib
import re
import statistics
import sys
import unicodedata
from collections import defaultdict

RAIZ = pathlib.Path(__file__).resolve().parent.parent
DATOS = RAIZ / "radar" / "datos"
FICHA = DATOS / "ficha"
DETALLE = FICHA / "detalle"
ANIO_EN_CURSO = str(dt.date.today().year)
CANTONES = RAIZ / "data" / "base" / "cantones.json"

# Del momento 0, solo estos documentos son el presupuesto del año. Los demás que
# devuelve el SIPP ("Informes de ejecución", "Modificaciones", "Evaluación...") son
# reportes de seguimiento: sumarlos daría un número sin sentido.
DOC_PRESUPUESTO = "Presupuesto inicial"
DOC_EXTRAORDINARIO = "Presupuesto extraordinario"
DOC_LIQUIDACION = "Liquidación Presupuestaria"

# Lo que dice que a una municipalidad no le dejaron gastar lo que pidió. "Archivado sin
# trámite" entra acá: el documento no llegó a aprobarse, se haya retirado o no.
RECHAZOS = {"Improbado", "Archivado sin trámite"}
NO_REQUIERE = {"No requiere aprobación de la Contraloría"}

# La misma lista de atajos que ya usa el buscador de SICOP (app.js), para que
# "posible correspondencia" signifique lo mismo en toda la app.
# De qué servicio es cada programa presupuestario.
#
# Las municipalidades organizan su presupuesto por programas, y el nombre del programa
# dice qué servicio presta: "RECOLECCIÓN DE BASURA", "ACUEDUCTOS", "CEMENTERIOS". No hay
# catálogo oficial y cada una lo escribe a su manera —solo para basura hay 79 variantes
# en un año—, así que se agrupan por lo que el nombre dice. Con esto se puede responder
# cuánto le cuesta a cada municipalidad un servicio, y compararlo con las demás.
#
# El orden importa: gana la primera que calza, así que lo específico va antes que lo
# general (una obra de la Ley 8114 es vialidad, no "inversiones varias").
SERVICIOS = [
    ("Residuos", r"BASURA|RESIDUO|DESECHO|RECICLA|RELLENO SANITARIO|CENTRO DE ACOPIO"),
    ("Aseo de vías", r"ASEO DE VIAS|ASEO DE SITIOS|LIMPIEZA DE VIAS"),
    ("Agua potable", r"ACUEDUCTO|AGUA POTABLE|HIDRANTE"),
    ("Alcantarillado", r"ALCANTARILL|PLUVIAL|AGUAS RESIDUALES|SANEAMIENTO"),
    ("Vialidad", r"\bVIAL\b|GESTION VIAL|CAMINO|CALLE|ASFALT|PUENTE|ACERA|LEY 8114|OBRA PUBLICA"),
    ("Zona marítimo terrestre", r"MARITIMO TERRESTRE|\bZMT\b|CONCESION EN PLAYA"),
    ("Parques y ornato", r"PARQUE|ORNATO|ZONA VERDE|AREAS VERDES"),
    ("Cementerios", r"CEMENTERIO"),
    ("Seguridad", r"SEGURIDAD|VIGILANCIA|POLICIA"),
    ("Mercados y ferias", r"MERCADO|PLAZA|FERIA|MATADERO"),
    ("Ambiente", r"AMBIENT|ARBOL|CUENCA|FORESTAL"),
    ("Desarrollo urbano", r"DESARROLLO URBANO|PLAN REGULADOR|CATASTR|TERRITORIAL|URBANIS|CENSAL"),
    ("Social y comunitario", r"SOCIAL|COMPLEMENTARI|ASISTENCIA|BECA|RED DE CUIDO|GENERO|MUJER|COMUNAL"),
    ("Educación, cultura y deporte", r"EDUCATIV|CULTURAL|DEPORT|BIBLIOTECA"),
    ("Emergencias", r"EMERGENCIA|DESASTRE"),
    ("Estacionamientos", r"ESTACIONAMIENTO|PARQUIMETRO|TERMINAL"),
    ("Edificios e instalaciones", r"EDIFICIO|INSTALACIONES"),
    ("Alumbrado", r"ALUMBRADO|ELECTRIFICA"),
    ("Administración", r"ADMINISTRACION|AUDITORIA|DIRECCION|REGISTRO DE DEUDA|FONDOS Y TRANSFERENCIA|DEUDA"),
    ("Inversiones varias", r"OTROS FONDOS|INVERSION|PARTIDA[S]? ESPECIFICA|APORTE|TRANSFERENCIA|OTROS PROYECTOS"),
]
SERVICIOS_RE = [(n, re.compile(p)) for n, p in SERVICIOS]


def servicio_de(programa: str | None) -> str | None:
    if not programa:
        return None
    p = sin_tildes(programa)
    for nombre, patron in SERVICIOS_RE:
        if patron.search(p):
            return nombre
    return None


ATAJOS = [
    "plan regulador", "estudio tarifario", "inventario vial", "plan quinquenal",
    "catastro", "valoracion", "zona maritimo terrestre", "consultoria territorial",
    "agua potable", "bienes inmuebles", "patente", "seguridad ciudadana",
    "alcantarillado", "cementerio",
]

# Los atajos van sin tildes porque así se comparan contra el texto; para mostrarlos
# en pantalla se usa la forma escrita como toca.
ETIQUETAS = {
    "valoracion": "valoración",
    "zona maritimo terrestre": "zona marítimo terrestre",
    "consultoria territorial": "consultoría territorial",
}

# Algunos atajos se mencionan con otra palabra igual de común, y contar solo la forma
# canónica se perdía la mitad: en La Gaceta "acueducto" aparece más seguido que
# "agua potable" (63 publicaciones contra 36). El atajo sigue siendo uno solo — "agua
# potable", que es como se llama el servicio en el catálogo de SERVICIOS — pero se
# detecta también por su sinónimo. Lo mismo pasa con "seguridad ciudadana": muchos
# cantones lo nombran como "policía municipal", que es el mismo tema con otra palabra.
SINONIMOS = {
    "agua potable": ["acueducto"],
    "seguridad ciudadana": ["policia municipal"],
}

# Un proceso disciplinario contra un funcionario nombra el departamento donde trabaja
# ("Policía Municipal", "Catastro", "Valoración") tantas veces como un acto de verdad
# sobre ese tema, y eso hacía que un trámite de personal se marcara como "catastro" o
# "agua potable" solo porque el funcionario trabaja ahí. Se descarta de La Gaceta nada
# más: el SIPP y SICOP no tienen este problema, porque no narran casos de personal.
DISCIPLINARIO = re.compile(r"disciplinari|traslado de cargos|asuntos laborales", re.I)


def sin_tildes(s: str) -> str:
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return " ".join(s.upper().split())


def palabras_detectadas(*textos: str | None) -> list[str]:
    plano = sin_tildes(" ".join(t for t in textos if t)).lower()
    return [
        a for a in ATAJOS
        if a in plano or any(s in plano for s in SINONIMOS.get(a, []))
    ]


def programa_norm(txt: str | None) -> str | None:
    """'3-1 Gestion Vial' → 'GESTION VIAL' (se quita el número de programa, que
    cambia de numeración entre instituciones aunque el nombre sea el mismo)."""
    if not txt:
        return None
    t = sin_tildes(txt)
    t = re.sub(r"^[\d]+[\-\.]?[\d]*\s*", "", t).strip()
    return t or None


def cargar(path: pathlib.Path) -> dict | list:
    with path.open(encoding="utf-8") as f:
        return json.load(f)


def escribir_si_cambio(path: pathlib.Path, texto: str) -> bool:
    """Escribe solo si el contenido es distinto. Devuelve si hubo cambio.

    Importa para el tamaño del repositorio: los bajadores corren todos los días y
    vuelven a armar la ficha de los 84 cantones. Como el JSON va minificado en una
    sola línea, cualquier reescritura le cambia el archivo entero a git, aunque el
    contenido sea idéntico. Comparando antes, un día normal solo cambian los pocos
    cantones que publicaron algo en La Gaceta.
    """
    if path.exists() and path.read_text(encoding="utf-8") == texto:
        return False
    path.write_text(texto, encoding="utf-8")
    return True


def num(v) -> float:
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def anio_de_fecha(f: str | None) -> str | None:
    return f[:4] if f and len(f) >= 4 and f[:4].isdigit() else None


def anio_de_periodo(p: str | None) -> str | None:
    """El periodo de SICOP viene como 'MM-AAAA'."""
    if not p:
        return None
    m = re.search(r"(\d{4})", p)
    return m.group(1) if m else None


def clave_meta(f: dict) -> tuple:
    """Lo que identifica una misma meta a lo largo del año."""
    return (f.get("programa"), f.get("producto"), f.get("objetivo"), f.get("meta"), f.get("unidad_medida"))


# El orden en que el SIPP reporta los periodos dentro de un año.
ORDEN_PERIODO = {
    "1- Trimestre": 1, "2- Trimestre": 2, "3- Trimestre": 3, "4- Trimestre": 4,
    "1- Semestre": 1, "2- Semestre": 2,
}


def plata_del_anio(filas: list[dict]) -> tuple[float, float, int]:
    """(presupuesto, gastado, metas) de un año de planificación, sin duplicar.

    Hasta 2023 (página 20 del SIPP) cada meta viene repetida una vez por semestre o
    trimestre, y sumar las filas multiplica la plata: La Cruz llegaba a aparecer con
    ₡1,3 billones presupuestados en 2016, y a varias municipalidades les salía un
    gasto de seis veces su presupuesto.

    Las dos columnas no se pueden mezclar entre sí. Unas municipalidades reportan el
    acumulado del año en cada periodo y otras lo del periodo, y no se puede saber cuál
    hizo cuál. Así que se toma **una sola fila por meta, la del periodo más avanzado**,
    con sus dos columnas: así el presupuesto y lo gastado salen del mismo registro, y
    la proporción entre ambos es la que reportó la propia municipalidad en ese corte.
    Cualquier combinación que tome el presupuesto de una fila y lo gastado de varias
    da proporciones imposibles (a Belén le daba más de 100% de ejecución los catorce
    años seguidos).

    Desde 2024 (página 32) no hay periodos y cada meta trae una sola fila, así que
    agrupar no cambia nada: por eso esos años dan igual con cualquier regla.
    """
    porMeta: dict[tuple, list[dict]] = defaultdict(list)
    for f in filas:
        porMeta[clave_meta(f)].append(f)
    presupuesto = gastado = 0.0
    usadas = []
    for fs in porMeta.values():
        ultima = sorted(fs, key=lambda f: ORDEN_PERIODO.get(f.get("periodo") or "", 9))[-1]
        usadas.append(ultima)
        presupuesto += num(ultima.get("presupuesto"))
        gastado += num(ultima.get("gastado"))

    # Que una municipalidad no llene la columna de lo gastado no es que haya gastado
    # cero: es que no lo reportó, y son cosas muy distintas. Pasa en el 28% de los
    # años: Naranjo, por ejemplo, solo reporta gasto en 2020. Decir "ejecutó 0%" de
    # quien no reportó sería acusarla de algo que el dato no dice.
    # Se mira en las mismas filas que se suman, no en todas: si una meta reportó gasto a
    # mitad de año y su último corte viene vacío, el año no tiene cifra de cierre.
    reporto = any(f.get("gastado") for f in usadas)
    return presupuesto, (gastado if reporto else None), len(porMeta)


def cifras_para_comparar(resumen: dict, anio_en_curso: str) -> dict:
    """Lo mínimo de un cantón para ponerlo al lado de los otros 83, sin abrir su ficha.

    Va en el índice, que pesa unos pocos KB y se baja de entrada: así la tabla que
    compara las 84 municipalidades no tiene que bajar 84 archivos.
    """
    serie = resumen.get("anios") or []
    cerrados = [f for f in serie
                if f["anio"] < anio_en_curso and f["ejecucion"] is not None and not f["alerta"]]
    ultimo = cerrados[-1] if cerrados else None
    # Todo de un mismo año: en una tabla, al lado de un presupuesto de un año, una
    # cifra acumulada de cinco se lee como del mismo año y descuadra la fila. El
    # acumulado sigue en la ficha de cada municipalidad, donde tiene su rótulo.
    sin_gastar = ultimo["sin_ejecutar"] if ultimo else None

    # El presupuesto del MISMO año del que son las cifras por servicio. No es el de
    # arriba: el de arriba es del último año cerrado que la municipalidad reportó, que
    # en Aserrí es 2022, y sus cifras por servicio son de 2026. Dividir una entre otra
    # daba que Aserrí se gasta el 72% de su presupuesto en basura, que es falso.
    anio_serv = resumen.get("servicios_anio")
    presupuesto_serv = next(
        (f["presupuesto"] for f in serie if f["anio"] == anio_serv and f.get("presupuesto")),
        None,
    )

    return {
        "anio_ref": ultimo["anio"] if ultimo else None,
        "presupuesto_serv": presupuesto_serv,
        "ejecucion": ultimo["ejecucion"] if ultimo else None,
        "presupuesto": ultimo["presupuesto"] if ultimo else None,
        "sin_ejecutar": sin_gastar if (sin_gastar or 0) > 0 else None,
        # Años cerrados en los que presupuestó pero no dijo cuánto gastó: una señal de
        # qué tan al día está con la Contraloría, que por sí sola ya ordena la tabla.
        "anios_sin_reportar": sum(
            1 for f in serie
            if f["anio"] < anio_en_curso and f["presupuesto"] and f["ejecucion"] is None
        ),
        # Años en que la Contraloría le improbó algún presupuesto, y de esos, en
        # cuántos fue el del año entero: una municipalidad a la que le improban el
        # presupuesto del año arranca rehaciéndolo, y eso le marca el año completo.
        "anios_improbados": sum(1 for f in serie if f.get("rechazos")) or None,
        "anios_improbado_anual": sum(1 for f in serie if f.get("rechazo_inicial")) or None,
        # El gasto por servicio, para poder comparar entre las 84 sin abrir 84 fichas:
        # cuánto le cuesta a cada una la recolección de basura, el acueducto, la
        # vialidad. Son unos pocos KB por cantón.
        "servicios": {n: v["presupuesto"] for n, v in (resumen.get("servicios") or {}).items()},
        "servicios_anio": resumen.get("servicios_anio"),
        "sicop_monto": sum(f.get("sicop_monto") or 0 for f in (resumen.get("anios") or [])) or None,
        "gaceta": sum(f["gaceta"] for f in serie),
        "sicop": sum(f["sicop"] for f in serie),
    }


def resumir(momentos: dict[str, list]) -> dict:
    """De los cinco montones de registros a una serie por año y un hilo por tema.

    Esto es lo que vuelve legible la ficha: en vez de miles de registros sueltos, una
    fila por año con las cifras que se pueden comparar entre años y entre cantones.

    Del momento 0 NO se suma todo: solo el presupuesto inicial y los extraordinarios,
    que son el presupuesto del año. Los "Informes de ejecución" y las "Modificaciones"
    que también devuelve el SIPP son reportes de seguimiento.
    """
    anios: dict[str, dict] = defaultdict(lambda: {
        "presupuesto": 0.0, "gastado": 0.0, "metas": 0, "pagina": None,
        "inicial": 0.0, "extraordinario": 0.0, "liquidacion": 0.0,
        "aprobacion": None, "rechazos": 0, "pedido_rechazado": 0.0, "pedido_inicial": 0.0,
        "metas_medibles": 0, "metas_cumplidas": 0, "superavit_libre": 0.0,
        "rechazo_inicial": False,
        "gaceta": 0, "sicop": 0, "sicop_monto": 0.0,
    })

    plan_por_anio: dict[str, list[dict]] = defaultdict(list)
    for f in momentos["momento1"]:
        if f.get("anio"):
            plan_por_anio[f["anio"]].append(f)
    for a, filas in plan_por_anio.items():
        pres, gast, metas = plata_del_anio(filas)
        r = anios[a]
        r["presupuesto"], r["gastado"], r["metas"] = pres, gast, metas
        r["pagina"] = filas[0].get("pagina")

    for f in momentos["momento0"]:
        a = f.get("anio")
        if not a:
            continue
        r = anios[a]
        doc = (f.get("documento") or "").strip()
        estado = (f.get("estado") or "").strip()
        rechazado = estado in RECHAZOS

        if doc == DOC_PRESUPUESTO:
            r["inicial"] += num(f.get("egreso_aprobado"))
            # El SIPP repite el mismo monto en propuesto y aprobado: lo que dice si la
            # Contraloría recortó no es la diferencia entre columnas, es el estado del
            # documento. Un improbado queda en cero y la municipalidad vuelve a
            # presentar uno más chico, así que lo pedido la primera vez se guarda
            # aparte para poder mostrar el recorte.
            if rechazado:
                r["pedido_rechazado"] += num(f.get("egreso_propuesto"))
                # Aparte del total: el presupuesto del año improbado es lo único que se
                # puede comparar contra aquello con lo que la municipalidad terminó
                # operando. Sumarle los extraordinarios mezclaría documentos distintos.
                r["pedido_inicial"] += num(f.get("egreso_propuesto"))
                r["rechazos"] += 1
                r["rechazo_inicial"] = True
            elif estado and estado not in NO_REQUIERE:
                r["aprobacion"] = estado
        elif doc == DOC_EXTRAORDINARIO:
            r["extraordinario"] += num(f.get("egreso_aprobado"))
            if rechazado:
                r["pedido_rechazado"] += num(f.get("egreso_propuesto"))
                r["rechazos"] += 1
        elif doc == DOC_LIQUIDACION:
            r["liquidacion"] = max(r["liquidacion"], num(f.get("egreso_aprobado")))

    # Cumplimiento de metas: distinto de gastar la plata. Una municipalidad puede
    # ejecutar el presupuesto entero y cumplir la mitad de lo que prometió.
    for a, filas in plan_por_anio.items():
        porMeta: dict[tuple, dict] = {}
        for f in filas:
            # Una fila por meta, la del periodo más avanzado, igual que con la plata.
            k = clave_meta(f)
            vieja = porMeta.get(k)
            if vieja is None or ORDEN_PERIODO.get(f.get("periodo") or "", 9) >= ORDEN_PERIODO.get(vieja.get("periodo") or "", 9):
                porMeta[k] = f
        conMeta = [f for f in porMeta.values() if num(f.get("previsto")) > 0]
        if conMeta:
            cumplidas = sum(1 for f in conMeta if num(f.get("resultado")) >= num(f.get("previsto")))
            anios[a]["metas_medibles"] = len(conMeta)
            anios[a]["metas_cumplidas"] = cumplidas

    # El superávit libre acumulado: la plata que la municipalidad arrastra sin gastar y
    # puede destinar a lo que quiera. El específico está amarrado a un fin por ley, así
    # que no dice lo mismo. El campo "detalle" separa lo del período de lo acumulado.
    for f in momentos["momento3"]:
        a = f.get("anio")
        if not a or (f.get("detalle") or "").strip().lower() != "acumulado":
            continue
        if "libre" not in (f.get("tipo_superavit") or "").lower():
            continue
        monto = num(f.get("monto"))
        if (f.get("signo") or "").strip().lower().startswith("déficit") or \
           (f.get("signo") or "").strip().lower().startswith("deficit"):
            monto = -monto
        # Hay años con más de una liquidación: se queda la de mayor magnitud.
        if abs(monto) > abs(anios[a]["superavit_libre"] or 0):
            anios[a]["superavit_libre"] = monto

    for f in momentos["momento4"]:
        a = anio_de_fecha(f.get("fecha"))
        if a:
            anios[a]["gaceta"] += 1

    for f in momentos["momento2"]:
        a = anio_de_periodo(f.get("periodo")) or anio_de_fecha(f.get("publicado"))
        if a:
            anios[a]["sicop"] += 1
            anios[a]["sicop_monto"] += num(f.get("monto"))

    serie = []
    for a in sorted(anios):
        r = anios[a]
        # Años que solo aparecen por un documento de presupuesto o una liquidación, sin
        # una sola meta ni publicación: en la tabla serían una fila de guiones.
        if not r["metas"] and not r["gaceta"] and not r["sicop"]:
            continue
        pres, gast = r["presupuesto"], r["gastado"]
        if not r["metas"]:
            pres, gast = 0.0, None
        ejec = round(gast / pres * 100, 1) if (pres > 0 and gast is not None) else None
        # Hay municipalidades que llenaron mal el formulario semestral: reportan gastado
        # varias veces el presupuesto. Esas cifras se marcan para no compararlas ni
        # meterlas en la referencia nacional.
        # Segundo control, contra una fuente independiente: lo que el plan dice haber
        # presupuestado frente al presupuesto que la Contraloría le aprobó ese año. Hay
        # municipalidades que declaran en el plan varias veces su propio presupuesto
        # —Sarchí puso ₡36.997 millones en 2024 teniendo ₡4.417 aprobados, La Cruz puso
        # 154 veces el suyo en 2016— y eso hunde la ejecución a un 2% que no es real.
        # Son 19 casos de 1.290, pero son justo los que salían de primeros en cualquier
        # orden por ejecución.
        aprobado = r["inicial"] + r["extraordinario"]
        veces = pres / aprobado if (aprobado > 0 and pres > 0) else None

        alerta = None
        if ejec is not None and ejec > 150:
            alerta = "gastado muy por encima de lo presupuestado: la municipalidad llenó el reporte de forma inconsistente"
        elif veces is not None and veces > 3:
            alerta = ("el plan declara " + str(round(veces)) + " veces el presupuesto que le aprobó "
                      "la Contraloría ese año: la cifra del plan no cuadra con su propio presupuesto")
        elif pres > 0 and gast is None and a != ANIO_EN_CURSO:
            alerta = "la municipalidad no reportó cuánto gastó ese año"
        serie.append({
            "anio": a,
            "presupuesto": round(pres) or None,
            "gastado": round(gast) if gast is not None else None,
            "ejecucion": ejec,
            "sin_ejecutar": round(pres - gast) if (pres > 0 and gast is not None and not alerta) else None,
            "metas": r["metas"],
            "metas_medibles": r["metas_medibles"] or None,
            "metas_cumplidas": r["metas_cumplidas"] if r["metas_medibles"] else None,
            "superavit_libre": round(r["superavit_libre"]) or None,
            "pagina": r["pagina"],
            "alerta": alerta,
            "inicial": round(r["inicial"]) or None,
            "extraordinario": round(r["extraordinario"]) or None,
            "liquidacion": round(r["liquidacion"]) or None,
            "aprobacion": r["aprobacion"],
            "rechazos": r["rechazos"] or None,
            "pedido_rechazado": round(r["pedido_rechazado"]) or None,
            "pedido_inicial": round(r["pedido_inicial"]) or None,
            "rechazo_inicial": r["rechazo_inicial"] or None,
            "gaceta": r["gaceta"],
            "sicop": r["sicop"],
            "sicop_monto": round(r["sicop_monto"]) or None,
        })

    # ---- en qué gasta: el presupuesto repartido por servicio
    # Se usa la misma regla que para la plata del año (una fila por meta, la del
    # periodo más avanzado), para que los totales por servicio sumen lo mismo que la
    # fila del año y no aparezca una cifra distinta según dónde se mire.
    servicios: dict[str, dict] = {}
    anios_serv = [a for a in sorted(plan_por_anio) if a <= ANIO_EN_CURSO]
    if anios_serv:
        ultimo_con_datos = anios_serv[-1]
        porServ: dict[str, list[dict]] = defaultdict(list)
        for f in plan_por_anio[ultimo_con_datos]:
            nombre = servicio_de(f.get("programa"))
            if nombre:
                porServ[nombre].append(f)
        for nombre, filas_s in porServ.items():
            pres, gast, metas_s = plata_del_anio(filas_s)
            if pres <= 0:
                continue
            servicios[nombre] = {
                "presupuesto": round(pres),
                "gastado": round(gast) if gast is not None else None,
                "metas": metas_s,
            }

    # ---- el hilo por tema: dónde aparece cada palabra clave, fuente por fuente
    temas = []
    for palabra in ATAJOS:
        plan = [f for f in momentos["momento1"] if palabra in (f.get("palabras") or [])]
        compra = [f for f in momentos["momento2"] if palabra in (f.get("palabras") or [])]
        publi = [f for f in momentos["momento4"] if palabra in (f.get("palabras") or [])]
        if not (plan or compra or publi):
            continue
        anios_plan = sorted({f["anio"] for f in plan if f.get("anio")})
        # Mismo cuidado que arriba: el presupuesto de una meta no se suma entre periodos.
        pres_tema = gast_tema = 0.0
        metas_tema = 0
        reporto_tema = False
        plan_por_anio_tema: dict[str, list[dict]] = defaultdict(list)
        for f in plan:
            plan_por_anio_tema[f.get("anio") or ""].append(f)
        for filas_a in plan_por_anio_tema.values():
            p, g, m = plata_del_anio(filas_a)
            pres_tema += p
            if g is not None:
                gast_tema += g
                reporto_tema = True
            metas_tema += m
        # Misma distinción que en la serie: sin reporte de gasto no hay porcentaje que
        # calcular. Decir que gastó el 0% de lo asignado sería inventarle un dato.
        gastado_tema = gast_tema if reporto_tema else None
        # Igual que en la serie por año: si el reporte de la municipalidad da un gasto
        # muy por encima de lo asignado, la proporción no se publica en vez de publicar
        # un 187% que no significa nada.
        ejec_tema = round(gastado_tema / pres_tema * 100) if (pres_tema > 0 and gastado_tema is not None) else None
        temas.append({
            "palabra": palabra,
            "etiqueta": ETIQUETAS.get(palabra, palabra),
            "plan_anios": anios_plan,
            "plan_metas": metas_tema,
            "plan_presupuesto": round(pres_tema) or None,
            "plan_gastado": round(gastado_tema) if gastado_tema is not None else None,
            "plan_ejecucion": ejec_tema if (ejec_tema is not None and ejec_tema <= 150) else None,
            "compra_anios": sorted({x for f in compra if (x := anio_de_periodo(f.get("periodo")))}),
            "compra_lineas": len(compra),
            "compra_monto": round(sum(num(f.get("monto")) for f in compra)) or None,
            "gaceta_anios": sorted({x for f in publi if (x := anio_de_fecha(f.get("fecha")))}),
            "gaceta_publicaciones": len(publi),
        })

    return {"anios": serie, "temas": temas,
            "servicios": servicios,
            "servicios_anio": anios_serv[-1] if anios_serv else None}


def main() -> int:
    cantones_crudos = cargar(CANTONES)["cantones"]
    cantones_por_cod = {c["cod"]: c for c in cantones_crudos}

    por_cantón: dict[str, dict[str, list]] = {
        c["cod"]: {"momento0": [], "momento1": [], "momento2": [], "momento3": [], "momento4": []}
        for c in cantones_crudos
    }

    # ---------------------------------------------------------- SIPP

    sipp_path = DATOS / "sipp" / "sipp.json"
    if sipp_path.exists():
        indice = cargar(sipp_path)["indice"]

        aprobaciones = cargar(DATOS / "sipp" / "aprobaciones.json")
        for fila in aprobaciones:
            cod = (fila.get("canton") or {}).get("cod")
            if cod not in por_cantón:
                continue
            por_cantón[cod]["momento0"].append({
                "anio": fila.get("anio"),
                "documento": fila.get("documento"),
                "estado": fila.get("estado"),
                "ingreso_propuesto": fila.get("ingreso_propuesto"),
                "ingreso_aprobado": fila.get("ingreso_aprobado"),
                "egreso_propuesto": fila.get("egreso_propuesto"),
                "egreso_aprobado": fila.get("egreso_aprobado"),
            })

        for entrada in indice.get("planificacion", []):
            filas = cargar(DATOS / "sipp" / "planificacion" / f"{entrada['anio']}.json")
            for fila in filas:
                cod = (fila.get("canton") or {}).get("cod")
                if cod not in por_cantón:
                    continue
                palabras = palabras_detectadas(fila.get("objetivo"), fila.get("meta"), fila.get("producto"))
                por_cantón[cod]["momento1"].append({
                    "anio": fila.get("anio"),
                    "pagina": fila.get("fuente_pagina"),
                    "periodo": fila.get("periodo"),
                    "programa": fila.get("programa"),
                    "programa_norm": programa_norm(fila.get("programa")),
                    "producto": fila.get("producto"),
                    "objetivo": fila.get("objetivo"),
                    "meta": fila.get("meta"),
                    "unidad_medida": fila.get("unidad_medida"),
                    "previsto": fila.get("previsto"),
                    "resultado": fila.get("resultado"),
                    "presupuesto": fila.get("presupuesto"),
                    "gastado": fila.get("gastado"),
                    "palabras": palabras,
                })

        liquidacion = cargar(DATOS / "sipp" / "liquidacion.json")
        for fila in liquidacion:
            cod = (fila.get("canton") or {}).get("cod")
            if cod not in por_cantón:
                continue
            por_cantón[cod]["momento3"].append({
                "anio": fila.get("anio"),
                "tipo_superavit": fila.get("tipo_superavit"),
                # "Período" o "Acumulado": sin esto no se sabe si el monto es lo que
                # sobró ese año o lo que la municipalidad arrastra en total.
                "detalle": fila.get("detalle"),
                "signo": fila.get("signo"),
                "monto": fila.get("monto"),
                "estado": fila.get("estado"),
                "fecha_envio_cgr": fila.get("fecha_envio_cgr"),
            })
    else:
        print("aviso: no hay datos de SIPP bajados todavía (radar/datos/sipp/sipp.json no existe)", file=sys.stderr)

    # ---------------------------------------------------------- SICOP (momento 2)

    sicop_path = DATOS / "programas.json"
    if sicop_path.exists():
        sicop = cargar(sicop_path)
        for doc in sicop.get("documentos", []):
            cod = (doc.get("canton") or {}).get("cod")
            if cod not in por_cantón:
                continue
            for linea in doc.get("lineas", []):
                palabras = palabras_detectadas(linea.get("detalle"), linea.get("bien"))
                por_cantón[cod]["momento2"].append({
                    "doc": doc.get("doc"),
                    "program_id": doc.get("program_id"),
                    "publicado": doc.get("publicado"),
                    "programa": linea.get("programa"),
                    "programa_norm": programa_norm(linea.get("programa")),
                    "bien": linea.get("bien"),
                    "detalle": linea.get("detalle"),
                    "monto": linea.get("monto"),
                    "periodo": linea.get("periodo"),
                    "palabras": palabras,
                })
    else:
        print("aviso: no hay programa de adquisiciones bajado todavía (radar/datos/programas.json no existe)", file=sys.stderr)

    # ---------------------------------------------------------- La Gaceta (momento 4)

    gaceta_path = DATOS / "gaceta" / "gaceta.json"
    if gaceta_path.exists():
        gaceta = cargar(gaceta_path)
        for reg in gaceta.get("registros", []):
            cod = (reg.get("canton") or {}).get("cod")
            if cod not in por_cantón:
                continue
            palabras = (
                [] if DISCIPLINARIO.search(reg.get("texto") or "")
                else palabras_detectadas(reg.get("titulo"), reg.get("texto"))
            )
            por_cantón[cod]["momento4"].append({
                "fecha": reg.get("fecha"),
                "seccion": reg.get("seccion"),
                "titulo": reg.get("titulo"),
                "texto": reg.get("texto"),
                "palabras": palabras,
            })
    else:
        print("aviso: no hay datos de La Gaceta bajados todavía (radar/datos/gaceta/gaceta.json no existe)", file=sys.stderr)

    # ---------------------------------------------------------- escribir

    FICHA.mkdir(parents=True, exist_ok=True)
    DETALLE.mkdir(parents=True, exist_ok=True)
    escritos: set[pathlib.Path] = set()
    cambiados = 0

    indice_salida = []
    resúmenes: dict[str, dict] = {}
    for c in cantones_crudos:
        cod = c["cod"]
        momentos = por_cantón[cod]
        total = sum(len(v) for v in momentos.values())
        if total == 0:
            continue
        resumen = resumir(momentos)
        resúmenes[cod] = resumen
        canton = {"cod": cod, "nombre": c["nombre"], "prov": c["prov"]}

        # Dos archivos y no uno: el reporte que se abre de entrada pesa unos 6 KB, y el
        # registro crudo —que son miles de metas con su texto completo— puede pasar de
        # 6 MB en los cantones grandes. Separarlos es la diferencia entre abrir la ficha
        # al instante o bajar seis megas para ver cuatro cifras. El crudo se baja solo si
        # alguien despliega el detalle del final.
        p_resumen = FICHA / f"{cod}.json"
        escritos.add(p_resumen)
        cambiados += escribir_si_cambio(p_resumen, json.dumps(
            {"canton": canton, "resumen": resumen}, ensure_ascii=False, separators=(",", ":")))

        # Del crudo no va todo: de las metas de planificación solo las que tocan alguna
        # palabra clave (para poder seguir un tema hasta su texto original, que es lo que
        # de verdad se consulta) y las del año en curso. Con las 211.000 metas completas
        # el detalle pesaba 152 MB, que los bajadores volverían a comitear a diario.
        # El histórico completo sigue en radar/datos/sipp/planificacion/ para auditarlo.
        m1_crudo = [f for f in momentos["momento1"]
                    if (f.get("palabras") or []) or f.get("anio") == ANIO_EN_CURSO]
        p_detalle = DETALLE / f"{cod}.json"
        escritos.add(p_detalle)
        cambiados += escribir_si_cambio(p_detalle, json.dumps({
            "canton": canton,
            "momento0": momentos["momento0"],
            "momento1": m1_crudo,
            "momento1_recortado": len(momentos["momento1"]) - len(m1_crudo),
            "momento2": momentos["momento2"],
            "momento3": momentos["momento3"],
            "momento4": momentos["momento4"],
        }, ensure_ascii=False, separators=(",", ":")))

        indice_salida.append({
            "cod": cod, "nombre": c["nombre"], "prov": c["prov"],
            "n0": len(momentos["momento0"]), "n1": len(momentos["momento1"]),
            "n2": len(momentos["momento2"]), "n3": len(momentos["momento3"]),
            "n4": len(momentos["momento4"]),
            **cifras_para_comparar(resumen, ANIO_EN_CURSO),
        })

    # ------------------------------------- montos de SICOP que no se sostienen
    # Hay municipalidades que declaran en SICOP montos imposibles: Curridabat suma
    # ₡9,8 billones en un programa, teniendo un presupuesto anual de ₡18,8 mil
    # millones. No se puede saber desde acá si es un error al llenar el formulario o
    # un decimal mal puesto, así que no se corrige: se marca, para no publicar como
    # hecho una cifra que no se sostiene.
    #
    # La referencia es el presupuesto del año de referencia, el mismo que muestra la
    # tabla de las 84, y no el máximo histórico: ese arrastra los años sucios que ya
    # conocemos (La Cruz aparece con ₡792 mil millones un año, teniendo ₡6,2 mil).
    # Se prefiere el presupuesto del año más reciente con datos: comparar una compra
    # que se anuncia hoy contra el presupuesto de 2018, que es el último que reportó
    # Alajuelita, marcaría como imposibles líneas que no lo son.
    presupuestos_ref = {}
    for c in indice_salida:
        ref = c.get("presupuesto_serv") or c.get("presupuesto")
        if ref:
            presupuestos_ref[c["cod"]] = ref

    # Primer control, sobre el programa entero: 5 veces el presupuesto. Por debajo
    # puede ser legítimo —un contrato de recolección a cuatro años se presupuesta
    # entero— y por encima no hay lectura que lo explique.
    sicop_dudoso = {}
    for cod, r in resúmenes.items():
        referencia = presupuestos_ref.get(cod)
        monto_sicop = sum(f.get("sicop_monto") or 0 for f in r["anios"])
        if not referencia or not monto_sicop:
            continue
        veces = monto_sicop / referencia
        if veces > 5:
            sicop_dudoso[cod] = round(veces)

    # Segundo control, línea por línea, porque el primero no alcanza: Desamparados no
    # lo dispara como total, pero declara UNA sola línea de ₡115,4 mil millones, el
    # 663% de su presupuesto anual. Ninguna línea puede superar el presupuesto de su
    # propia municipalidad, ni el de la municipalidad más grande del país, que es el
    # techo de cualquier compra municipal. El segundo tope atrapa además las líneas de
    # los concejos de distrito, que no tienen presupuesto propio acá.
    tope_nacional = max(presupuestos_ref.values()) if presupuestos_ref else None

    (DATOS / "sicop_revision.json").write_text(json.dumps({
        "generado": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "umbral_programa": 5,
        "tope_nacional": tope_nacional,
        "aviso": ("Hay municipalidades que declararon en SICOP montos que no se sostienen "
                  "contra su propio presupuesto. No se corrigen, porque no se puede saber "
                  "desde acá si es un error al llenar el formulario o un decimal mal "
                  "puesto: se advierten y se dejan fuera de los totales."),
        "cantones": sicop_dudoso,
        "presupuestos": presupuestos_ref,
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Programas de compras que no cuadran con el presupuesto: {len(sicop_dudoso)}.", flush=True)

    # ----------------------------------------- la referencia nacional, año por año
    # Sin esto una cifra no se puede leer: que una municipalidad ejecute el 53% de lo
    # que presupuestó solo dice algo al lado de lo que ejecutaron las demás ese año.
    # Los años marcados con alerta quedan fuera: son reportes mal llenados y moverían
    # la mediana. Tampoco se publica un presupuesto nacional sumado, porque arrastraría
    # esos mismos errores de quienes sí reportaron de más.
    por_anio: dict[str, list[float]] = defaultdict(list)
    for r in resúmenes.values():
        for fila in r["anios"]:
            if fila["ejecucion"] is not None and not fila["alerta"]:
                por_anio[fila["anio"]].append(fila["ejecucion"])
    pais = {
        a: {
            "ejecucion_mediana": round(statistics.median(vals), 1),
            "cantones": len(vals),
        }
        for a, vals in sorted(por_anio.items())
    }

    aviso = (
        "El cruce entre fuentes es por nombre de programa presupuestario y por palabra "
        "clave: no hay un identificador común entre el SIPP, SICOP y La Gaceta. Lo que "
        "se marca como relacionado es una posible correspondencia, nunca un hecho probado."
    )
    aviso_cobertura = (
        "Un año sin cifras no quiere decir que la municipalidad no haya presupuestado: "
        "quiere decir que el SIPP no devolvió datos suyos ese año. En los años viejos "
        "faltan municipalidades, y en los recientes están las 84."
    )
    p_indice = FICHA / "indice.json"
    escritos.add(p_indice)
    cambiados += escribir_si_cambio(p_indice,
        json.dumps({
            "generado": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
            "anio_en_curso": str(dt.date.today().year),
            "aviso": aviso,
            "aviso_cobertura": aviso_cobertura,
            "atajos": [{"clave": a, "etiqueta": ETIQUETAS.get(a, a)} for a in ATAJOS],
            "servicios": [n for n, _ in SERVICIOS],
            "pais": pais,
            "cantones": sorted(indice_salida, key=lambda c: c["nombre"]),
        }, ensure_ascii=False, indent=1))

    # Cantones que salieron del todo (dejaron de tener datos): su archivo ya no vale.
    for carpeta in (FICHA, DETALLE):
        for viejo in carpeta.glob("*.json"):
            if viejo not in escritos:
                viejo.unlink()

    print(f"Ficha armada para {len(indice_salida)} cantones con algún dato, de {len(cantones_crudos)}.", flush=True)
    print(f"Archivos reescritos: {cambiados} (los demás quedaron igual).", flush=True)
    print(f"Referencia nacional calculada para {len(pais)} años.", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
