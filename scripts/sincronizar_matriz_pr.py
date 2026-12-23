#!/usr/bin/env python3
"""Mantiene atlas/datos/matriz_pr.json al día con data/estructura_pr.json.

Se llama solo, al final de scripts/construir_estructura_pr.py: cada vez que el índice
maestro cambia (se agrega, quita o mueve un mapa), esta matriz se reconstruye en el mismo
momento. Ya no existe un paso manual aparte — por eso no hay que acordarse de "correr el
sincronizador" ni guardarlo fuera del repo.

Qué conserva de la matriz vieja (lo que NO está en el índice maestro, porque es información
propia de esta matriz, investigada a mano):
  - estados:  la leyenda de los 6 niveles (color, ícono, orden).
  - insumos:  los I01–I32, con fuente, vía, estado y cómo conseguirlos.
  - visores:  los geoservicios ya revisados.
  - generado, nota: se actualizan (generado a hoy; nota se deja igual).

Qué reconstruye desde cero, siempre, a partir del índice maestro (bloques/componentes/mapas):
  - La lista de bloques y componentes (nombre, ícono, etapa, descripción).
  - La lista de mapas de cada componente (código, nombre, guía INVU, nota).
  - El estado y los insumos de cada mapa SE PRESERVAN si el código ya existía en la matriz
    vieja (son datos que alguien llenó a mano y no están en el índice maestro). Si el código
    es nuevo, se le asigna un estado de partida razonable (ver DEFECTO_ESTADO) para que no
    quede en blanco, y se corrige a mano después si hace falta.
"""
import datetime as dt
import json
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ESTRUCTURA = RAIZ / "data" / "estructura_pr.json"
MATRIZ = RAIZ / "atlas" / "datos" / "matriz_pr.json"


def defecto_estado(mapa):
    """Estado de partida para un código que la matriz vieja no tenía todavía."""
    if mapa.get("atlas"):
        return "listo"  # ya tiene lámina en el atlas
    if mapa.get("resuelve") in ("equipo", "calibrador"):
        return "proyecto"  # no es un dato que se conecte, se produce aparte
    return "conectar"  # resuelve == "atlas" pero sin lámina todavía: falta conectarlo


def sincronizar():
    estructura = json.loads(ESTRUCTURA.read_text(encoding="utf-8"))
    vieja = json.loads(MATRIZ.read_text(encoding="utf-8")) if MATRIZ.exists() else {}

    # Índice de los mapas que la matriz vieja ya traía, para no perder lo que alguien llenó
    # a mano (estado, insumos, guia_invu si lo habían corregido ahí mismo).
    #
    # OJO: el código NO es único. Los mapas de "apoyo" (los que cierran cada eje del
    # diagnóstico, como "Resultados del eje social") comparten a propósito un mismo código
    # X.X.00 entre varios mapas distintos de un mismo componente — no llevan lámina citable
    # propia, así que el índice maestro no les da un correlativo individual. Por eso acá se
    # indexa por (código, nombre), no solo por código: si se indexara solo por código, los
    # 17 mapas de apoyo que comparten código con otro perderían su estado/insumos/nota,
    # porque el último con ese código pisaría a los demás.
    mapas_viejos = {}
    for b in vieja.get("bloques", []):
        for c in b.get("componentes", []):
            for m in c.get("mapas", []):
                mapas_viejos[(m["cod"], m["nombre"])] = m

    componentes_por_bloque = {}
    for c in estructura["componentes"]:
        componentes_por_bloque.setdefault(c["bloque"], []).append(c)

    mapas_por_componente = {}
    for m in estructura["mapas"]:
        mapas_por_componente.setdefault(m["componente"], []).append(m)

    bloques_nuevos = []
    for b in estructura["bloques"]:
        componentes_nuevos = []
        for c in componentes_por_bloque.get(b["codigo"], []):
            mapas_nuevos = []
            for m in mapas_por_componente.get(c["codigo"], []):
                anterior = mapas_viejos.get((m["codigo"], m["nombre"]))
                mapas_nuevos.append({
                    "cod": m["codigo"],
                    "nombre": m["nombre"],
                    "guia_invu": m.get("guia_invu", False),
                    "estado": anterior["estado"] if anterior else defecto_estado(m),
                    "insumos": anterior["insumos"] if anterior else [],
                    # "nota" es un seguimiento propio de esta matriz (qué tenemos, qué falta),
                    # independiente de la "observacion" del índice maestro (qué es el mapa) —
                    # son dos comentarios distintos, no uno espejo del otro. Por eso se conserva
                    # el de la matriz vieja si ya existía, y solo se usa observacion como arranque
                    # para un código recién llegado que todavía no tiene seguimiento propio.
                    "nota": anterior["nota"] if anterior else (m.get("observacion") or ""),
                })
            componentes_nuevos.append({"cod": c["codigo"], "nombre": c["nombre"], "mapas": mapas_nuevos})
        bloques_nuevos.append({
            "cod": b["codigo"], "nombre": b["nombre"], "icono": b["icono"],
            "etapa": f"Etapa {b['etapa']}", "desc": b["descripcion"],
            "componentes": componentes_nuevos,
        })

    salida = {
        "generado": dt.date.today().isoformat(),
        "nota": vieja.get("nota", ""),
        "estados": vieja.get("estados", {}),
        "insumos": vieja.get("insumos", []),
        "bloques": bloques_nuevos,
        "visores": vieja.get("visores", []),
    }

    claves_estructura = {(m["codigo"], m["nombre"]) for m in estructura["mapas"]}
    nuevos = sorted(claves_estructura - set(mapas_viejos))
    idos = sorted(set(mapas_viejos) - claves_estructura)

    MATRIZ.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    total = sum(len(c["mapas"]) for b in bloques_nuevos for c in b["componentes"])
    print(f"Escrito {MATRIZ.relative_to(RAIZ)}")
    print(f"  {total} mapas ({len(bloques_nuevos)} bloques, heredados de la matriz vieja: {total - len(nuevos)})")
    if nuevos:
        print(f"  nuevos ({len(nuevos)}), con estado de partida por defecto — revisar a mano:")
        for cod, nombre in nuevos:
            print(f"    - {cod} {nombre}")
    if idos:
        print(f"  salieron del índice maestro y se quitaron de la matriz ({len(idos)}):")
        for cod, nombre in idos:
            print(f"    - {cod} {nombre}")


if __name__ == "__main__":
    sincronizar()
