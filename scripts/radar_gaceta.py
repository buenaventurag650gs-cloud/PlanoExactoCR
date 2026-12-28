#!/usr/bin/env python3
"""RADAR — baja de La Gaceta el momento 4: "llegó a ser público" (reglamentos,
audiencias, tarifas, concesiones) para las 84 municipalidades, concejos de distrito
y federaciones.

De dónde sale: la página del día de La Gaceta, que a diferencia del SIPP y de SICOP
no exige sesión ni formulario — es HTML público y estático:

  https://www.imprentanacional.go.cr/gaceta/?date=DD/MM/AAAA

Esa página trae el texto completo de la edición del día, ya estructurado con
encabezados HTML sin ambigüedad:

  <h1>  = la sección      (REGIMEN MUNICIPAL, AVISOS, REGLAMENTOS, NOTIFICACIONES...)
  <h2>/<h3> = la entidad  ("MUNICIPALIDAD DE DOTA", "MUNICIPALIDAD DE ZARCERO"...)

y todo el texto entre un <h2>/<h3> y el siguiente encabezado es el cuerpo de esa
publicación. No hace falta reconstruir nada desde PDF: se recorre el HTML, se
reconoce qué encabezados de entidad son municipales (con el mismo clasificador que
ya usa radar_adquisiciones.py para SICOP) y se guarda el texto que sigue.

Los Alcances (las ediciones extra, con los documentos pesados — reglamentos
completos) se listan aparte en la misma página del día, pero como PDF: no se
mina su texto (tienen cientos de páginas y una estructura de encabezados mucho
menos limpia); solo se guarda el número y el enlace, para que la interfaz pueda
enlazarlos.

Qué guarda:

  radar/datos/gaceta/dias/<AAAA-MM-DD>.json   lo que se encontró ese día — registro
                                               municipal por municipal, y la lista
                                               de alcances — que NUNCA se sobrescribe
                                               (si una corrida trae exactamente lo
                                               mismo que la última guardada para ese
                                               día, no se guarda copia idéntica).
  radar/datos/gaceta/gaceta.json               lo consolidado que lee la app: todos
                                               los días juntos, con los dos avisos
                                               legales pegados.

Uso:
  python3 scripts/radar_gaceta.py                        # el día de hoy
  python3 scripts/radar_gaceta.py --fecha 17/12/2026      # un día puntual
  python3 scripts/radar_gaceta.py --desde 01/01/2025 --hasta 31/12/2026   # backfill
  python3 scripts/radar_gaceta.py --solo-consolidar       # rearma gaceta.json sin bajar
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
import urllib.error
import urllib.request

RAIZ = pathlib.Path(__file__).resolve().parent.parent
DATOS = RAIZ / "radar" / "datos" / "gaceta"
DIAS = DATOS / "dias"

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from radar_adquisiciones import cargar_cantones, clasificar_institucion  # noqa: E402

BASE = "https://www.imprentanacional.go.cr"

CABECERAS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "es-CR,es;q=0.9",
    "Accept-Encoding": "gzip",
}

ESPERA_S = 1.5          # entre días, para no castigar el servidor en el backfill
REINTENTOS = 3
TIEMPO_LIMITE_S = 40

TIPOS_MUNICIPALES = ("municipalidad", "concejo_distrito", "federacion", "liga")

AVISO = (
    "La Gaceta publica el acto oficial, no el contrato ni la obra. Que algo no "
    "aparezca acá no prueba que no se hizo: prueba que no se publicó aquí."
)


# ---------------------------------------------------------------- bajar la página

def bajar(url: str) -> str:
    """GET con reintentos. Devuelve el HTML ya decodificado."""
    ultimo = None
    for intento in range(1, REINTENTOS + 1):
        try:
            pedido = urllib.request.Request(url, headers=CABECERAS)
            with urllib.request.urlopen(pedido, timeout=TIEMPO_LIMITE_S) as r:
                crudo = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    crudo = gzip.decompress(crudo)
                m = re.search(rb'charset=["\']?([\w-]+)', crudo[:3000], re.I)
                juego = m.group(1).decode("ascii", "ignore") if m else None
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


# --------------------------------------------------------------------- parseo

def texto_plano(htm: str) -> str:
    """Pasa de HTML a texto plano, con cuidado de no inventar espacios que no
    estaban: Word (que es de donde sale este HTML) a veces envuelve una sola letra
    acentuada en su propio <span> pegado a la palabra ("MUNICIPALIDAD DE PO" +
    "<span>Á</span>" + "<span>S</span>"), y una etiqueta que de por sí se convierte
    en espacio parte la palabra ("POÁS" → "PO Á S"), lo que rompe el reconocedor de
    municipalidades. Solo los cierres de bloque real (párrafo, salto de línea,
    celda, encabezado) cuentan como separador; todo lo demás se quita sin dejar
    rastro."""
    htm = re.sub(r"<(script|style)\b.*?</\1>", " ", htm, flags=re.I | re.S)
    htm = re.sub(r"<br\s*/?>", "\n", htm, flags=re.I)
    htm = re.sub(r"</(p|div|li|tr|h[1-6]|td|th)\s*>", "\n", htm, flags=re.I)
    htm = re.sub(r"<[^>]+>", "", htm)
    return " ".join(html.unescape(htm).split())


ENCABEZADO = re.compile(r"<h([1-4])\b[^>]*>(.*?)</h\1>", re.I | re.S)
ALCANCE = re.compile(r'href=["\']([^"\']*ALCA(\d+)_\d{2}_\d{2}_\d{4}\.pdf)["\']', re.I)
PDF_DIA = re.compile(r'href=["\']([^"\']*COMP_\d{2}_\d{2}_\d{4}\.pdf)["\']', re.I)


def _dividir_entidades_genericas(cuerpo: str, cantones: list[dict]) -> list[dict] | None:
    """Cuando el encabezado es genérico ("MUNICIPALIDADES", sin desglosar por
    cantón — pasa en Reglamentos y en Notificaciones), el nombre real de la
    municipalidad no está en su propio encabezado sino como primera línea del
    cuerpo: "MUNICIPALIDAD DE SARCHÍ El Concejo Municipal de Sarchí...". Busca esa
    frase dentro del texto y, si aparece al menos una vez, parte el cuerpo ahí —
    cada tramo hasta la próxima coincidencia es el registro de esa municipalidad.
    Si no aparece ninguna, devuelve None y el llamador se queda con un solo
    registro genérico (mejor eso que perder el contenido)."""
    candidatos = []
    for c in cantones:
        for nombre in [c["nombre"], c["clave"]] + c.get("alias", []):
            candidatos.append((nombre, c))
    candidatos.sort(key=lambda x: -len(x[0]))
    patron = re.compile(
        r"MUNICIPALIDAD\s+DE[L]?\s+(" + "|".join(re.escape(n) for n, _ in candidatos) + r")\b",
        re.I,
    )
    coincidencias = []
    for m in patron.finditer(cuerpo):
        hallado = m.group(1)
        canton = next((c for n, c in candidatos if n.lower() == hallado.lower()), None)
        if canton is None:
            continue
        # un reglamento se refiere a sí mismo varias veces ("la Municipalidad de
        # Sarchí acordó...", más abajo "...según el Concejo de Sarchí..."): eso no
        # es una entidad nueva, es la misma. Solo cuenta como límite de tramo
        # cuando el cantón cambia respecto al último encontrado.
        if coincidencias and coincidencias[-1][1]["cod"] == canton["cod"]:
            continue
        coincidencias.append((m.start(), canton))
    if not coincidencias:
        return None

    partes = []
    for i, (inicio, canton) in enumerate(coincidencias):
        fin = coincidencias[i + 1][0] if i + 1 < len(coincidencias) else len(cuerpo)
        texto_parte = cuerpo[inicio:fin].strip()
        if not texto_parte:
            continue
        partes.append({
            "institucion": f"MUNICIPALIDAD DE {canton['nombre'].upper()}",
            "canton": {"cod": canton["cod"], "nombre": canton["nombre"], "prov": canton["prov"]},
            "texto": texto_parte,
        })
    return partes or None


def parsear_dia(htm: str, fecha_iso: str) -> dict:
    """De todo el HTML de la página del día, saca los registros municipales y la
    lista de alcances."""
    encabezados = []
    for m in ENCABEZADO.finditer(htm):
        encabezados.append({
            "nivel": int(m.group(1)),
            "texto": texto_plano(m.group(2)),
            "inicio": m.start(),
            "fin": m.end(),
        })

    cantones = cargar_cantones()
    registros = []
    seccion_actual = None
    for i, enc in enumerate(encabezados):
        if enc["nivel"] == 1:
            seccion_actual = enc["texto"]
            continue
        if enc["nivel"] not in (2, 3) or not enc["texto"]:
            continue
        clase = clasificar_institucion(enc["texto"], cantones)
        if not clase or clase["tipo"] not in TIPOS_MUNICIPALES:
            continue
        fin_cuerpo = encabezados[i + 1]["inicio"] if i + 1 < len(encabezados) else len(htm)
        cuerpo = texto_plano(htm[enc["fin"]:fin_cuerpo])
        if not cuerpo:
            continue

        if clase.get("sin_pareo"):
            partes = _dividir_entidades_genericas(cuerpo, cantones)
            if partes:
                for parte in partes:
                    registros.append({
                        "fecha": fecha_iso,
                        "seccion": seccion_actual,
                        "institucion": parte["institucion"],
                        "clase": clase["tipo"],
                        "canton": parte["canton"],
                        "titulo": enc["texto"],
                        "texto": parte["texto"],
                    })
                continue

        registros.append({
            "fecha": fecha_iso,
            "seccion": seccion_actual,
            "institucion": enc["texto"],
            "clase": clase["tipo"],
            "canton": clase["canton"],
            "titulo": enc["texto"],
            "texto": cuerpo,
        })

    alcances = []
    vistos = set()
    for m in ALCANCE.finditer(htm):
        url_pdf, numero = m.group(1), m.group(2)
        if numero in vistos:
            continue
        vistos.add(numero)
        alcances.append({
            "numero": int(numero),
            "url_pdf": BASE + url_pdf,
        })

    m_pdf = PDF_DIA.search(htm)
    url_pdf_dia = BASE + m_pdf.group(1) if m_pdf else None

    return {
        "fecha": fecha_iso,
        "url_pdf": url_pdf_dia,
        "alcances": sorted(alcances, key=lambda a: a["numero"]),
        "registros": registros,
    }


# --------------------------------------------------------------- guardar / bajar

def _fecha_iso(fecha_cr: dt.date) -> str:
    return fecha_cr.isoformat()


FECHA_PDF = re.compile(r"COMP_(\d{2})_(\d{2})_(\d{4})\.pdf", re.I)


def bajar_dia(fecha: dt.date) -> dict | None:
    """Baja y parsea un día. Devuelve None si ese día no tuvo edición propia —
    eso pasa de dos formas: (a) la página no trae ningún contenido (solo la
    portada, sin ninguna sección), o (b) el sitio, cuando no hay edición ese día
    (fin de semana, feriado), en vez de devolver una página vacía repite el PDF
    de la última edición anterior — eso se detecta comparando la fecha que trae
    el nombre del PDF contra la fecha pedida; si no coinciden, no era de hoy."""
    url = f"{BASE}/gaceta/?date={fecha.strftime('%d/%m/%Y')}"
    htm = bajar(url)
    resultado = parsear_dia(htm, _fecha_iso(fecha))
    if not resultado["url_pdf"] and not resultado["registros"] and not resultado["alcances"]:
        return None
    m = FECHA_PDF.search(resultado["url_pdf"] or "")
    if m:
        fecha_pdf = f"{m.group(3)}-{m.group(2)}-{m.group(1)}"
        if fecha_pdf != resultado["fecha"]:
            return None
    return resultado


def _mismo_contenido(a: dict, b: dict) -> bool:
    campos = ("url_pdf", "alcances", "registros")
    return all(a.get(c) == b.get(c) for c in campos)


def guardar_dia(resultado: dict) -> pathlib.Path | None:
    """Guarda radar/datos/gaceta/dias/<fecha>.json — nunca sobrescribe un archivo
    con contenido distinto; si ya hay uno idéntico, no duplica."""
    DIAS.mkdir(parents=True, exist_ok=True)
    destino = DIAS / f"{resultado['fecha']}.json"
    if destino.exists():
        anterior = json.loads(destino.read_text(encoding="utf-8"))
        if _mismo_contenido(anterior, resultado):
            return None
        destino = DIAS / f"{resultado['fecha']}_{dt.datetime.now().strftime('%H%M%S')}.json"
    destino.write_text(json.dumps(resultado, ensure_ascii=False, indent=1), encoding="utf-8")
    return destino


# -------------------------------------------------------------------- consolidar

# ------------------------------------------------- las convocatorias a audiencia

MESES = {
    "enero": 1, "febrero": 2, "marzo": 3, "abril": 4, "mayo": 5, "junio": 6,
    "julio": 7, "agosto": 8, "setiembre": 9, "septiembre": 9, "octubre": 10,
    "noviembre": 11, "diciembre": 12,
}

# No basta con que el texto diga "audiencia pública": casi todos los acuerdos
# municipales la nombran al citar el trámite que la ley les exige. Lo que distingue a
# una convocatoria de verdad es el verbo. De 112 publicaciones que mencionan la frase,
# 68 convocan: las otras 44 hablan del requisito, del plazo o de una audiencia pasada.
RE_CONVOCA = re.compile(
    r"(convoca\w*|convocatoria|invita\w*|se cita a|celebrar[aá]\w*)[^.]{0,80}audiencia[s]? p[úu]blica"
    r"|audiencia[s]? p[úu]blica[^.]{0,40}(se (?:realizar[aá]|celebrar[aá]|llevar[aá]))",
    re.I,
)
RE_AUDIENCIA = re.compile(r"audiencia[s]? p[úu]blica", re.I)
RE_FECHA_LARGA = re.compile(r"(\d{1,2})\s+de\s+([a-záéíóúA-ZÁÉÍÓÚ]+)\s+(?:de[l]?\s+)?(\d{4})")

TEMAS = [
    ("plan regulador", re.compile(r"plan(?:es)? regulador(?:es)?", re.I)),
    ("zona marítimo terrestre", re.compile(r"zona mar[ií]timo[\s-]?terrestre|concesi[óo]n en playa", re.I)),
    ("tarifas y tasas", re.compile(r"\btarifa|\btasa[s]?\b|precio[s]? p[úu]blico|estudio tarifario", re.I)),
    ("reglamento", re.compile(r"reglamento", re.I)),
    ("presupuesto", re.compile(r"presupuesto", re.I)),
]


def _texto(reg: dict) -> str:
    return (reg.get("titulo") or "") + " " + (reg.get("texto") or "")


def fecha_de_la_audiencia(reg: dict) -> str | None:
    """La fecha a la que convoca, cuando se puede afirmar cuál es.

    El texto está lleno de fechas —la sesión del concejo que tomó el acuerdo, la ley
    que se cita, el plazo que venció— y la primera que aparece casi nunca es la de la
    audiencia. La única regla que se sostiene: la audiencia convocada tiene que ser
    posterior a la publicación. Sin eso, a Belén le salía "15 de noviembre de 1968",
    que es la fecha de una ley.

    Se devuelve None cuando ninguna fecha cumple: mejor no decir nada que decir una
    fecha inventada. Pasa en la mitad de los casos.
    """
    texto = _texto(reg)
    m = RE_AUDIENCIA.search(texto)
    if not m:
        return None
    try:
        publicada = dt.date.fromisoformat(reg["fecha"])
    except Exception:
        return None
    # Se mira solo lo que viene después de la frase, y no muy lejos.
    for dia, mes, anio in RE_FECHA_LARGA.findall(texto[m.start():m.start() + 400]):
        try:
            cuando = dt.date(int(anio), MESES[mes.lower()], int(dia))
        except (ValueError, KeyError):
            continue
        # Una audiencia se convoca con semanas de antelación, no con años.
        if publicada <= cuando <= publicada + dt.timedelta(days=180):
            return cuando.isoformat()
    return None


def temas_de(reg: dict) -> list[str]:
    texto = _texto(reg)
    return [nombre for nombre, patron in TEMAS if patron.search(texto)]


def armar_audiencias(registros: list[dict]) -> list[dict]:
    salida = []
    for reg in registros:
        if not RE_CONVOCA.search(_texto(reg)):
            continue
        texto = (reg.get("texto") or "").strip()
        m = RE_AUDIENCIA.search(texto)
        # Un extracto alrededor de la frase: el texto entero son páginas de acuerdo.
        extracto = ""
        if m:
            ini = max(0, m.start() - 220)
            extracto = ("…" if ini else "") + texto[ini:m.start() + 380].strip() + "…"
        salida.append({
            "publicada": reg.get("fecha"),
            "cuando": fecha_de_la_audiencia(reg),
            "canton": reg.get("canton"),
            "institucion": reg.get("institucion"),
            "seccion": reg.get("seccion"),
            "temas": temas_de(reg),
            "extracto": extracto,
        })
    salida.sort(key=lambda a: (a["publicada"] or ""), reverse=True)
    return salida


def consolidar() -> None:
    dias_vistos: dict[str, dict] = {}
    for archivo in sorted(DIAS.glob("*.json")):
        m = re.match(r"(\d{4}-\d{2}-\d{2})", archivo.name)
        if not m:
            continue
        fecha = m.group(1)
        datos = json.loads(archivo.read_text(encoding="utf-8"))
        # si hay más de un archivo para la misma fecha (reintentos), se queda con
        # el que tenga más registros — el más completo.
        actual = dias_vistos.get(fecha)
        if actual is None or len(datos.get("registros", [])) > len(actual.get("registros", [])):
            dias_vistos[fecha] = datos

    registros = []
    alcances = []
    for fecha in sorted(dias_vistos):
        d = dias_vistos[fecha]
        registros.extend(d.get("registros", []))
        for a in d.get("alcances", []):
            alcances.append({"fecha": fecha, **a})

    salida = {
        "generado": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "fuente": "La Gaceta (Imprenta Nacional de Costa Rica) — consulta pública",
        "base": BASE + "/gaceta/",
        "aviso": AVISO,
        "dias": sorted(dias_vistos.keys()),
        "registros": registros,
        "alcances": alcances,
    }
    DATOS.mkdir(parents=True, exist_ok=True)
    (DATOS / "gaceta.json").write_text(
        json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )

    # Las convocatorias a audiencia, en su propio archivo: son 68 de 2.191 registros,
    # y así la página que las lista no tiene que bajar los 29 MB de La Gaceta entera.
    audiencias = armar_audiencias(registros)
    con_fecha = sum(1 for a in audiencias if a["cuando"])
    (DATOS / "audiencias.json").write_text(
        json.dumps({
            "generado": salida["generado"],
            "aviso": (
                "Se detectan por el texto de la publicación: se buscan las que convocan a "
                "una audiencia, no las que solo nombran el trámite. Puede quedar alguna por "
                "fuera, y la fecha de la audiencia solo se muestra cuando se puede afirmar "
                "cuál es. Para asistir, confirme siempre contra la publicación original."
            ),
            "audiencias": audiencias,
        }, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    print(
        f"Consolidado: {len(registros)} publicaciones municipales en "
        f"{len(dias_vistos)} días, {len(alcances)} alcances.",
        flush=True,
    )
    print(
        f"Convocatorias a audiencia pública: {len(audiencias)} "
        f"({con_fecha} con fecha de audiencia identificable).",
        flush=True,
    )


# ------------------------------------------------------------------------- CLI

def _parsear_fecha(s: str) -> dt.date:
    return dt.datetime.strptime(s, "%d/%m/%Y").date()


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--fecha", help="Un día puntual, DD/MM/AAAA.")
    p.add_argument("--desde", help="Inicio del rango, DD/MM/AAAA.")
    p.add_argument("--hasta", help="Fin del rango, DD/MM/AAAA (incluido).")
    p.add_argument("--solo-consolidar", action="store_true", help="No bajar nada; solo rearmar gaceta.json.")
    args = p.parse_args()

    if args.solo_consolidar:
        consolidar()
        return 0

    if args.fecha:
        dias = [_parsear_fecha(args.fecha)]
    elif args.desde or args.hasta:
        desde = _parsear_fecha(args.desde) if args.desde else dt.date.today()
        hasta = _parsear_fecha(args.hasta) if args.hasta else dt.date.today()
        dias = []
        d = desde
        while d <= hasta:
            dias.append(d)
            d += dt.timedelta(days=1)
    else:
        dias = [dt.date.today()]

    fallaron = []
    sin_edicion = []
    for i, fecha in enumerate(dias):
        print(f"[gaceta] {fecha.strftime('%d/%m/%Y')}…", flush=True)
        try:
            resultado = bajar_dia(fecha)
        except Exception as e:
            print(f"  ERROR: {e}", file=sys.stderr)
            fallaron.append(fecha.isoformat())
            continue
        if resultado is None:
            sin_edicion.append(fecha.isoformat())
            print("  sin edición ese día", flush=True)
            continue
        destino = guardar_dia(resultado)
        if destino:
            print(
                f"  guardado en {destino.relative_to(RAIZ)} "
                f"({len(resultado['registros'])} publicaciones municipales, "
                f"{len(resultado['alcances'])} alcances)",
                flush=True,
            )
        else:
            print("  sin cambios respecto a lo que ya había", flush=True)
        if i < len(dias) - 1:
            time.sleep(ESPERA_S)

    print(
        f"{len(dias) - len(fallaron)} días procesados; {len(fallaron)} fallaron; "
        f"{len(sin_edicion)} sin edición.",
        flush=True,
    )
    if fallaron:
        print(f"Fallaron: {fallaron}", file=sys.stderr)

    consolidar()
    return 1 if fallaron else 0


if __name__ == "__main__":
    sys.exit(main())
