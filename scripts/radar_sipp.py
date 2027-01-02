#!/usr/bin/env python3
"""RADAR — baja del SIPP de la Contraloría los momentos 0 ("lo que pidió vs lo que
le aprobaron"), 1 ("se presupuestó") y 3 ("se gastó") de la cadena.

De dónde sale: la consulta pública del SIPP (Sistema de Información sobre Planes y
Presupuestos), una aplicación Oracle APEX de la Contraloría, sin usuario:

  https://cgrweb.cgr.go.cr/apex/f?p=150210:<página>

Páginas que se bajan:

  11  Documentos y aprobaciones   — tipo de documento, estado, ingreso/egreso
                                     propuesto vs aprobado (momento 0)
  20  Histórico planificación     — programa/producto/objetivo/meta, previsto,
                                     resultado, presupuesto y gastado, hasta 2023
                                     (estructura "objetivo + meta")
  32  Producto por unidad         — programa/producto/unidad, cantidad y monto
                                     previsto, monto ejecutado, 2024 en adelante
                                     (estructura "producto + unidad de medida" —
                                     NO es la misma tabla que la 20, no se mezclan)
  28  Superávit / Déficit         — la liquidación: tipo de superávit, monto,
                                     estado, fecha de envío a la CGR (momento 3)

A diferencia de SICOP, el SIPP es una aplicación Oracle APEX (Interactive Grid): el
botón Acciones → Descargar → CSV no es un enlace fijo, arma el archivo del lado del
navegador dentro de la sesión. Por eso este bajador maneja un navegador de verdad
(Playwright + el Chrome que ya trae la máquina) en vez de pedir las páginas a mano
como hace radar_adquisiciones.py — no hay otra forma de conseguir el mismo dato sin
reconstruirlo a mano desde el HTML.

El SIPP devuelve cuando mucho 10.000 filas por consulta ("filtre los datos para
asegurar resultados completos"). Para quedar siempre debajo de eso, antes de bajar
se filtra:

  - SubTipo Institución = GOBIERNOS LOCALES (donde ese filtro existe: páginas 20,
    32 y 28) — dentro de esa clasificación caen las 84 municipalidades, los
    concejos municipales de distrito y las federaciones/ligas.
  - Año = <uno a la vez> (vía el selector de Año cuando lo hay, o si no, con el
    diálogo Acciones → Filtro, Columna = Año).
  - Página 11, que no tiene SubTipo Institución, se filtra por Institución
    "contiene MUNICIP" con el mismo diálogo de Filtro.

Qué guarda:

  radar/datos/sipp/bajadas/<fecha>/<página>_<año>.csv   el CSV tal cual vino,
                                                          que NUNCA se sobrescribe.
  radar/datos/sipp/sipp.json                             manifiesto: metadatos,
                                                          cantones y el índice de
                                                          dónde está cada archivo.
  radar/datos/sipp/planificacion/<año>.json              un archivo por año (el
                                                          texto libre de objetivo/
                                                          meta pesa demasiado para
                                                          ir junto — GitHub rechaza
                                                          cualquier archivo de más
                                                          de 100 MB).
  radar/datos/sipp/liquidacion.json                      momento 3, todo junto.
  radar/datos/sipp/aprobaciones.json                     momento 0, todo junto.

Uso:
  python3 scripts/radar_sipp.py                      # últimos 5 años
  python3 scripts/radar_sipp.py --desde-anio 2006 --hasta-anio 2026   # todo
  python3 scripts/radar_sipp.py --paginas 20,28 --desde-anio 2024
  python3 scripts/radar_sipp.py --solo-consolidar    # rearma sipp.json sin bajar
"""
from __future__ import annotations

import argparse
import csv as csvmod
import datetime as dt
import io
import json
import os
import pathlib
import re
import shutil
import sys
import time
import unicodedata

RAIZ = pathlib.Path(__file__).resolve().parent.parent
DATOS = RAIZ / "radar" / "datos" / "sipp"
BAJADAS = DATOS / "bajadas"

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from radar_adquisiciones import a_numero, cargar_cantones, clasificar_institucion, sin_tildes  # noqa: E402

GOBIERNOS_LOCALES = "1.1.1.3"

# Qué página es cada cosa, y qué filtro de institución le corresponde.
PAGINAS = {
    11: {"slug": "documentos_aprobaciones", "momento": 0, "institucion": "contiene", "menu": "Documentos"},
    20: {"slug": "historico_planificacion", "momento": 1, "institucion": "subtipo", "menu": "Planificación"},
    # La página 32 no tiene columna "Año" en su diálogo de Filtro — la suya se llama
    # "Año base" (el año de la partida original, no el de esta bajada). Si se filtra
    # por "Año" a secas, select_option no encuentra esa opción exacta, falla en
    # silencio, y la bajada sale sin filtrar (se repite igual para cualquier año).
    32: {"slug": "producto_por_unidad", "momento": 1, "institucion": "subtipo", "menu": "Reporte Producto por unidad de medida", "columna_anio": "Año base"},
    28: {"slug": "superavit_deficit", "momento": 3, "institucion": "subtipo", "menu": "Superávit / Déficit"},
    # En qué se va la plata, por cuenta presupuestaria: remuneraciones, servicios,
    # materiales, bienes duraderos, transferencias. El programa dice QUÉ servicio paga
    # la municipalidad; la cuenta dice EN QUÉ se va ese dinero. Trae presupuestado y
    # ejecutado, así que también sirve de contraste contra lo que reporta en el plan.
    # PENDIENTE: una bajada por año no alcanza. Esta página devuelve el cruce de
    # programa × cuenta × documento de las 84 municipalidades, y con 10.000 filas de
    # tope solo entran 3 cantones. Hay que trocear más fino —por provincia serían 7
    # bajadas por año, unas 2.400 filas cada una— antes de consolidarla.
    18: {"slug": "egresos_por_cuenta", "momento": 3, "institucion": "subtipo", "menu": "Egresos"},
    # De dónde sale la plata, por cuenta del clasificador de ingresos. Acá está la
    # transferencia de la Ley 8114 y 9329 —el 22,25% del impuesto a los combustibles
    # para la red vial cantonal—, que llega clasificada como ingreso de capital (2.4)
    # y que en los cantones chicos es la mitad de todo lo que entra.
    17: {"slug": "ingresos_por_cuenta", "momento": 0, "institucion": "subtipo", "menu": "Ingresos"},
}
# El SIPP es Oracle APEX: la página no se puede abrir con una URL directa sin
# una sesión viva (f?p=150210:20 a secas rebota siempre a la página 11). Hay
# que entrar por la página de inicio y hacer clic en el ítem del menú lateral
# — exactamente como lo haría una persona — para que arme la sesión correcta.
URL_INICIO = "https://cgrweb.cgr.go.cr/apex/f?p=150210"

ESPERA_MS = 700
TIEMPO_LIMITE_MS = 90_000


# --------------------------------------------------------------- el navegador

def _chrome_del_sistema() -> str | None:
    for nombre in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser"):
        ruta = shutil.which(nombre)
        if ruta:
            return ruta
    return None


def abrir_navegador():
    """Un Chromium headless. Usa el Chrome ya instalado si existe — así no hace
    falta bajar otro navegador aparte solo para esto."""
    from playwright.sync_api import sync_playwright

    pw = sync_playwright().start()
    ejecutable = _chrome_del_sistema()
    kwargs = {
        "headless": True,
        "args": [
            "--no-sandbox",
            "--disable-gpu",
            "--disable-software-rasterizer",
            "--disable-dev-shm-usage",
            "--single-process",
            "--no-zygote",
        ],
    }
    if ejecutable:
        kwargs["executable_path"] = ejecutable
    proxy = _proxy_del_entorno()
    if proxy:
        kwargs["proxy"] = proxy
    navegador = pw.chromium.launch(**kwargs)
    return pw, navegador


def _proxy_del_entorno():
    """Si el entorno trae un proxy HTTP(S) (variables *_proxy, típico en este
    tipo de máquinas), lo arma para que Playwright lo use al lanzar Chrome —
    Chrome, a diferencia de curl, no lee esas variables solo."""
    import urllib.parse

    cruda = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    if not cruda:
        return None
    partes = urllib.parse.urlsplit(cruda)
    if not partes.hostname:
        return None
    servidor = f"{partes.scheme}://{partes.hostname}:{partes.port}"
    proxy = {"server": servidor}
    if partes.username:
        proxy["username"] = urllib.parse.unquote(partes.username)
    if partes.password:
        proxy["password"] = urllib.parse.unquote(partes.password)
    return proxy


# ------------------------------------------------------- manejar la página APEX

def _seleccionar_por_etiqueta(pagina, etiqueta: str, valor: str | None = None, texto: str | None = None) -> bool:
    # get_by_label puede devolver, además del <select>, algún <input> oculto
    # con una etiqueta parecida (p. ej. un radio "Columna vs Expresión") — hay
    # que quedarse con el que de verdad es un <select>.
    candidatos = pagina.get_by_label(etiqueta, exact=False)
    n = candidatos.count()
    combo = None
    combo_oculto = None
    for i in range(n):
        el = candidatos.nth(i)
        try:
            if el.evaluate("e => e.tagName") != "SELECT":
                continue
            if el.is_visible():
                combo = el
                break
            if combo_oculto is None:
                combo_oculto = el
        except Exception:
            continue
    combo = combo or combo_oculto
    if combo is None:
        return False
    try:
        if valor is not None:
            combo.select_option(value=valor, timeout=5000)
        else:
            combo.select_option(label=texto, timeout=5000)
        # Elegir aquí dispara un refresco del grid completo (AJAX); hay que
        # darle tiempo antes de tocar cualquier otra cosa en la página. Ojo:
        # "pagina" puede ser en realidad un diálogo (un Locator), que no
        # tiene wait_for_timeout — por eso se usa combo.page, que sí lo tiene.
        combo.page.wait_for_timeout(max(ESPERA_MS, 3000))
        return True
    except Exception:
        return False


def _abrir_acciones(pagina, item: str):
    for intento in range(2):
        try:
            pagina.get_by_role("button", name="Acciones", exact=True).first.click(timeout=15_000)
            pagina.get_by_role("menuitem", name=item, exact=True).click(timeout=15_000)
            pagina.wait_for_timeout(300)
            return
        except Exception:
            if intento == 1:
                raise
            pagina.wait_for_timeout(2500)


def _filtrar_por_dialogo(pagina, columna: str, operador: str, expresion: str) -> bool:
    """Acciones → Filtro → Columna/Operador/Expresión → Aplicar."""
    try:
        _abrir_acciones(pagina, "Filtro")
        # Este diálogo no trae aria-label (a diferencia del de Descargar), por
        # eso se toma el último diálogo abierto en vez de buscarlo por nombre.
        dialogo = pagina.get_by_role("dialog").last
        if not _seleccionar_por_etiqueta(dialogo, "Columna", texto=columna):
            dialogo.get_by_role("button", name="Cancelar").click()
            return False
        if operador:
            _seleccionar_por_etiqueta(dialogo, "Operador", texto=operador)
        campo = dialogo.get_by_label("Expresión", exact=False).first
        campo.click()
        campo.fill("")
        pagina.keyboard.type(expresion)
        dialogo.get_by_role("button", name="Aplicar", exact=True).click()
        pagina.wait_for_timeout(ESPERA_MS)
        return True
    except Exception as e:
        print(f"    (no se pudo aplicar el filtro {columna}={expresion}: {e})", file=sys.stderr)
        return False


def _preparar_filtros(pagina, anio: int, modo_institucion: str, columna_anio: str = "Año") -> None:
    # Institución: o bien SubTipo = Gobiernos Locales, o bien "contiene MUNICIP".
    if modo_institucion == "subtipo":
        if not _seleccionar_por_etiqueta(pagina, "SubTipo Institución", valor=GOBIERNOS_LOCALES):
            _filtrar_por_dialogo(pagina, "Institución", "contiene", "MUNICIP")
    else:
        _filtrar_por_dialogo(pagina, "Institución", "contiene", "MUNICIP")

    # Año: selector nativo si existe (página 11); si no, el diálogo de Filtro, con
    # el nombre de columna que corresponda a esta página (no siempre es "Año").
    if not _seleccionar_por_etiqueta(pagina, "Año", texto=str(anio)):
        _filtrar_por_dialogo(pagina, columna_anio, "=", str(anio))


def _descargar_csv(pagina, destino: pathlib.Path) -> bool:
    try:
        _abrir_acciones(pagina, "Descargar")
        dialogo = pagina.get_by_role("dialog", name="Descargar")
        with pagina.expect_download(timeout=TIEMPO_LIMITE_MS) as info:
            dialogo.get_by_role("button", name="Descargar", exact=True).click()
        descarga = info.value
        destino.parent.mkdir(parents=True, exist_ok=True)
        descarga.save_as(destino)
        return True
    except Exception as e:
        print(f"    FALLÓ la descarga: {e}", file=sys.stderr)
        return False


def _ir_a_pagina(pagina, pagina_id: int) -> None:
    """Entra por la página de inicio del SIPP y hace clic en el ítem del menú
    lateral que corresponde — igual que una persona —, porque la página no
    se puede abrir con una URL directa sin sesión (rebota siempre a la 11)."""
    info = PAGINAS[pagina_id]
    pagina.goto(URL_INICIO, timeout=TIEMPO_LIMITE_MS, wait_until="domcontentloaded")
    pagina.get_by_role("treeitem", name="Planificación", exact=True).first.wait_for(
        state="visible", timeout=TIEMPO_LIMITE_MS
    )
    if pagina_id == 32:
        # está anidado bajo "Planificación": primero hay que abrir ese ítem
        pagina.get_by_role("treeitem", name="Planificación", exact=True).first.click()
        pagina.wait_for_timeout(500)
    pagina.get_by_role("treeitem", name=info["menu"], exact=True).first.click()
    pagina.get_by_role("button", name="Acciones").first.wait_for(
        state="visible", timeout=TIEMPO_LIMITE_MS
    )


# Páginas donde una bajada por año no cabe en el tope de 10.000 filas del SIPP: traen
# el cruce de cuenta × programa × documento de las 84 municipalidades. Se bajan una
# municipalidad a la vez, filtrando por su nombre.
TROCEAR_POR_MUNICIPALIDAD = {17, 18}


def bajar_troceado(navegador, pagina_id: int, anio: int, carpeta: pathlib.Path,
                   cantones: list[dict]) -> list[pathlib.Path]:
    """Una bajada por municipalidad, para las páginas que no caben enteras.

    Es lento —84 archivos por año— pero es la única forma de no perder filas: con una
    sola bajada por año, el tope de 10.000 cortaba en la tercera municipalidad.

    Se puede cortar y retomar: un archivo que ya está no se vuelve a pedir. Importa
    porque la corrida completa son horas y el SIPP cierra la conexión cada tanto.
    """
    info = PAGINAS[pagina_id]
    hechos: list[pathlib.Path] = []
    for i, c in enumerate(cantones, 1):
        destino = carpeta / f"{info['slug']}_{anio}_{c['cod']}.csv"
        if destino.exists() and destino.stat().st_size > 0:
            hechos.append(destino)
            continue
        print(f"  [{i}/{len(cantones)}] {c['nombre']}…", flush=True)
        contexto = navegador.new_context(accept_downloads=True)
        pagina = contexto.new_page()
        try:
            _ir_a_pagina(pagina, pagina_id)
            pagina.wait_for_timeout(ESPERA_MS)
            # El nombre del cantón, no "MUNICIPALIDAD DE X": el SIPP escribe variantes
            # ("CARRILLO GUANACASTE", "SAN RAFAEL DE HEREDIA") que no calzarían.
            _filtrar_por_dialogo(pagina, "Institución", "contiene", sin_tildes(c["nombre"]))
            pagina.wait_for_timeout(ESPERA_MS)
            if not _seleccionar_por_etiqueta(pagina, "Año", texto=str(anio)):
                _filtrar_por_dialogo(pagina, info.get("columna_anio", "Año"), "=", str(anio))
            if _descargar_csv(pagina, destino):
                hechos.append(destino)
        except Exception as e:
            print(f"      falló ({str(e)[:70]}) — se reintenta en la próxima corrida", file=sys.stderr)
        finally:
            contexto.close()
    return hechos


def bajar_pagina_anio(navegador, pagina_id: int, anio: int, carpeta: pathlib.Path) -> pathlib.Path | None:
    info = PAGINAS[pagina_id]
    contexto = navegador.new_context(accept_downloads=True)
    pagina = contexto.new_page()
    try:
        # El SIPP corta conexiones a ratos (ERR_CONNECTION_RESET) y vuelve a responder
        # al minuto siguiente: no es un bloqueo, es inestabilidad. Con tres intentos
        # seguidos una bajada se daba por perdida aunque el sitio estuviera por
        # recuperarse, así que se espera más y se insiste más veces.
        ultimo_error = None
        for intento in range(1, 6 + 1):
            try:
                _ir_a_pagina(pagina, pagina_id)
                ultimo_error = None
                break
            except Exception as e:
                ultimo_error = e
                espera = min(5 * intento, 20)
                print(f"    reintento {intento}/6 en {espera}s ({str(e)[:70]})", file=sys.stderr)
                pagina.wait_for_timeout(espera * 1000)
        if ultimo_error:
            raise ultimo_error
        pagina.wait_for_timeout(ESPERA_MS)
        _preparar_filtros(pagina, anio, info["institucion"], info.get("columna_anio", "Año"))
        destino = carpeta / f"{info['slug']}_{anio}.csv"
        ok = _descargar_csv(pagina, destino)
        return destino if ok else None
    finally:
        contexto.close()


# -------------------------------------------------------------- leer el CSV

def _normalizar_encabezado(s: str) -> str:
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]", "", s.lower())


def leer_csv(ruta: pathlib.Path) -> list[dict]:
    """Lee un CSV del SIPP sin asumir separador ni juego de caracteres exactos."""
    crudo = ruta.read_bytes()
    for juego in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            texto = crudo.decode(juego)
            break
        except UnicodeDecodeError:
            continue
    else:
        texto = crudo.decode("utf-8", "replace")

    primera_linea = texto.splitlines()[0] if texto else ""
    separador = ";" if primera_linea.count(";") > primera_linea.count(",") else ","
    lector = csvmod.DictReader(io.StringIO(texto), delimiter=separador)
    filas = []
    for fila in lector:
        filas.append({_normalizar_encabezado(k): (v or "").strip() for k, v in fila.items() if k})
    return filas


def _col(fila: dict, *alias: str) -> str:
    for a in alias:
        v = fila.get(_normalizar_encabezado(a))
        if v:
            return v
    return ""


# -------------------------------------------------------------- consolidar

_CACHE_INSTITUCION: dict[str, dict] = {}


def _fila_institucion_canton(fila: dict, cantones: list[dict]) -> dict | None:
    inst = _col(fila, "Institución", "Institucion")
    if not inst:
        return None
    # clasificar_institucion recorre los 84 cantones (con sin_tildes incluido) por
    # cada llamada — bien para SICOP (unos cientos de filas), carísimo acá: solo
    # ~260 instituciones distintas se repiten en cientos de miles de filas de
    # planificación. Se cachea por nombre crudo de institución (estable dentro de
    # una misma corrida de consolidar(), que carga los cantones una sola vez).
    if inst not in _CACHE_INSTITUCION:
        _CACHE_INSTITUCION[inst] = clasificar_institucion(inst, cantones) or {
            "tipo": "otro", "canton": None, "sin_pareo": True,
        }
    return _CACHE_INSTITUCION[inst]


def _consolidar_planificacion(filas_por_pagina: dict[int, list[dict]], cantones: list[dict]) -> list[dict]:
    salida = []
    for pagina_id in (20, 32):
        for fila in filas_por_pagina.get(pagina_id, []):
            clase = _fila_institucion_canton(fila, cantones)
            if not clase or clase["tipo"] not in ("municipalidad", "concejo_distrito", "federacion", "liga"):
                continue
            salida.append({
                "fuente_pagina": pagina_id,
                "anio": fila["_anio_bajada"],  # ver nota en consolidar(): el año que puso el CSV no siempre es confiable
                "institucion": _col(fila, "Institución", "Institucion"),
                "clase": clase["tipo"],
                "canton": clase["canton"],
                "programa": _col(fila, "Programa"),
                "producto": _col(fila, "Producto"),
                "objetivo": _col(fila, "Objetivo"),
                "meta": _col(fila, "Meta"),
                "unidad_medida": _col(fila, "Unidad Medida", "Unidad medida", "Unidad"),
                "periodo": _col(fila, "Periodo"),
                # La página 32 la llama "Cantidad de unidades previstas". El alias que
                # había ("Cantidad Prevista") no calzaba —la normalización quita tildes,
                # no palabras— y la columna se perdía entera: de 2024 en adelante no
                # había con qué medir si la municipalidad cumplió lo que prometió.
                "previsto": a_numero(_col(fila, "Previsto", "Cantidad de unidades previstas")),
                "resultado": a_numero(_col(fila, "Resultado", "Avance total")),
                "presupuesto": a_numero(_col(fila, "Presupuesto", "* Presupuesto", "Monto Previsto")),
                "gastado": a_numero(_col(fila, "Gastado", "* Gastado", "Monto Ejecutado Total")),
            })
    return salida


def _consolidar_liquidacion(filas_por_pagina: dict[int, list[dict]], cantones: list[dict]) -> list[dict]:
    salida = []
    for fila in filas_por_pagina.get(28, []):
        clase = _fila_institucion_canton(fila, cantones)
        if not clase or clase["tipo"] not in ("municipalidad", "concejo_distrito", "federacion", "liga"):
            continue
        salida.append({
            "anio": fila["_anio_bajada"],  # ver nota en consolidar(): el año que puso el CSV no siempre es confiable
            "institucion": _col(fila, "Institución", "Institucion"),
            "clase": clase["tipo"],
            "canton": clase["canton"],
            # Los nombres reales de la página 28. Los alias anteriores no calzaban con
            # ninguno, así que de las 29.827 filas solo sobrevivía el monto: sin el tipo
            # no se puede distinguir el superávit libre —la plata que la municipalidad
            # puede gastar en lo que quiera— del específico, que es la distinción que
            # dice quién tiene con qué pagar algo y no lo hace.
            "documento": _col(fila, "Tipo de documento"),
            "estado": _col(fila, "Estado del documento", "Estado"),
            "fecha_envio_cgr": _col(fila, "Fecha envió CGR", "Fecha de envío"),
            "detalle": _col(fila, "Detalle superávit"),
            "tipo_superavit": _col(fila, "Tipo de superávit", "Tipo Superávit"),
            "signo": _col(fila, "Superávit / Déficit"),
            "monto": a_numero(_col(fila, "Monto")),
        })
    return salida


def _consolidar_aprobaciones(filas_por_pagina: dict[int, list[dict]], cantones: list[dict]) -> list[dict]:
    salida = []
    for fila in filas_por_pagina.get(11, []):
        clase = _fila_institucion_canton(fila, cantones)
        if not clase or clase["tipo"] not in ("municipalidad", "concejo_distrito", "federacion", "liga"):
            continue
        salida.append({
            "anio": fila["_anio_bajada"],  # ver nota en consolidar(): el año que puso el CSV no siempre es confiable
            "institucion": _col(fila, "Institución", "Institucion"),
            "clase": clase["tipo"],
            "canton": clase["canton"],
            "documento": _col(fila, "Documento"),
            "estado": _col(fila, "Estado"),
            "consecutivo": _col(fila, "Consecutivo"),
            "ingreso_propuesto": a_numero(_col(fila, "Ingreso Prop")),
            "ingreso_aprobado": a_numero(_col(fila, "Ingreso Apb")),
            "egreso_propuesto": a_numero(_col(fila, "Egreso Prop")),
            "egreso_aprobado": a_numero(_col(fila, "Egreso Apb")),
        })
    return salida


def consolidar() -> None:
    cantones_crudos = cargar_cantones()
    filas_por_pagina: dict[int, list[dict]] = {p: [] for p in PAGINAS}
    bajadas_vistas = []
    for carpeta in sorted(BAJADAS.glob("*")):
        if not carpeta.is_dir():
            continue
        for csv_path in sorted(carpeta.glob("*.csv")):
            # Dos formas de nombre: "<slug>_<año>.csv" las páginas que caben enteras,
            # y "<slug>_<año>_<cod>.csv" las que se bajan municipalidad por municipalidad.
            m = re.match(r"(.+?)_(\d{4})(?:_(\d+))?\.csv$", csv_path.name)
            if not m:
                continue
            slug = m.group(1)
            pagina_id = next((p for p, info in PAGINAS.items() if info["slug"] == slug), None)
            if pagina_id is None:
                continue
            anio_bajada = m.group(2)
            try:
                filas = leer_csv(csv_path)
                # El año con que de verdad se filtró la descarga (va en el nombre del
                # archivo) es la única fuente confiable: la página 32 trae "Año base"
                # (el año original de la partida, no el de esta bajada) y la página 28
                # no tiene ninguna columna de año en el CSV exportado.
                for fila in filas:
                    fila["_anio_bajada"] = anio_bajada
                filas_por_pagina[pagina_id].extend(filas)
            except Exception as e:
                print(f"  no se pudo leer {csv_path}: {e}", file=sys.stderr)
        bajadas_vistas.append(carpeta.name)

    # Las bajadas troceadas filtran por nombre de cantón, y "Mora" también trae
    # "Moravia": una misma fila puede venir en dos archivos. Se deduplica por lo que
    # identifica la fila, no por el archivo del que salió.
    for pid in TROCEAR_POR_MUNICIPALIDAD:
        filas = filas_por_pagina.get(pid) or []
        if not filas:
            continue
        # La fila entera como clave: en estas páginas el consecutivo viene vacío y
        # varias filas legítimas comparten institución, documento, programa y cuenta
        # (son partidas distintas del mismo documento). Solo es repetida la que calza
        # en todo, incluidos los montos.
        vistas, unicas = set(), []
        for f in filas:
            clave = tuple(sorted((k, v) for k, v in f.items()))
            if clave in vistas:
                continue
            vistas.add(clave)
            unicas.append(f)
        if len(unicas) != len(filas):
            print(f"  {PAGINAS[pid]['slug']}: {len(filas) - len(unicas)} filas repetidas "
                  f"entre bajadas, descartadas.", flush=True)
        filas_por_pagina[pid] = unicas

    cantones = [{"cod": c["cod"], "nombre": c["nombre"], "prov": c["prov"]} for c in cantones_crudos]

    planificacion = _consolidar_planificacion(filas_por_pagina, cantones_crudos)
    liquidacion = _consolidar_liquidacion(filas_por_pagina, cantones_crudos)
    aprobaciones = _consolidar_aprobaciones(filas_por_pagina, cantones_crudos)

    DATOS.mkdir(parents=True, exist_ok=True)

    # La planificación (17 años de objetivo+meta/producto en texto libre) pasa
    # los 100 MB que GitHub rechaza de plano en un solo archivo. Se parte por
    # año: calza con cómo ya se baja (un año a la vez) y deja que la app pida
    # solo el año que necesita en vez de todo el histórico de una vez.
    carpeta_plan = DATOS / "planificacion"
    carpeta_plan.mkdir(parents=True, exist_ok=True)
    for viejo in carpeta_plan.glob("*.json"):
        viejo.unlink()
    por_anio: dict[str, list[dict]] = {}
    for fila in planificacion:
        por_anio.setdefault(str(fila.get("anio") or "sin_anio"), []).append(fila)
    indice_planificacion = []
    for anio in sorted(por_anio):
        filas = por_anio[anio]
        (carpeta_plan / f"{anio}.json").write_text(
            json.dumps(filas, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
        )
        indice_planificacion.append({"anio": anio, "archivo": f"planificacion/{anio}.json", "filas": len(filas)})

    (DATOS / "liquidacion.json").write_text(
        json.dumps(liquidacion, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    (DATOS / "aprobaciones.json").write_text(
        json.dumps(aprobaciones, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )

    salida = {
        "generado": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "fuente": "SIPP (Contraloría General de la República) — consulta pública",
        "base": "https://cgrweb.cgr.go.cr/apex/f?p=150210",
        "aviso": (
            "El SIPP separa dos estructuras que no son comparables: hasta 2023 la "
            "planificación se reporta como objetivo + meta (página 20); desde 2024, "
            "como producto + unidad de medida (página 32). No se mezclan en una sola "
            "fila."
        ),
        "bajadas": bajadas_vistas,
        "cantones": cantones,
        "indice": {
            "planificacion": indice_planificacion,
            "liquidacion": {"archivo": "liquidacion.json", "filas": len(liquidacion)},
            "aprobaciones": {"archivo": "aprobaciones.json", "filas": len(aprobaciones)},
        },
    }
    (DATOS / "sipp.json").write_text(json.dumps(salida, ensure_ascii=False, indent=1), encoding="utf-8")
    print(
        f"Consolidado: {len(planificacion)} filas de planificación, "
        f"{len(liquidacion)} de liquidación, {len(aprobaciones)} de aprobaciones.",
        flush=True,
    )


# ------------------------------------------------------------------- main

def main() -> int:
    hoy = dt.date.today()
    p = argparse.ArgumentParser(description="Baja del SIPP de la Contraloría (momentos 0, 1 y 3).")
    p.add_argument("--desde-anio", type=int, default=hoy.year - 4)
    p.add_argument("--hasta-anio", type=int, default=hoy.year)
    p.add_argument("--paginas", default="11,20,28,32", help="Lista separada por comas. 11,20,28,32 están listas; 18 (egresos por cuenta) baja pero todavía choca con el tope de 10.000 filas.")
    p.add_argument("--solo-consolidar", action="store_true", help="No bajar nada; solo rearmar sipp.json.")
    p.add_argument("--carpeta", default=None,
                   help="Carpeta fija de bajadas/ en vez de la del día. Para páginas trocedas "
                        "(17, 18) que no caben en una sola corrida: el navegador headless se cae "
                        "cada pocas municipalidades en este contenedor, y sin una carpeta fija cada "
                        "reintento del día crea la suya propia y nunca ve lo que el intento anterior "
                        "ya bajó — se repite la primera municipalidad para siempre. Con --carpeta, "
                        "todos los reintentos del día escriben al mismo lugar y si lo ya bajado "
                        "sigue ahí.")
    args = p.parse_args()

    if args.solo_consolidar:
        consolidar()
        return 0

    paginas = [int(x) for x in args.paginas.split(",") if x.strip()]
    for pid in paginas:
        if pid not in PAGINAS:
            print(f"Página desconocida: {pid} (válidas: {sorted(PAGINAS)})", file=sys.stderr)
            return 1

    if args.carpeta:
        carpeta = BAJADAS / args.carpeta
    else:
        carpeta = BAJADAS / hoy.isoformat()
        if carpeta.exists():
            carpeta = BAJADAS / f"{hoy.isoformat()}T{dt.datetime.now():%H%M%S}"
    carpeta.mkdir(parents=True, exist_ok=True)

    pw, navegador = abrir_navegador()
    fallos = []
    ok_total = 0
    try:
        for pid in paginas:
            for anio in range(args.desde_anio, args.hasta_anio + 1):
                print(f"[{PAGINAS[pid]['slug']}] año {anio}…", flush=True)
                if pid in TROCEAR_POR_MUNICIPALIDAD:
                    # Una bajada por municipalidad: no cabe entera en el tope de filas.
                    hechos = bajar_troceado(navegador, pid, anio, carpeta, cargar_cantones())
                    ok_total += len(hechos)
                    print(f"  {len(hechos)} de 84 municipalidades listas", flush=True)
                    if len(hechos) < 84:
                        fallos.append((pid, anio))
                    continue
                try:
                    destino = bajar_pagina_anio(navegador, pid, anio, carpeta)
                except Exception as e:
                    destino = None
                    print(f"  ERROR: {e}", file=sys.stderr)
                if destino:
                    ok_total += 1
                    print(f"  guardado en {destino.relative_to(RAIZ)}", flush=True)
                else:
                    fallos.append((pid, anio))
                time.sleep(0.3)
    finally:
        navegador.close()
        pw.stop()

    print(f"{ok_total} descargas listas; {len(fallos)} fallaron.", flush=True)
    if fallos:
        print(f"Fallaron: {fallos}", file=sys.stderr)

    consolidar()
    return 1 if (fallos and ok_total == 0) else 0


if __name__ == "__main__":
    sys.exit(main())
