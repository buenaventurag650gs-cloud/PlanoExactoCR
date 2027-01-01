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
CAPAS = RAIZ / "atlas" / "capas.json"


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
    # Segundo índice, solo por nombre: si a un mapa le cambia el CÓDIGO pero sigue siendo el
    # mismo mapa (pasó el 2027-01-01, cuando los 26 de apoyo pasaron de "1.1.16" y del "00"
    # compartido a la banda A), por código no calza y perdería su estado, sus insumos y su
    # nota de seguimiento, que son trabajo de meses. El nombre es el único dato que sobrevive
    # a un renumerado, así que sirve de segundo intento.
    viejos_por_nombre = {}
    for b in vieja.get("bloques", []):
        for c in b.get("componentes", []):
            for m in c.get("mapas", []):
                mapas_viejos[(m["cod"], m["nombre"])] = m
                # Si dos mapas comparten nombre exacto, no se puede decidir cuál es cuál: se
                # marca None para no heredar de un homónimo equivocado.
                viejos_por_nombre[m["nombre"]] = None if m["nombre"] in viejos_por_nombre else m

    componentes_por_bloque = {}
    for c in estructura["componentes"]:
        componentes_por_bloque.setdefault(c["bloque"], []).append(c)

    mapas_por_componente = {}
    for m in estructura["mapas"]:
        mapas_por_componente.setdefault(m["componente"], []).append(m)

    bloques_nuevos = []
    renumerados = []   # mismo mapa, código distinto: heredó su seguimiento por el nombre
    sin_anterior = []  # no existía antes de ninguna forma: arranca con estado por defecto
    for b in estructura["bloques"]:
        componentes_nuevos = []
        for c in componentes_por_bloque.get(b["codigo"], []):
            mapas_nuevos = []
            for m in mapas_por_componente.get(c["codigo"], []):
                # Primero por (código, nombre), que es lo exacto; si no calza, por nombre,
                # para que un renumerado no borre el seguimiento (ver viejos_por_nombre).
                anterior = mapas_viejos.get((m["codigo"], m["nombre"]))
                if anterior is None:
                    anterior = viejos_por_nombre.get(m["nombre"])
                    if anterior is not None:
                        renumerados.append((anterior["cod"], m["codigo"], m["nombre"]))
                    else:
                        sin_anterior.append((m["codigo"], m["nombre"]))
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

    # Los renumerados no son altas ni bajas: el mapa es el mismo, solo cambió su código.
    nuevos = sorted(sin_anterior)
    heredados_por_nombre = {nom for _, _, nom in renumerados}
    idos = sorted((cod, nom) for (cod, nom) in mapas_viejos
                  if nom not in heredados_por_nombre
                  and (cod, nom) not in {(m["codigo"], m["nombre"]) for m in estructura["mapas"]})

    MATRIZ.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    total = sum(len(c["mapas"]) for b in bloques_nuevos for c in b["componentes"])
    print(f"Escrito {MATRIZ.relative_to(RAIZ)}")
    print(f"  {total} mapas ({len(bloques_nuevos)} bloques, heredados de la matriz vieja: {total - len(nuevos)})")
    if nuevos:
        print(f"  nuevos ({len(nuevos)}), con estado de partida por defecto — revisar a mano:")
        for cod, nombre in nuevos:
            print(f"    - {cod} {nombre}")
    if renumerados:
        print(f"  cambiaron de código y conservan su seguimiento ({len(renumerados)}):")
        for viejo, nuevo, nombre in sorted(renumerados, key=lambda r: r[1]):
            print(f"    - {viejo} -> {nuevo}  {nombre}")
    if idos:
        print(f"  salieron del índice maestro y se quitaron de la matriz ({len(idos)}):")
        for cod, nombre in idos:
            print(f"    - {cod} {nombre}")

    revisar_insumos(salida)


def revisar_insumos(matriz):
    """Avisa cuando la matriz se contradice con el catálogo real de capas del atlas.

    El problema que esto ataja: el `estado` de cada insumo se llena A MANO y no se deriva de
    nada, así que cuando alguien conecta una capa y no se acuerda de actualizar la matriz,
    la matriz sigue diciendo "no está en el sistema" durante meses. Pasó de verdad: en
    diciembre de 2026 la matriz daba por desconectados los valores de suelo del ONT y los
    registros de GBIF, que llevaban tiempo funcionando, y eso desvió la planificación.

    Cada insumo puede declarar en "capas" los nombres EXACTOS de las capas de capas.json que
    lo satisfacen. Con eso se revisan dos cosas:
      - que esas capas sigan existiendo (si alguien renombra una capa, la referencia muere);
      - que un insumo con capas disponibles no siga marcado como si no tuviera nada.
    Es un aviso, no un bloqueo: el estado lo decide una persona, porque "tener la capa" y
    "tener el insumo a la escala que pide el IFA" no son lo mismo.
    """
    if not CAPAS.exists():
        return
    catalogo = json.loads(CAPAS.read_text(encoding="utf-8"))
    estado_capa = {c["nombre"]: c.get("estado")
                   for g in catalogo.get("grupos", []) for c in g.get("capas", [])}

    rotas, contradicciones = [], []
    for ins in matriz.get("insumos", []):
        declaradas = ins.get("capas") or []
        for nombre in declaradas:
            if nombre not in estado_capa:
                rotas.append((ins["cod"], nombre))
        disponibles = [n for n in declaradas if estado_capa.get(n) == "disponible"]
        if disponibles and ins.get("estado") in ("conectar", "oficio", "campo"):
            contradicciones.append((ins["cod"], ins.get("estado"), disponibles))

    if rotas:
        print(f"  AVISO — insumos que citan capas que ya no existen en capas.json ({len(rotas)}):")
        for cod, nombre in rotas:
            print(f"    - {cod} cita «{nombre}»")
    if contradicciones:
        print(f"  AVISO — insumos marcados como no conectados pero con capas disponibles ({len(contradicciones)}):")
        for cod, estado, caps in contradicciones:
            print(f"    - {cod} está en «{estado}» y sin embargo ya tiene: {', '.join(caps)}")
    sin_declarar = [i["cod"] for i in matriz.get("insumos", []) if not i.get("capas")]
    if sin_declarar:
        print(f"  ({len(sin_declarar)} insumos todavía no declaran qué capas los satisfacen: "
              f"{', '.join(sin_declarar)})")


if __name__ == "__main__":
    sincronizar()
