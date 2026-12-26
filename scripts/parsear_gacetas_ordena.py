"""Parsea el campo de texto libre `pub` (publicación en La Gaceta) de cada cantón con plan
regulador vigente en data/planes_reguladores.geojson, y escribe ordena/datos/gacetas.json con
una entrada por publicación (no por cantón), para que ORDENA pueda mostrar la línea de tiempo
de modificaciones en vez de un solo bloque de texto.

POR QUÉ

El listado del INVU trae todas las publicaciones de un cantón concatenadas en un solo campo de
texto, sin formato fijo: separador " - ", solo espacios, "de", comas; fechas DD/MM/YYYY o
DD/MM/AA; a veces "Alcance" antes del Gaceta, a veces después o ausente; errores de tipeo
("Gacceta", "Gacetat"); y notas entre paréntesis que no son una publicación nueva sino una
aclaración sobre la anterior ("Anulado por Sala Constitucional...", "Adición al Artículo 14").

Esto SÍ se puede extraer puntualmente (cada mención trae un número de Gaceta y una fecha,
siempre), pero no al 100% de forma automática y confiable: por eso este script marca como
`revisar: true` cualquier entrada cuya fecha o número no pudo separar con confianza, en vez de
adivinar. El texto original (`pub`) se conserva siempre en el campo `original` de cada cantón,
así que la interfaz nunca pierde el dato fuente aunque el parseo falle.

QUÉ NO HACE

No toca data/planes_reguladores.geojson (el Worker principal lo sigue sirviendo tal cual). No
reemplaza planes.json/zonas.json: esto es una cronología informativa a partir de un campo de
texto, no una vigencia con geometría — ésas siguen entrando a mano, una por una, por la regla
de "las vigencias no se sobrescriben" (ver ordena/README.md).

CÓMO SE CORRE

    python3 -I scripts/parsear_gacetas_ordena.py

Escribe ordena/datos/gacetas.json. No toca nada más.
"""

from __future__ import annotations

import json
import pathlib
import re
from datetime import date

RAIZ = pathlib.Path(__file__).resolve().parent.parent
ENTRADA = RAIZ / "data" / "planes_reguladores.geojson"
SALIDA = RAIZ / "ordena" / "datos" / "gacetas.json"

MESES_HOY = date.today().isoformat()

# Una "mención" es un número de Gaceta con su fecha, opcionalmente con un número de Alcance
# antes o después. Capturamos de forma floja y validamos después con regex de fecha.
RE_FECHA = re.compile(r"(\d{1,2})/(\d{1,2})/(\d{2,4})")
# "Gac?c?eta": tolera el typo real encontrado en el listado del INVU ("Gacceta", con c doble).
RE_GACETA_NUM = re.compile(r"Gac+e?tat?\s*N?[°ºo]?\s*[:.]?\s*(\d{1,3})", re.IGNORECASE)
RE_ALCANCE_NUM = re.compile(r"Alcance\s*N?[°ºo]?\s*[:.]?\s*(\d{1,3})", re.IGNORECASE)

# Notas entre paréntesis: se guardan aparte, pegadas a la mención más cercana que las precede,
# y NUNCA se cuentan como una publicación nueva.
RE_PARENTESIS = re.compile(r"\(([^()]*)\)")


def normalizar_anno(a: str) -> int:
    n = int(a)
    if n < 100:
        # Dos dígitos: el corpus va de 1980 a 2026, así que 00-26 es 2000s y 27-99 es 1900s.
        n = 2000 + n if n <= 26 else 1900 + n
    return n


def fecha_iso(d: str, m: str, a: str) -> str | None:
    try:
        dd, mm, aa = int(d), int(m), normalizar_anno(a)
        fecha = date(aa, mm, dd)
        return fecha.isoformat()
    except ValueError:
        return None


def parsear_pub(texto_original: str):
    """Devuelve (lista_de_publicaciones, revisar_bool, razon_o_None)."""
    t = texto_original.strip()
    # Separar notas entre paréntesis del resto, guardándolas para adjuntarlas a la última
    # mención antes de cada paréntesis.
    notas_por_posicion = []
    for m in RE_PARENTESIS.finditer(t):
        notas_por_posicion.append((m.start(), m.group(1).strip()))
    sin_parentesis = RE_PARENTESIS.sub(" ", t)

    fechas = list(RE_FECHA.finditer(sin_parentesis))
    if not fechas:
        return [], True, "no se encontró ninguna fecha reconocible"

    publicaciones = []
    cursor = 0
    revisar = False
    razones = []
    for i, fm in enumerate(fechas):
        # El tramo de texto entre la fecha anterior (o el inicio) y esta fecha trae el/los
        # número(s) de Gaceta y de Alcance que le corresponden a ESTA fecha.
        tramo = sin_parentesis[cursor:fm.end()]
        cursor = fm.end()

        iso = fecha_iso(fm.group(1), fm.group(2), fm.group(3))
        if iso is None:
            revisar = True
            razones.append("fecha inválida: " + fm.group(0))
            continue

        g = RE_GACETA_NUM.search(tramo)
        al = RE_ALCANCE_NUM.search(tramo)
        if not g:
            revisar = True
            razones.append("sin número de Gaceta reconocible cerca de " + fm.group(0))

        pub = {
            "fecha": iso,
            "gaceta": g.group(1) if g else None,
            "alcance": al.group(1) if al else None
        }
        publicaciones.append(pub)

    # Notas entre paréntesis: se adjuntan a la última publicación (no sabemos a cuál mención
    # exacta corresponden sin la posición original, y casi siempre hay una sola nota al final).
    notas = [n for _, n in notas_por_posicion]
    if notas and publicaciones:
        publicaciones[-1]["nota"] = "; ".join(notas)
    elif notas:
        revisar = True
        razones.append("hay una nota entre paréntesis pero no se pudo asociar a una publicación")

    # Si el número de menciones de "Gaceta" en el texto no coincide con las fechas encontradas,
    # el separado pudo quedar mal hecho (p. ej. dos Gacetas comparten una sola fecha escrita).
    menciones_gaceta = len(RE_GACETA_NUM.findall(sin_parentesis))
    if menciones_gaceta != len(fechas):
        revisar = True
        razones.append(
            str(menciones_gaceta) + " mención(es) de Gaceta vs " + str(len(fechas)) + " fecha(s)"
        )

    return publicaciones, revisar, ("; ".join(razones) if razones else None)


def main():
    datos = json.loads(ENTRADA.read_text(encoding="utf-8"))
    salida = {
        "_nota": (
            "Cronología de publicaciones en La Gaceta por cantón, parseada del campo de texto "
            "libre 'pub' del listado del INVU (data/planes_reguladores.geojson). 'revisar: true' "
            "significa que el parseo automático no quedó seguro de haber separado bien las "
            "menciones de ese cantón: el texto original siempre va en 'original', sin tocar, "
            "para que la interfaz nunca pierda el dato fuente. Generado por "
            "scripts/parsear_gacetas_ordena.py — no editar a mano, corregir el script o el dato "
            "de origen."
        ),
        "generado": MESES_HOY,
        "cantones": {}
    }

    total = 0
    con_revisar = 0
    for feat in datos["features"]:
        p = feat.get("properties", {})
        if not p.get("si") or not p.get("pub"):
            continue
        total += 1
        pub_original = p["pub"]
        publicaciones, revisar, razon = parsear_pub(pub_original)
        if revisar:
            con_revisar += 1
        salida["cantones"][p["canton"]] = {
            "original": pub_original,
            "publicaciones": publicaciones,
            "revisar": revisar,
            "razon": razon
        }

    SALIDA.write_text(json.dumps(salida, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{total} cantones con plan y Gaceta; {con_revisar} marcados para revisar a mano.")
    print(f"Escrito: {SALIDA}")


if __name__ == "__main__":
    main()
