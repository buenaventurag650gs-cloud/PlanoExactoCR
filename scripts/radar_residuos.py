#!/usr/bin/env python3
"""Arma radar/datos/residuos.json: lo que le cuesta la basura a cada municipalidad.

La gestión de residuos sólidos es el servicio municipal más caro después de la
vialidad, y es el que más se siente: casi ₡1 de cada ₡10 del presupuesto municipal
del país se va en recoger, trasladar y disponer la basura. Esta pestaña lo sigue
por las mismas tres fuentes que el resto de RADAR, y agrega una cuarta lectura que
solo aplica acá: en qué PARTIDA se va esa plata, es decir si la municipalidad paga
planilla y camiones propios o le paga a un tercero.

  · SIPP (Contraloría)  lo que presupuestó y gastó en el servicio, por año.
  · SIPP, egresos por cuenta  la partida: remuneraciones, servicios, materiales,
    bienes duraderos. Esta página del SIPP corta a las 10.000 filas, que se consumen
    con dos municipalidades, así que hoy solo hay dos: se muestra lo que hay y se
    dice de cuáles es.
  · SICOP  lo que anunció que iba a comprar.
  · La Gaceta  lo que publicó: el reglamento, la tarifa, la convocatoria.

Montos de SICOP: se excluyen los que no se sostienen contra el presupuesto de la
propia municipalidad, con las mismas dos reglas que usa el buscador (ver
radar_ficha.py). Sin ese filtro el total nacional da ₡394 mil millones, cuatro veces
lo que el país entero presupuesta para basura.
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

# Qué cuenta como residuos. Se pide que el tema aparezca varias veces, no una mención
# de paso: una notificación de omisión de deberes que recuerda "disponer adecuadamente
# los residuos" no es una publicación sobre el servicio de basura.
RESIDUOS = re.compile(
    r"residuo|basura|desecho s[oó]lid|recolecci[oó]n de basura|reciclaj|"
    r"relleno sanitario|material valorizable|centro de acopio",
    re.I,
)
MENCIONES_MINIMAS = 3

# El tipo de acto, en el orden en que se prueba: de lo más específico a lo más general.
TIPOS = [
    ("audiencia", re.compile(r"audiencia p[uú]blica|consulta p[uú]blica|somete a consulta", re.I)),
    ("tarifa", re.compile(r"tarifa|tasa trimestral|por trimestre|estudio tarifario|"
                          r"actualizaci[oó]n de (la )?tasa", re.I)),
    ("reglamento", re.compile(r"reglamento|proyecto de reglamento", re.I)),
    ("plan", re.compile(r"plan municipal (para )?la gesti[oó]n integral|PMGIRS", re.I)),
    ("contratación", re.compile(r"licitaci[oó]n|contrataci[oó]n|adjudicaci[oó]n", re.I)),
]

# Los documentos del SIPP que sirven para leer la partida, en orden de preferencia: la
# liquidación es el cierre del año; si no está, el informe de ejecución.
DOC_PARTIDA = ["Liquidación Presupuestaria", "Informes de ejecución"]


def num(txt: str | None) -> float:
    """'114.313.530,34' → 114313530.34. El SIPP usa punto de miles y coma decimal."""
    if not txt:
        return 0.0
    limpio = re.sub(r"[^\d,.-]", "", txt).replace(".", "").replace(",", ".")
    try:
        return float(limpio)
    except ValueError:
        return 0.0


def es_de_residuos(texto: str) -> bool:
    return len(RESIDUOS.findall(texto)) >= MENCIONES_MINIMAS


def tipo_de(texto: str) -> str:
    for nombre, patron in TIPOS:
        if patron.search(texto):
            return nombre
    return "otro"


def extracto_de(texto: str, largo: int = 240) -> str:
    """El comienzo de la publicación, que es donde va el nombre del acto.

    Antes se tomaba el trozo alrededor de la primera mención de "residuos", y eso
    salía mal por dos lados: empezaba a media palabra ("…ilancia en la comunidad") y
    dos publicaciones distintas del mismo reglamento daban un extracto idéntico, que
    hace dudar de si son la misma. El encabezado dice de qué acto se trata.
    """
    t = re.sub(r"\s+", " ", texto).strip()
    if len(t) <= largo:
        return t
    corte = t.rfind(" ", 0, largo)          # nunca cortar una palabra por la mitad
    return t[:corte if corte > largo * 0.6 else largo].rstrip(" ,;.") + "…"


def cargar(path: pathlib.Path):
    with path.open(encoding="utf-8") as f:
        return json.load(f)


# --------------------------------------------------------------- las partidas
def partidas_por_canton() -> tuple[dict[str, dict[str, float]], list[str]]:
    """Del CSV de egresos por cuenta: en qué partida se va la plata de la basura.

    Devuelve {nombre de institución: {partida: monto}} y la lista de municipalidades
    que alcanzó a cubrir la bajada, porque hoy son dos de 84 y eso hay que decirlo.
    """
    filas = []
    for archivo in sorted(BAJADAS.glob("*/egresos_por_cuenta_*.csv")):
        try:
            with archivo.open(encoding="latin-1") as f:
                filas.extend(csv.DictReader(f, delimiter=";"))
        except OSError:
            continue
    if not filas:
        return {}, []

    # Una sola clase de documento por institución, para no sumar dos veces la misma
    # plata: la liquidación del año si está, si no el informe de ejecución.
    docs_por_inst: dict[str, set[str]] = defaultdict(set)
    for f in filas:
        docs_por_inst[f["Institución"]].add(f["Documento"])
    elegido = {}
    for inst, docs in docs_por_inst.items():
        for preferido in DOC_PARTIDA:
            if preferido in docs:
                elegido[inst] = preferido
                break

    salida: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    for f in filas:
        inst = f["Institución"]
        if f["Documento"] != elegido.get(inst):
            continue
        if not es_de_residuos(f["Programa"]) and not RESIDUOS.search(f["Programa"]):
            continue
        partida = cl.partida_de_egreso(f["Cuenta"])
        if not partida:
            continue
        salida[inst][partida] += num(f.get("Aprobado") or f.get("Propuesto"))

    cubiertas = sorted(
        inst for inst in salida
        if inst.startswith("MUNICIPALIDAD") and sum(salida[inst].values()) > 0
    )
    return {k: dict(v) for k, v in salida.items()}, cubiertas


def main() -> int:
    indice = cargar(DATOS / "ficha" / "indice.json")
    revision = cargar(DATOS / "sicop_revision.json")
    programas = cargar(DATOS / "programas.json")
    gaceta = cargar(DATOS / "gaceta" / "gaceta.json")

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
            if not RESIDUOS.search(texto):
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
                    })
            else:
                s["fuera"] += 1

    # ----------------------------------------------------------- La Gaceta
    publicaciones: dict[str, list] = defaultdict(list)
    for r in gaceta.get("registros", []):
        cod = (r.get("canton") or {}).get("cod")
        if not cod or not es_de_residuos(r.get("texto") or ""):
            continue
        publicaciones[cod].append({
            "fecha": r.get("fecha"),
            "tipo": tipo_de(r["texto"]),
            # Las tres grafías de RÉGIMEN MUNICIPAL que usa La Gaceta se unifican acá.
            "seccion": re.sub(r"REG[IÍ]ME[NÉ]N?\s+MUNICIPAL", "RÉGIMEN MUNICIPAL",
                              (r.get("seccion") or "").upper()),
            "extracto": extracto_de(r["texto"]),
        })
    for lista in publicaciones.values():
        lista.sort(key=lambda p: p["fecha"] or "", reverse=True)

    # ----------------------------------------------------------- partidas
    partidas, cubiertas = partidas_por_canton()

    def partidas_de(nombre: str) -> dict | None:
        objetivo = "MUNICIPALIDAD DE " + re.sub(r"[^A-ZÁÉÍÓÚÑ ]", "", nombre.upper())
        for inst, valores in partidas.items():
            if inst.upper().replace("Í", "I").replace("Á", "A").startswith(
                objetivo.replace("Í", "I").replace("Á", "A")[:26]
            ):
                return {k: round(v) for k, v in sorted(valores.items(), key=lambda x: -x[1])}
        return None

    # ------------------------------------------------------------ armado
    cantones = []
    pais_residuos = pais_total = 0.0
    for c in indice["cantones"]:
        cod = c["cod"]
        servicios = c.get("servicios") or {}
        residuos = servicios.get("Residuos")
        # El presupuesto del MISMO año del que son las cifras por servicio, no el del
        # último año cerrado que reportó: Aserrí reportó por última vez en 2022 y sus
        # cifras por servicio son de 2026, y mezclarlos daba un 72% que es falso.
        total = c.get("presupuesto_serv") or c.get("presupuesto")
        if residuos:
            pais_residuos += residuos
        if total:
            pais_total += total
        s = sicop.get(cod)
        cantones.append({
            "cod": cod,
            "nombre": c["nombre"],
            "prov": c["prov"],
            "residuos": round(residuos) if residuos else None,
            "presupuesto": total,
            "peso": round(residuos / total * 100, 1) if (residuos and total) else None,
            "anio": c.get("servicios_anio"),
            "sicop_lineas": s["lineas"] if s else 0,
            "sicop_monto": round(s["monto"]) or None if s else None,
            "sicop_fuera": s["fuera"] if s else 0,
            "sicop_ejemplos": s["ejemplos"] if s else [],
            "gaceta": publicaciones.get(cod, []),
            "partidas": partidas_de(c["nombre"]),
        })

    salida = {
        "generado": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "aviso": (
            "Lo que cada municipalidad presupuestó para el servicio de basura, lo que "
            "anunció que iba a comprar y lo que publicó. Los montos de SICOP que no se "
            "sostienen contra el presupuesto de la propia municipalidad quedan fuera de "
            "las sumas, y se dice cuántas líneas fueron."
        ),
        "aviso_partidas": (
            "La página del SIPP que trae el desglose por partida corta a las 10.000 "
            "filas, y esas se consumen con dos municipalidades. Por eso el desglose "
            "existe hoy solo para las que alcanzó la bajada."
        ),
        "pais": {
            "residuos": round(pais_residuos),
            "presupuesto": round(pais_total),
            "peso": round(pais_residuos / pais_total * 100, 1) if pais_total else None,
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

    destino = DATOS / "residuos.json"
    destino.write_text(json.dumps(salida, ensure_ascii=False, indent=1), encoding="utf-8")
    p = salida["pais"]
    print(f"Residuos: ₡{p['residuos']/1e9:,.1f} mil M presupuestados "
          f"({p['peso']}% del presupuesto municipal del país).", flush=True)
    print(f"  SICOP: {p['sicop_lineas']} líneas en {p['con_sicop']} municipalidades "
          f"(₡{p['sicop_monto']/1e9:,.1f} mil M; {p['sicop_fuera']} líneas fuera por no cuadrar).",
          flush=True)
    print(f"  La Gaceta: {p['gaceta']} publicaciones en {p['con_gaceta']} municipalidades.",
          flush=True)
    print(f"  Partidas: {len(cubiertas)} municipalidades con desglose.", flush=True)
    print(f"  {destino.relative_to(RAIZ)} escrito ({destino.stat().st_size // 1024} KB).",
          flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
