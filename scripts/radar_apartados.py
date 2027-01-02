#!/usr/bin/env python3
"""Arma radar/datos/apartados.json: los "apartados especiales" de la ficha.

Son temas que merecen más que una tarjeta más entre "los hilos": uno porque la
plata que mueven es grande, otro porque la partida por cuenta dice algo que no se
ve en ninguna otra parte (si el servicio lo sostiene la municipalidad con gente y
equipo propios, o si le paga a un tercero). Empezó siendo solo residuos sólidos,
pero el mecanismo no tiene nada de residuos-específico, así que este script lo
generaliza: agrega el mismo tratamiento a seguridad y alcantarillado.

Por tema, cada uno sigue las mismas cuatro fuentes:

  · SIPP (Contraloría)  lo que presupuestó y gastó en el servicio, por año.
  · SIPP, egresos por cuenta  la partida: remuneraciones, servicios, materiales,
    bienes duraderos. Esta página del SIPP corta a las 10.000 filas, que se consumen
    con dos municipalidades, así que hoy solo hay dos: se muestra lo que hay y se
    dice de cuáles es.
  · SICOP  lo que anunció que iba a comprar.
  · La Gaceta  lo que publicó: el reglamento, la tarifa, la convocatoria.

Montos de SICOP: se excluyen los que no se sostienen contra el presupuesto de la
propia municipalidad, con las mismas dos reglas que usa el buscador (ver
radar_ficha.py).
"""

from __future__ import annotations

import csv
import datetime as dt
import json
import pathlib
import re
import sys
from collections import defaultdict

RAIZ = pathlib.Path(__file__).resolve().parent.parent
DATOS = RAIZ / "radar" / "datos"
BAJADAS = DATOS / "sipp" / "bajadas"

sys.path.insert(0, str(RAIZ / "scripts"))
import clasificador as cl  # noqa: E402
from radar_adquisiciones import sin_tildes  # noqa: E402

# El tipo de acto, en el orden en que se prueba: de lo más específico a lo más
# general. Es el mismo para todos los temas salvo donde se anota lo contrario.
TIPOS_BASE = [
    ("audiencia", re.compile(r"audiencia p[uú]blica|consulta p[uú]blica|somete a consulta", re.I)),
    ("tarifa", re.compile(r"tarifa|tasa trimestral|por trimestre|estudio tarifario|"
                          r"actualizaci[oó]n de (la )?tasa", re.I)),
    ("reglamento", re.compile(r"reglamento|proyecto de reglamento", re.I)),
    ("contratación", re.compile(r"licitaci[oó]n|contrataci[oó]n|adjudicaci[oó]n", re.I)),
]

# Un proceso disciplinario contra un funcionario nombra el departamento donde trabaja
# ("Policía Municipal", "Alcantarillado Sanitario") tantas veces como un acto de
# verdad sobre ese servicio, y pasa el umbral de menciones igual. Para "seguridad"
# esto era el 58% de lo que se detectaba: el nombre del puesto es el mismo que el del
# servicio. No es un acto sobre el servicio, es un trámite de personal.
DISCIPLINARIO = re.compile(r"disciplinari|traslado de cargos|asuntos laborales", re.I)

# Los documentos del SIPP que sirven para leer la partida, en orden de preferencia: la
# liquidación es el cierre del año; si no está, el informe de ejecución.
DOC_PARTIDA = ["Liquidación Presupuestaria", "Informes de ejecución"]

TEMAS = {
    "residuos": {
        "etiqueta": "Gestión de residuos sólidos",
        "intro": (
            "La basura es el servicio municipal más caro después de la vialidad, y "
            "el único donde se alcanza a ver cómo lo sostiene esta municipalidad: "
            "con gente y camiones propios, o pagándole a un tercero."
        ),
        "servicio": "Residuos",
        "patron": re.compile(
            r"residuo|basura|desecho s[oó]lid|recolecci[oó]n de basura|reciclaj|"
            r"relleno sanitario|material valorizable|centro de acopio",
            re.I,
        ),
        "tipos": TIPOS_BASE + [
            ("plan", re.compile(r"plan municipal (para )?la gesti[oó]n integral|PMGIRS", re.I)),
        ],
    },
    "seguridad": {
        "etiqueta": "Seguridad y policía municipal",
        "intro": (
            "Cada vez más municipalidades arman su propia policía, en vez de depender "
            "solo de Fuerza Pública. Acá se ve si lo hacen con planilla y patrullas "
            "propias o contratando un servicio de vigilancia privada."
        ),
        "servicio": "Seguridad",
        "patron": re.compile(
            r"polic[ií]a municipal|seguridad ciudadana|seguridad municipal|"
            r"vigilancia comunitaria|c[aá]mar[ae]s? de seguridad|video ?vigilancia",
            re.I,
        ),
        "tipos": TIPOS_BASE,
    },
    "alcantarillado": {
        "etiqueta": "Alcantarillado y aguas residuales",
        "intro": (
            "El alcantarillado sanitario es obra cara y de años: acá se ve qué tanto "
            "pesa en el presupuesto de esta municipalidad y si lo opera ella misma o "
            "lo tiene delegado (a AyA, casi siempre)."
        ),
        "servicio": "Alcantarillado",
        "patron": re.compile(
            r"alcantarill|aguas residuales|saneamiento|planta de tratamiento|\bpluvial\b",
            re.I,
        ),
        "tipos": TIPOS_BASE,
    },
}


def num(txt: str | None) -> float:
    """'114.313.530,34' → 114313530.34. El SIPP usa punto de miles y coma decimal."""
    if not txt:
        return 0.0
    limpio = re.sub(r"[^\d,.-]", "", txt).replace(".", "").replace(",", ".")
    try:
        return float(limpio)
    except ValueError:
        return 0.0


def tipo_de(texto: str, tipos) -> str:
    for nombre, patron in tipos:
        if patron.search(texto):
            return nombre
    return "otro"


def extracto_de(texto: str, largo: int = 240) -> str:
    """El comienzo de la publicación, que es donde va el nombre del acto.

    Se toma el encabezado y no el trozo alrededor de la primera mención del tema,
    para no empezar a media palabra y para que dos publicaciones del mismo acto no
    den extractos idénticos que hacen dudar de si son la misma.
    """
    t = re.sub(r"\s+", " ", texto).strip()
    if len(t) <= largo:
        return t
    corte = t.rfind(" ", 0, largo)          # nunca cortar una palabra por la mitad
    return t[:corte if corte > largo * 0.6 else largo].rstrip(" ,;.") + "…"


def cargar(path: pathlib.Path):
    with path.open(encoding="utf-8") as f:
        return json.load(f)


# ------------------------------------------------------------------- las partidas
# Con 17 años de bajadas (2010-2026 x 84 municipalidades = más de 1400 CSV), cargar
# cada fila en un solo list gigante tumbaba el proceso por memoria, y encima
# partidas_por_canton() se llama una vez por cada tema (residuos/seguridad/
# alcantarillado), así que lo repetía 3 veces. Se cachea en dos pasadas:
# 1) un pase liviano que solo mira Institución/Documento/Año (sin guardar filas)
#    para elegir, por institución, qué documento y año usar;
# 2) un segundo pase que guarda, ya filtradas al documento/año elegido, solo las
#    tres columnas que el agregado por tema necesita (institución, programa,
#    partida, monto) — el resto de cada fila se descarta de inmediato.
# Así la caché que vive en memoria entre los 3 llamados es una fracción chica
# del total (solo el documento/año elegido de cada institución, no los 17 años).
_FILAS_ELEGIDAS_CACHE: list[tuple[str, str, str, float]] | None = None


def _filas_elegidas() -> list[tuple[str, str, str, float]]:
    global _FILAS_ELEGIDAS_CACHE
    if _FILAS_ELEGIDAS_CACHE is not None:
        return _FILAS_ELEGIDAS_CACHE

    archivos = sorted(BAJADAS.glob("*/egresos_por_cuenta_*.csv"))

    # Pase 1: solo los tres campos que deciden qué documento/año usar por institución.
    anios_por_inst_doc: dict[tuple[str, str], set[str]] = defaultdict(set)
    for archivo in archivos:
        try:
            with archivo.open(encoding="latin-1") as f:
                for fila in csv.DictReader(f, delimiter=";"):
                    anios_por_inst_doc[(fila["Institución"], fila["Documento"])].add(fila["Año"])
        except OSError:
            continue

    # Una sola clase de documento, de un solo año, por institución: con la bajada
    # cubriendo ya varios años a la vez, sumar todo lo que calce el tipo de documento
    # sin fijar el año contaría la misma plata repetida una vez por cada año bajado.
    # Se prefiere la liquidación sobre el informe de ejecución, y dentro de esa
    # preferencia, el año más reciente que la tenga.
    elegido: dict[str, tuple[str, str]] = {}
    for (inst, doc), anios in anios_por_inst_doc.items():
        if doc not in DOC_PARTIDA:
            continue
        anio_mas_reciente = max(anios)
        actual = elegido.get(inst)
        mejor = (
            actual is None
            or DOC_PARTIDA.index(doc) < DOC_PARTIDA.index(actual[0])
            or (doc == actual[0] and anio_mas_reciente > actual[1])
        )
        if mejor:
            elegido[inst] = (doc, anio_mas_reciente)
    del anios_por_inst_doc

    # Pase 2: solo guardar, ya filtradas al documento/año elegido, las columnas
    # que el agregado necesita — nunca la fila completa.
    filas: list[tuple[str, str, str, float]] = []
    for archivo in archivos:
        try:
            with archivo.open(encoding="latin-1") as f:
                for fila in csv.DictReader(f, delimiter=";"):
                    inst = fila["Institución"]
                    if (fila["Documento"], fila["Año"]) != elegido.get(inst):
                        continue
                    filas.append((
                        inst,
                        fila["Programa"] or "",
                        fila["Cuenta"],
                        num(fila.get("Aprobado") or fila.get("Propuesto")),
                    ))
        except OSError:
            continue

    _FILAS_ELEGIDAS_CACHE = filas
    return filas


def partidas_por_canton(patron: re.Pattern) -> tuple[dict[str, dict[str, float]], list[str]]:
    """Del CSV de egresos por cuenta: en qué partida se va la plata del tema.

    Devuelve {nombre de institución: {partida: monto}} y la lista de municipalidades
    que alcanzó a cubrir la bajada, porque hoy son dos de 84 y eso hay que decirlo.
    """
    filas = _filas_elegidas()
    if not filas:
        return {}, []

    salida: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    for inst, programa, cuenta, monto in filas:
        if not patron.search(programa):
            continue
        partida = cl.partida_de_egreso(cuenta)
        if not partida:
            continue
        salida[inst][partida] += monto

    cubiertas = sorted(
        inst for inst in salida
        if inst.startswith("MUNICIPALIDAD") and sum(salida[inst].values()) > 0
    )
    return {k: dict(v) for k, v in salida.items()}, cubiertas


def armar_tema(clave: str, cfg: dict, indice, revision, programas, gaceta) -> dict:
    patron = cfg["patron"]
    dudosos = revision.get("cantones") or {}
    presupuestos = revision.get("presupuestos") or {}
    tope = revision.get("tope_nacional")

    def monto_vale(cod: str | None, monto) -> bool:
        """Las mismas dos reglas del buscador, para no publicar cifras que no cuadran."""
        if cod and cod in dudosos:
            return False
        if not isinstance(monto, (int, float)):
            return False
        propio = presupuestos.get(cod) if cod else None
        if propio and monto > propio:
            return False
        return not (tope and monto > tope)

    # ------------------------------------------------------------ SICOP
    sicop: dict[str, dict] = defaultdict(lambda: {"lineas": 0, "monto": 0.0, "fuera": 0,
                                                  "ejemplos": []})
    for d in programas.get("documentos", []):
        cod = (d.get("canton") or {}).get("cod")
        if not cod:
            continue
        for l in d.get("lineas", []):
            texto = " ".join(str(l.get(k) or "") for k in ("bien", "detalle", "programa"))
            if not patron.search(texto):
                continue
            s = sicop[cod]
            s["lineas"] += 1
            if monto_vale(cod, l.get("monto")):
                s["monto"] += l["monto"]
                if len(s["ejemplos"]) < 3 and (l.get("detalle") or l.get("bien")):
                    s["ejemplos"].append({
                        "que": (l.get("detalle") or l.get("bien") or "")[:110],
                        "monto": l["monto"],
                        "periodo": l.get("periodo") or "",
                        "program_id": d.get("program_id"),
                    })
            else:
                s["fuera"] += 1

    # ----------------------------------------------------------- La Gaceta
    publicaciones: dict[str, list] = defaultdict(list)
    for r in gaceta.get("registros", []):
        cod = (r.get("canton") or {}).get("cod")
        texto = r.get("texto") or ""
        if not cod or len(patron.findall(texto)) < 3 or DISCIPLINARIO.search(texto):
            continue
        publicaciones[cod].append({
            "fecha": r.get("fecha"),
            "tipo": tipo_de(texto, cfg["tipos"]),
            "extracto": extracto_de(texto),
        })
    for lista in publicaciones.values():
        lista.sort(key=lambda p: p["fecha"] or "", reverse=True)

    # ----------------------------------------------------------- partidas
    partidas, cubiertas = partidas_por_canton(patron)

    def partidas_de(nombre: str) -> dict | None:
        # sin_tildes quita todos los acentos, no solo Í y Á: "San José" no calzaba
        # contra "MUNICIPALIDAD DE SAN JOSE" (el SIPP no acentúa) hasta que se usó.
        objetivo = sin_tildes("MUNICIPALIDAD DE " + nombre).upper()
        for inst, valores in partidas.items():
            if sin_tildes(inst).upper().startswith(objetivo[:26]):
                return {k: round(v) for k, v in sorted(valores.items(), key=lambda x: -x[1])}
        return None

    # ------------------------------------------------------------ armado
    cantones = []
    pais_monto = pais_total = 0.0
    for c in indice["cantones"]:
        cod = c["cod"]
        servicios = c.get("servicios") or {}
        monto = servicios.get(cfg["servicio"])
        # El presupuesto del MISMO año del que son las cifras por servicio, no el del
        # último año cerrado que reportó: mezclarlos da una comparación falsa.
        total = c.get("presupuesto_serv") or c.get("presupuesto")
        if monto:
            pais_monto += monto
        if total:
            pais_total += total
        s = sicop.get(cod)
        cantones.append({
            "cod": cod,
            "nombre": c["nombre"],
            "prov": c["prov"],
            "monto": round(monto) if monto else None,
            "presupuesto": total,
            "peso": round(monto / total * 100, 1) if (monto and total) else None,
            "anio": c.get("servicios_anio"),
            "sicop_lineas": s["lineas"] if s else 0,
            "sicop_monto": round(s["monto"]) or None if s else None,
            "sicop_fuera": s["fuera"] if s else 0,
            "sicop_ejemplos": s["ejemplos"] if s else [],
            "gaceta": publicaciones.get(cod, []),
            "partidas": partidas_de(c["nombre"]),
        })

    return {
        "etiqueta": cfg["etiqueta"],
        "intro": cfg["intro"],
        "aviso_partidas": (
            "La página del SIPP que trae el desglose por partida corta a las 10.000 "
            "filas por municipalidad-año, así que se bajó una municipalidad a la vez. "
            "En las más grandes (San José, por ejemplo) el tope igual se alcanza antes "
            "de terminar el año, así que su desglose puede quedar incompleto."
        ),
        "pais": {
            "monto": round(pais_monto),
            "presupuesto": round(pais_total),
            "peso": round(pais_monto / pais_total * 100, 1) if pais_total else None,
            "sicop_monto": round(sum(c["sicop_monto"] or 0 for c in cantones)),
            "sicop_lineas": sum(c["sicop_lineas"] for c in cantones),
            "sicop_fuera": sum(c["sicop_fuera"] for c in cantones),
            "gaceta": sum(len(c["gaceta"]) for c in cantones),
            "con_gaceta": sum(1 for c in cantones if c["gaceta"]),
            "con_sicop": sum(1 for c in cantones if c["sicop_lineas"]),
        },
        "partidas_cubiertas": cubiertas,
        "cantones": cantones,
    }


def main() -> int:
    indice = cargar(DATOS / "ficha" / "indice.json")
    revision = cargar(DATOS / "sicop_revision.json")
    programas = cargar(DATOS / "programas.json")
    gaceta = cargar(DATOS / "gaceta" / "gaceta.json")

    salida = {
        "generado": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "temas": {
            clave: armar_tema(clave, cfg, indice, revision, programas, gaceta)
            for clave, cfg in TEMAS.items()
        },
    }

    destino = DATOS / "apartados.json"
    destino.write_text(json.dumps(salida, ensure_ascii=False, indent=1), encoding="utf-8")

    for clave, t in salida["temas"].items():
        p = t["pais"]
        print(f"{clave}: ₡{p['monto']/1e9:,.1f} mil M presupuestados "
              f"({p['peso']}% del presupuesto municipal del país).", flush=True)
        print(f"  SICOP: {p['sicop_lineas']} líneas en {p['con_sicop']} municipalidades "
              f"(₡{p['sicop_monto']/1e9:,.1f} mil M; {p['sicop_fuera']} líneas fuera por no cuadrar).",
              flush=True)
        print(f"  La Gaceta: {p['gaceta']} publicaciones en {p['con_gaceta']} municipalidades.",
              flush=True)
        print(f"  Partidas: {len(t['partidas_cubiertas'])} municipalidades con desglose.", flush=True)
    print(f"{destino.relative_to(RAIZ)} escrito ({destino.stat().st_size // 1024} KB).", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
