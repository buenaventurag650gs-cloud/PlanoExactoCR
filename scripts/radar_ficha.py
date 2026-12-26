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

import json
import pathlib
import re
import sys
import unicodedata

RAIZ = pathlib.Path(__file__).resolve().parent.parent
DATOS = RAIZ / "radar" / "datos"
FICHA = DATOS / "ficha"
CANTONES = RAIZ / "data" / "base" / "cantones.json"

# La misma lista de atajos que ya usa el buscador de SICOP (app.js), para que
# "posible correspondencia" signifique lo mismo en toda la app.
ATAJOS = [
    "plan regulador", "estudio tarifario", "inventario vial", "plan quinquenal",
    "catastro", "valoracion", "zona maritimo terrestre", "consultoria territorial",
]


def sin_tildes(s: str) -> str:
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return " ".join(s.upper().split())


def palabras_detectadas(*textos: str | None) -> list[str]:
    plano = sin_tildes(" ".join(t for t in textos if t)).lower()
    return [a for a in ATAJOS if a in plano]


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
            palabras = palabras_detectadas(reg.get("titulo"), reg.get("texto"))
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
    for viejo in FICHA.glob("*.json"):
        viejo.unlink()

    indice_salida = []
    for c in cantones_crudos:
        cod = c["cod"]
        momentos = por_cantón[cod]
        total = sum(len(v) for v in momentos.values())
        if total == 0:
            continue
        salida = {
            "canton": {"cod": cod, "nombre": c["nombre"], "prov": c["prov"]},
            **momentos,
        }
        (FICHA / f"{cod}.json").write_text(
            json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
        )
        indice_salida.append({
            "cod": cod, "nombre": c["nombre"], "prov": c["prov"],
            "n0": len(momentos["momento0"]), "n1": len(momentos["momento1"]),
            "n2": len(momentos["momento2"]), "n3": len(momentos["momento3"]),
            "n4": len(momentos["momento4"]),
        })

    aviso = (
        "El cruce entre fuentes es por nombre de programa presupuestario y por palabra "
        "clave: no hay un identificador común entre el SIPP, SICOP y La Gaceta. Lo que "
        "se marca como relacionado es una posible correspondencia, nunca un hecho probado."
    )
    (FICHA / "indice.json").write_text(
        json.dumps({
            "generado": __import__("datetime").datetime.now().astimezone().isoformat(timespec="seconds"),
            "aviso": aviso,
            "atajos": ATAJOS,
            "cantones": sorted(indice_salida, key=lambda c: c["nombre"]),
        }, ensure_ascii=False, indent=1),
        encoding="utf-8",
    )
    print(f"Ficha armada para {len(indice_salida)} cantones con algún dato, de {len(cantones_crudos)}.", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
