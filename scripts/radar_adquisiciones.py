#!/usr/bin/env python3
"""RADAR — baja el programa de adquisiciones de las municipalidades desde SICOP.

De dónde sale (consulta pública de SICOP, no hace falta usuario):

  Listado  https://www.sicop.go.cr/portal/ap/PT_ListadoProgramaAdquisicionesView.jsp
           Formulario GET. Se le pasa el rango de fechas de publicación y el tamaño
           de página; devuelve una fila por documento publicado, con el identificador
           interno del documento escondido en el enlace (fn_consultProgram(<id>)).

  Detalle  https://www.sicop.go.cr/portal/ap/PT_DetalleProgramaAdquisicionesView.jsp
           GET con program_id=<id>. Devuelve el documento completo: la cabecera
           (institución, encargado, fechas, asunto) y una fila por línea del programa,
           con los campos que pide el artículo 80 del reglamento a la Ley 9986.

Qué guarda:

  radar/datos/bajadas/<fecha>.json   la bajada tal cual, que NUNCA se sobrescribe.
                                     Es la única forma de comparar año contra año
                                     después. Si ya existe una de hoy, se guarda con
                                     la hora al final en vez de pisarla.
  radar/datos/programas.json         lo consolidado que lee la app: la última versión
                                     de cada documento, de todas las bajadas juntas.

Uso:
  python3 scripts/radar_adquisiciones.py                  # del 1 de enero a hoy
  python3 scripts/radar_adquisiciones.py --desde 01/01/2026 --hasta 31/12/2026
  python3 scripts/radar_adquisiciones.py --todas-las-instituciones
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import html
import json
import pathlib
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

RAIZ = pathlib.Path(__file__).resolve().parent.parent
DATOS = RAIZ / "radar" / "datos"
BAJADAS = DATOS / "bajadas"
CANTONES = RAIZ / "data" / "base" / "cantones.json"

BASE = "https://www.sicop.go.cr/portal/ap/"
LISTADO = BASE + "PT_ListadoProgramaAdquisicionesView.jsp"
DETALLE = BASE + "PT_DetalleProgramaAdquisicionesView.jsp"

# SICOP responde distinto si la petición no parece un navegador. Mismas cabeceras que
# usa el lector de carteles de MESOAMERICA (src/fetchers/sicop_cr.ts).
CABECERAS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "es-CR,es;q=0.9",
    "Accept-Encoding": "gzip",
    "Referer": BASE + "PT_ListadoProgramaAdquisicionesView.jsp",
}

ESPERA_S = 0.4          # entre llamadas, para no castigar el servidor
REINTENTOS = 3
TIEMPO_LIMITE_S = 40
POR_PAGINA = 100        # el máximo que ofrece el selector del formulario

# El aviso legal va dentro del archivo, para que viaje pegado al dato y la interfaz
# no pueda mostrarlo sin él.
AVISO = (
    "El programa de adquisiciones es una proyección. El artículo 31 de la Ley General "
    "de Contratación Pública (9986) dice expresamente que su publicación no implica "
    "compromiso de contratar. Léase como señal de intención, no como venta probable."
)
COBERTURA = (
    "Cobertura parcial: quedan fuera de la obligación de publicar las contrataciones "
    "directas de escasa cuantía y las de urgencia, así que lo que una municipalidad "
    "compra puede ser más de lo que aparece acá."
)


# ---------------------------------------------------------------- utilidades

def sin_tildes(s: str) -> str:
    """ALAJUELITA, Pérez Zeledón → ALAJUELITA, PEREZ ZELEDON. Para comparar nombres."""
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return " ".join(s.upper().split())


def bajar(url: str, params: dict | None = None) -> str:
    """GET con reintentos. Devuelve el HTML ya decodificado."""
    if params:
        url = url + "?" + urllib.parse.urlencode(params)
    ultimo = None
    for intento in range(1, REINTENTOS + 1):
        try:
            pedido = urllib.request.Request(url, headers=CABECERAS)
            with urllib.request.urlopen(pedido, timeout=TIEMPO_LIMITE_S) as r:
                crudo = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    crudo = gzip.decompress(crudo)
                # SICOP no siempre declara el juego de caracteres; probamos el que
                # declare la página y si no, los dos habituales.
                juego = None
                m = re.search(rb'charset=["\']?([\w-]+)', crudo[:3000], re.I)
                if m:
                    juego = m.group(1).decode("ascii", "ignore")
                for cand in (juego, "utf-8", "iso-8859-1"):
                    if not cand:
                        continue
                    try:
                        return crudo.decode(cand)
                    except (UnicodeDecodeError, LookupError):
                        continue
                return crudo.decode("utf-8", "replace")
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            ultimo = e
            if intento < REINTENTOS:
                time.sleep(2 * intento)
    raise RuntimeError(f"No se pudo bajar {url[:120]} — {ultimo}")


def campos_del_formulario(htm: str) -> dict[str, str]:
    """Saca {nombre: valor} de todos los <input> y <textarea> de la página.

    El detalle de SICOP guarda cada dato en un campo de formulario deshabilitado,
    así que leer los campos es leer el documento. Los nombres de las líneas terminan
    en un número interno (cateNmSaved9518633), que después usamos para agrupar.
    """
    campos: dict[str, str] = {}
    for tag in re.finditer(r"<input\b[^>]*>", htm, re.I):
        t = tag.group(0)
        n = re.search(r'\bname\s*=\s*["\']([^"\']+)["\']', t, re.I)
        if not n:
            continue
        v = re.search(r'\bvalue\s*=\s*["\']([^"\']*)["\']', t, re.I)
        campos[n.group(1)] = html.unescape(v.group(1)).strip() if v else ""
    for tag in re.finditer(r"<textarea\b([^>]*)>(.*?)</textarea>", htm, re.I | re.S):
        n = re.search(r'\bname\s*=\s*["\']([^"\']+)["\']', tag.group(1), re.I)
        if n:
            campos[n.group(1)] = html.unescape(tag.group(2)).strip()
    return campos


def a_numero(txt: str) -> int | None:
    """'15.200.000' → 15200000. '1.234,56' → 1234. Vacío → None."""
    if not txt:
        return None
    limpio = re.sub(r"[^\d,.]", "", txt)
    if not limpio:
        return None
    # En Costa Rica el punto separa miles y la coma los decimales.
    if "," in limpio:
        limpio = limpio.split(",")[0]
    limpio = limpio.replace(".", "")
    return int(limpio) if limpio.isdigit() else None


def a_iso(fecha_hora: str) -> str | None:
    """'09/12/2026 07:58:50' → '2026-12-09T07:58:50-06:00' (hora de Costa Rica)."""
    m = re.match(r"(\d{2})/(\d{2})/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?", (fecha_hora or "").strip())
    if not m:
        return None
    d, mes, a, h, mi, s = m.groups()
    return f"{a}-{mes}-{d}T{h or '00'}:{mi or '00'}:{s or '00'}-06:00"


# ------------------------------------------------- quién es una municipalidad

def cargar_cantones() -> list[dict]:
    with CANTONES.open(encoding="utf-8") as f:
        return json.load(f)["cantones"]


def clasificar_institucion(nombre: str, cantones: list[dict]) -> dict | None:
    """Devuelve {tipo, canton} si la institución es del sector municipal, si no None.

    Las 84 municipalidades aparecen en SICOP como 'MUNICIPALIDAD DE <cantón>'. Se
    incluyen también los concejos municipales de distrito y las federaciones, que son
    del sector pero no son ninguno de los 84 cantones: van marcados aparte para que
    la ficha por cantón no los mezcle.
    """
    n = sin_tildes(nombre)
    tipo = None
    resto = ""
    if n.startswith("CONCEJO MUNICIPAL DE DISTRITO"):
        tipo = "concejo_distrito"
        resto = n.replace("CONCEJO MUNICIPAL DE DISTRITO", "", 1).lstrip(" DE").strip()
    elif n.startswith("FEDERACION") and "MUNICIPAL" in n:
        tipo = "federacion"
    elif n.startswith("LIGA") and "MUNICIPAL" in n:          # IFAM / Liga de municipalidades
        tipo = "liga"
    elif n.startswith("MUNICIPALIDAD"):
        tipo = "municipalidad"
        # SICOP no escribe el nombre siempre igual: además de "MUNICIPALIDAD DE <cantón>"
        # aparece "MUNICIPALIDAD DEL CANTÓN DE <cantón>", que dejaba 14 documentos sin parear.
        resto = re.sub(r"^MUNICIPALIDAD(\s+DE[L]?)?(\s+CANTON(\s+DE[L]?)?)?\s*", "", n)
    if not tipo:
        return None

    canton = None
    if resto:
        canton = parear_canton(resto, cantones)
    return {"tipo": tipo, "canton": canton, "sin_pareo": tipo == "municipalidad" and canton is None}


# El SIPP escribe algunos nombres distinto a como están en la división territorial:
# unos con falta de ortografía, otros con el nombre de la cabecera pegado. Se corrigen
# a mano y no por parecido, para que el pareo sea predecible y auditable.
ERRATAS = {
    "VASQUEZ DE CORONADO": "VAZQUEZ DE CORONADO",
    "VASQUEZ CORONADO": "VAZQUEZ DE CORONADO",
}


def parear_canton(resto: str, cantones: list[dict]) -> dict | None:
    """Del nombre de una municipalidad al cantón de los 84, o None.

    Tres pasadas, de la más estricta a la más laxa, y las dos últimas solo aceptan el
    pareo si **un solo** cantón calza: así "ALAJUELITA" nunca cae en Alajuela.

    El SIPP agrega al nombre la provincia o la cabecera ("CARRILLO GUANACASTE",
    "SAN RAFAEL DE HEREDIA", "ALVARADO DE PACAYAS") y a veces lo recorta
    ("LEON CORTES" por León Cortés Castro). SICOP no lo hace, por eso el pareo exacto
    bastó mientras la única fuente fue SICOP.
    """
    resto = ERRATAS.get(resto, resto)

    def claves_de(c: dict) -> list[str]:
        return [sin_tildes(c["clave"]), sin_tildes(c["nombre"])] + [sin_tildes(a) for a in c.get("alias", [])]

    # 1) El nombre tal cual.
    for c in cantones:
        if resto in claves_de(c):
            return {"cod": c["cod"], "nombre": c["nombre"], "prov": c["prov"]}

    # 2) El nombre del cantón, y detrás algo más: "CARRILLO GUANACASTE".
    calzan = [c for c in cantones if any(resto.startswith(k + " ") for k in claves_de(c))]
    if len(calzan) == 1:
        c = calzan[0]
        return {"cod": c["cod"], "nombre": c["nombre"], "prov": c["prov"]}

    # 3) El nombre recortado: "LEON CORTES" por "LEON CORTES CASTRO".
    calzan = [c for c in cantones if any(k.startswith(resto + " ") for k in claves_de(c))]
    if len(calzan) == 1:
        c = calzan[0]
        return {"cod": c["cod"], "nombre": c["nombre"], "prov": c["prov"]}

    return None


# ------------------------------------------------------------------ listado

FILA = re.compile(r"<tr\b[^>]*>(.*?)</tr>", re.I | re.S)
CELDA = re.compile(r"<t[dh]\b[^>]*>(.*?)</t[dh]>", re.I | re.S)
ENLACE_ID = re.compile(r"fn_consultProgram\((\d+)\)")


def texto_plano(htm: str) -> str:
    htm = re.sub(r"<br\s*/?>", " ", htm, flags=re.I)
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", htm)).split())


def leer_listado(desde: str, hasta: str, pagina: int) -> list[dict]:
    """Una página del listado → [{program_id, doc, asunto, institucion, publicado, estado}]."""
    htm = bajar(LISTADO, {
        "disablePubDt": "Y",
        "publicationDt1": desde,
        "publicationDt2": hasta,
        "page_size": POR_PAGINA,
        "page_no": pagina,
    })
    filas = []
    for f in FILA.finditer(htm):
        cuerpo = f.group(1)
        ident = ENLACE_ID.search(cuerpo)
        if not ident:
            continue
        celdas = [texto_plano(c.group(1)) for c in CELDA.finditer(cuerpo)]
        if len(celdas) < 5:
            continue
        doc = celdas[0]
        serie, _, version = doc.partition("-")
        filas.append({
            "program_id": ident.group(1),
            "doc": doc,
            "serie": serie,
            "version": version,
            "asunto": celdas[1],
            "institucion_y_encargado": celdas[2],
            "publicado": a_iso(celdas[3]),
            "estado": celdas[4],
        })
    return filas


def total_paginas(desde: str, hasta: str) -> int:
    htm = bajar(LISTADO, {
        "disablePubDt": "Y", "publicationDt1": desde, "publicationDt2": hasta,
        "page_size": POR_PAGINA, "page_no": 1,
    })
    m = re.search(r"(\d+)\s*de\s*(\d+)\s*p[áa]ginas", texto_plano(htm), re.I)
    return int(m.group(2)) if m else 1


# ------------------------------------------------------------------ detalle

CABECERA = re.compile(
    r"N[úu]mero de documento.*?</td>\s*<td[^>]*>(.*?)</td>", re.I | re.S)


def leer_detalle(program_id: str) -> dict:
    """El documento completo: cabecera + una entrada por línea del programa."""
    htm = bajar(DETALLE, {"disablePubDt": "N", "program_id": program_id})
    campos = campos_del_formulario(htm)

    # Cabecera: está en celdas de tabla, no en campos de formulario.
    plano = texto_plano(htm)
    def tras(etiqueta: str, hasta_etiquetas: list[str]) -> str:
        m = re.search(re.escape(etiqueta) + r"\s*(.*)", plano)
        if not m:
            return ""
        resto = m.group(1)
        corte = len(resto)
        for e in hasta_etiquetas:
            p = resto.find(e)
            if p != -1:
                corte = min(corte, p)
        return resto[:corte].strip()

    num_doc = tras("Número de documento", ["Fecha/hora elaboración"])
    institucion = tras("Nombre institución", ["Fecha/hora publicación"])
    encargado = tras("Encargado", ["Asunto"])
    elaborado = tras("Fecha/hora elaboración", ["Nombre institución"])
    publicado = tras("Fecha/hora publicación", ["Encargado"])

    # Líneas: los campos de cada una terminan en el mismo número interno.
    sufijos = [n[len("projectSaved"):] for n in campos if n.startswith("projectSaved")]
    lineas = []
    for suf in sufijos:
        def c(prefijo: str) -> str:
            return campos.get(prefijo + suf, "")
        # La fuente de financiamiento no se llama igual en todos los documentos:
        # unas instituciones usan financial_ext, otras arg_fondoCd/financial_fondo_cd.
        fuente = c("financial_extSaved") or c("arg_fondoCdSaved") or c("financial_fondo_cdSaved")
        lineas.append({
            "n": a_numero(c("seq")),
            "programa": c("projectSaved"),
            "codigo": c("cateIdSaved"),
            "bien": c("cateNmSaved"),
            "monto": a_numero(c("estimatedAmountSaved")),
            "moneda": "CRC",
            "objeto": c("subIdSaved"),
            "fuente": fuente,
            "periodo": c("periodStartSaved"),
            "detalle": c("commentsSaved"),
        })
    lineas.sort(key=lambda l: l["n"] if l["n"] is not None else 10**9)

    return {
        "program_id": program_id,
        "doc_numero": num_doc,
        "institucion": institucion,
        "encargado": encargado,
        "asunto": campos.get("pSubject", ""),
        "elaborado": a_iso(elaborado),
        "publicado": a_iso(publicado),
        "lineas_declaradas": a_numero(campos.get("real_total_lines", "")),
        "lineas": lineas,
    }


# -------------------------------------------------------------------- correr

def main() -> int:
    hoy = dt.date.today()
    p = argparse.ArgumentParser(description="Baja el programa de adquisiciones de SICOP.")
    p.add_argument("--desde", default=f"01/01/{hoy.year}", help="DD/MM/AAAA")
    p.add_argument("--hasta", default=hoy.strftime("%d/%m/%Y"), help="DD/MM/AAAA")
    p.add_argument("--todas-las-instituciones", action="store_true",
                   help="No filtrar por sector municipal (sirve para explorar).")
    p.add_argument("--limite", type=int, default=0, help="Máximo de documentos (para probar).")
    args = p.parse_args()

    cantones = cargar_cantones()
    print(f"Listado de {args.desde} a {args.hasta}…", flush=True)

    paginas = total_paginas(args.desde, args.hasta)
    crudas: list[dict] = []
    for n in range(1, paginas + 1):
        filas = leer_listado(args.desde, args.hasta, n)
        crudas.extend(filas)
        print(f"  página {n}/{paginas}: {len(filas)} documentos", flush=True)
        time.sleep(ESPERA_S)

    # Una misma serie se publica varias veces (modificaciones). Las guardamos todas:
    # que una muni modifique su plan para meter una consultoría es justamente la señal.
    objetivo = []
    for f in crudas:
        inst = f["institucion_y_encargado"].split(" - ")[0].strip()
        clase = clasificar_institucion(inst, cantones)
        if clase or args.todas_las_instituciones:
            f["institucion_listado"] = inst
            f["clase"] = clase
            objetivo.append(f)

    if args.limite:
        objetivo = objetivo[: args.limite]

    print(f"{len(crudas)} documentos en total; {len(objetivo)} del sector municipal.", flush=True)

    documentos = []
    fallos = []
    for i, f in enumerate(objetivo, 1):
        try:
            d = leer_detalle(f["program_id"])
        except Exception as e:                       # noqa: BLE001 — queremos seguir
            fallos.append({"program_id": f["program_id"], "doc": f["doc"], "error": str(e)[:200]})
            print(f"  [{i}/{len(objetivo)}] {f['doc']}: FALLÓ — {e}", flush=True)
            time.sleep(ESPERA_S)
            continue
        d.update({
            "doc": f["doc"], "serie": f["serie"], "version": f["version"],
            "estado": f["estado"],
            "clase": f["clase"]["tipo"] if f["clase"] else None,
            "canton": f["clase"]["canton"] if f["clase"] else None,
        })
        if not d["institucion"]:
            d["institucion"] = f["institucion_listado"]
        documentos.append(d)
        print(f"  [{i}/{len(objetivo)}] {f['doc']} {d['institucion'][:40]}: {len(d['lineas'])} líneas", flush=True)
        time.sleep(ESPERA_S)

    bajada = {
        "fuente": "SICOP — Gestión del programa de adquisiciones (consulta pública)",
        "listado": LISTADO,
        "detalle": DETALLE,
        "bajado": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "rango": {"desde": args.desde, "hasta": args.hasta},
        "aviso": AVISO,
        "cobertura": COBERTURA,
        "documentos": documentos,
        "fallos": fallos,
    }

    BAJADAS.mkdir(parents=True, exist_ok=True)
    if igual_a_la_anterior(documentos):
        # Nada cambió desde la última vez. No se guarda una bajada idéntica: el archivo
        # histórico tiene que servir para ver CAMBIOS, no para acumular copias iguales.
        # (Esto no pisa nada: simplemente no se agrega un archivo nuevo.)
        print("Idéntico a la bajada anterior: no se agrega una copia.", flush=True)
    else:
        destino = BAJADAS / f"{hoy.isoformat()}.json"
        if destino.exists():
            # Nunca se pisa una bajada: si ya hubo una hoy, esta lleva la hora.
            destino = BAJADAS / f"{hoy.isoformat()}T{dt.datetime.now():%H%M%S}.json"
        destino.write_text(json.dumps(bajada, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"Guardada la bajada en {destino.relative_to(RAIZ)}", flush=True)

    consolidar()
    if fallos:
        print(f"Atención: {len(fallos)} documentos no se pudieron leer.", file=sys.stderr)
    return 0


def igual_a_la_anterior(documentos: list[dict]) -> bool:
    """¿Esta bajada trae exactamente lo mismo que la última guardada?

    Se compara solo el contenido (documentos y sus líneas), no la hora de la bajada,
    que cambia siempre. Sirve para no llenar el histórico de copias idénticas cuando
    se corre a diario y nadie publicó nada.
    """
    anteriores = sorted(BAJADAS.glob("*.json"))
    if not anteriores:
        return False
    try:
        with anteriores[-1].open(encoding="utf-8") as f:
            previo = json.load(f).get("documentos", [])
    except (OSError, json.JSONDecodeError):
        return False
    clave = lambda ds: json.dumps(                       # noqa: E731
        sorted(ds, key=lambda d: d.get("doc") or ""), ensure_ascii=False, sort_keys=True)
    return clave(previo) == clave(documentos)


def consolidar() -> None:
    """Junta todas las bajadas en radar/datos/programas.json (lo que lee la app).

    De cada serie de documento se queda con la versión más alta vista, pero conserva
    la lista de versiones anteriores con su fecha, para poder mirar qué cambió.
    """
    por_serie: dict[str, dict] = {}
    historial: dict[str, list] = {}
    bajadas = sorted(BAJADAS.glob("*.json"))
    for b in bajadas:
        try:
            with b.open(encoding="utf-8") as f:
                datos = json.load(f)
        except (OSError, json.JSONDecodeError):
            continue
        for d in datos.get("documentos", []):
            serie = d.get("serie") or d.get("doc", "")
            historial.setdefault(serie, []).append({
                "doc": d.get("doc"), "version": d.get("version"),
                "publicado": d.get("publicado"), "lineas": len(d.get("lineas", [])),
                "bajada": b.stem,
            })
            previo = por_serie.get(serie)
            if previo is None or (d.get("version") or "") >= (previo.get("version") or ""):
                por_serie[serie] = d

    # El cantón se vuelve a parear acá, no se hereda de la bajada: así un arreglo del
    # pareo alcanza a todo lo ya bajado sin tener que volver a pedirlo a SICOP. Es lo
    # que hizo falta cuando aparecieron 14 documentos de "MUNICIPALIDAD DEL CANTÓN DE".
    cantones = cargar_cantones()
    for d in por_serie.values():
        if d.get("institucion"):
            clase = clasificar_institucion(d["institucion"], cantones)
            d["canton"] = clase["canton"] if clase else None
            d["clase"] = clase["tipo"] if clase else None

    documentos = sorted(por_serie.values(), key=lambda d: (d.get("publicado") or ""), reverse=True)
    for d in documentos:
        vistos = historial.get(d.get("serie") or d.get("doc", ""), [])
        únicos = {v["doc"]: v for v in vistos}
        d["versiones"] = sorted(únicos.values(), key=lambda v: v.get("version") or "")

    # Los 84 cantones viajan dentro del archivo para que la app sea una sola lectura
    # y para que la lista de "quién no publicó" no dependa de otro Worker.
    cantones = [{"cod": c["cod"], "nombre": c["nombre"], "prov": c["prov"]}
                for c in cargar_cantones()]

    salida = {
        "generado": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "fuente": "SICOP — Gestión del programa de adquisiciones (consulta pública)",
        "listado": LISTADO,
        "aviso": AVISO,
        "cobertura": COBERTURA,
        "bajadas": [b.stem for b in bajadas],
        "cantones": cantones,
        "documentos": documentos,
    }
    DATOS.mkdir(parents=True, exist_ok=True)
    (DATOS / "programas.json").write_text(
        json.dumps(salida, ensure_ascii=False, indent=1), encoding="utf-8")
    cant = len({d.get("canton", {}).get("cod") for d in documentos if d.get("canton")})
    lineas = sum(len(d.get("lineas", [])) for d in documentos)
    print(f"Consolidado: {len(documentos)} documentos, {cant} cantones, {lineas} líneas.", flush=True)


if __name__ == "__main__":
    sys.exit(main())
