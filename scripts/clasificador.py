"""De qué cuenta del SIPP sale cada colón, y a qué rubro pertenece.

El SIPP devuelve los ingresos y los egresos por cuenta del clasificador oficial, que
es un árbol de códigos: 1.1.2.1, 1.3.1.2.05.04, 5.02.02. Leídos así no dicen nada. Lo
que sigue los agrupa en los rubros con que de verdad se habla del presupuesto
municipal: el impuesto de bienes inmuebles, las patentes, la tasa de residuos, la
transferencia de la Ley 8114.

La correspondencia entre código y rubro sale del clasificador de ingresos y del
clasificador por objeto del gasto que usa la Contraloría.

Dos reglas de lectura:

  · Los códigos son jerárquicos y se comparan por prefijo: 1.3.1.2.05.04 cae dentro de
    1.3.1.2.05, que cae dentro de 1.3. Gana el prefijo más largo que calce, porque es
    el más específico — si no, la tasa de residuos terminaría contada como "otros
    ingresos no tributarios".
  · Un rubro se define por lo que incluye y, cuando hace falta, por lo que excluye:
    "otros impuestos" es todo 1.1 menos lo que ya tiene rubro propio.
"""

from __future__ import annotations

# ------------------------------------------------------------------ ingresos

# (código, rubro). El orden no importa: se resuelve por prefijo más largo.
INGRESOS = [
    ("1.1.2.1", "Impuesto de bienes inmuebles"),
    ("1.1.3.3.01", "Patentes y licencias"),
    ("1.1.3.2.01.05", "Impuesto de construcción"),
    ("1.1", "Otros impuestos"),
    ("1.3.1.2.05", "Tasas por servicios comunitarios"),
    ("1.3.1.1.05", "Venta de agua"),
    ("1.3", "Otros ingresos no tributarios"),
    ("1.4", "Transferencias corrientes"),
    ("2.4", "Transferencias de capital"),
    ("2.1", "Otros ingresos de capital"),
    ("2.2", "Otros ingresos de capital"),
    ("2.5", "Otros ingresos de capital"),
]

# Dentro de las tasas por servicios comunitarios, cada servicio tiene su subcuenta.
# Sirve para contrastar lo que una municipalidad cobra por un servicio contra lo que
# le cuesta prestarlo, que es la comparación que pide el artículo 74 del Código
# Municipal: la tasa se calcula al costo efectivo más un 10%.
TASAS = [
    ("1.3.1.2.05.01", "Alcantarillado sanitario y pluvial"),
    ("1.3.1.2.05.02", "Instalación y derivación de agua"),
    ("1.3.1.2.05.03", "Cementerio"),
    ("1.3.1.2.05.04", "Saneamiento ambiental (residuos y aseo de vías)"),
    ("1.3.1.2.05.05", "Alumbrado público"),
    ("1.3.1.2.05.09", "Otros servicios comunitarios"),
]

# Lo que no es recaudación del año: no entra en los ingresos efectivos, porque
# contarlo inflaría lo que la municipalidad de verdad recauda.
NO_EFECTIVOS = [
    ("3.3", "Superávit de años anteriores"),
    ("3.1", "Préstamos"),
    ("3.2", "Préstamos"),
]

# ------------------------------------------------------------------ egresos

# El clasificador por objeto del gasto agrupa por naturaleza económica: planilla,
# compras a terceros, insumos, inversión, transferencias y deuda.
PARTIDAS = {
    "0": "Remuneraciones",
    "1": "Servicios",
    "2": "Materiales y suministros",
    "5": "Bienes duraderos (inversión)",
    "6": "Transferencias",
    "7": "Transferencias",
    "3": "Intereses y amortización",
    "8": "Intereses y amortización",
    "4": "Otros",
    "9": "Otros",
}

# Cuentas de egreso que vale la pena seguir una por una, por lo que significan.
EGRESOS_FINOS = [
    # La cuenta donde entran las consultorías y los estudios: lo que una municipalidad
    # contrata afuera en vez de hacer con su propio personal.
    ("1.04", "Servicios de gestión y apoyo"),
    # La red vial cantonal, que es a donde va la plata de la Ley 8114.
    ("5.02.02", "Vías de comunicación terrestre"),
    ("5.02.01", "Edificios"),
    # Plata presupuestada que todavía no tiene destino: un monto alto acá es señal de
    # un presupuesto formulado sin proyectos definidos.
    ("9.02", "Sumas sin asignación presupuestaria"),
]


def _normalizar(codigo: str | None) -> str:
    """El SIPP escribe los códigos con ceros de más ('0.00.00', '1.03.02')."""
    if not codigo:
        return ""
    partes = [p.strip() for p in str(codigo).strip().split(".")]
    # Se quitan los segmentos que son solo ceros al final: 1.03.00.00 -> 1.03
    while len(partes) > 1 and partes[-1].strip("0") == "":
        partes.pop()
    return ".".join(p.lstrip("0") or "0" for p in partes)


def _por_prefijo(codigo: str, tabla: list[tuple[str, str]]) -> str | None:
    """El rubro del prefijo más largo que calce, que es el más específico."""
    cod = _normalizar(codigo)
    if not cod:
        return None
    mejor, largo = None, -1
    for prefijo, nombre in tabla:
        p = _normalizar(prefijo)
        if (cod == p or cod.startswith(p + ".")) and len(p) > largo:
            mejor, largo = nombre, len(p)
    return mejor


def rubro_de_ingreso(codigo: str | None) -> str | None:
    return _por_prefijo(codigo or "", INGRESOS)


def tasa_de(codigo: str | None) -> str | None:
    return _por_prefijo(codigo or "", TASAS)


def es_efectivo(codigo: str | None) -> bool:
    """Si la cuenta es recaudación del año y no superávit arrastrado ni préstamo."""
    return _por_prefijo(codigo or "", NO_EFECTIVOS) is None


def partida_de_egreso(codigo: str | None) -> str | None:
    cod = _normalizar(codigo)
    if not cod:
        return None
    return PARTIDAS.get(cod.split(".")[0])


def cuenta_fina_de_egreso(codigo: str | None) -> str | None:
    return _por_prefijo(codigo or "", EGRESOS_FINOS)
