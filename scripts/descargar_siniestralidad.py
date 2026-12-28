#!/usr/bin/env python3
"""Baja y normaliza los dos insumos de siniestralidad vial del COSEVI, y agrega
el indicador distrital de OBSERVA (siniestros_viales_distrito e
infracciones_transito_distrito), con historización mensual tipo
"vigente/histórico" (ver scripts/historizar_zonas_homogeneas.py: mismo patrón).

OBSERVA no mete esto como seguridad vial: entra como VARIABLE DE VALOR — un
corredor con alta concentración de accidentes e infracciones es un corredor con
castigo de precio y con fricción peatonal. Se cruza con la capa de plusvalía.

FUENTES
-------
A) Accidentes con víctimas, georreferenciados — COSEVI, dos tramos porque no
   hay una sola fuente que cubra 2014-2025 completo:
   A1) "Datos SIG de accidentes de tránsito con víctimas" 2014-2018, Excel
       estático (https://datosabiertos.csv.go.cr/datasets/174350/...), licencia
       ODC-BY (atribución). Se descarga una sola vez y se cachea en
       .cache/cosevi/ (no cambia: es un corte cerrado).
   A2) Histórico 2021-2025, servicio WFS en vivo
       (https://mapas.csv.go.cr/Geoservicios/wfs, capas
       COSEVI_OBSERVATORIO:cosevi_historico_<año>), SIN auth_key. Ya trae
       xcrtm05/ycrtm05 (no hay que reproyectar) y el desglose de víctimas por
       gravedad (ileso/leve/grave/muerto). Esta es la MISMA fuente que ya usa
       el Atlas (ver data/base/fuentes.json: "cosevi-siniestralidad" y
       atlas/capas.json: "Siniestralidad vial 2021–2025"), así que no se repite
       la búsqueda de un servicio nuevo.
   No hay dato público para 2019-2020: ese hueco se publica como tal, no se
   interpola. "Con víctimas" = al menos un leve, grave o muerto (se excluyen
   los accidentes solo con daños materiales).

B) Infracciones de tránsito por distrito — COSEVI/DGPT, API Junar
   (https://datosabiertos.csv.go.cr/api/v2/datastreams/<GUID>/data.csv?auth_key=<key>).
   SÍ necesita auth_key (registro gratuito en https://cosevi.portal.vor-tex.io).
   PENDIENTE DE CONFIGURAR -- ver "QUÉ FALTA" abajo: sin la llave y sin el GUID
   real del datastream (que se ve en la pestaña de integración/API de cada
   dataview, no en su URL pública), este bloque se salta con un aviso, nunca
   inventa filas.

QUÉ ESCRIBE (todo en observa/datos/fuentes/, mismo patrón que
historizar_zonas_homogeneas.py)
-----------
  siniestros_vigente.csv        Conteo vigente de accidentes con víctimas por
                                  distrito y año (se sobrescribe entero cada
                                  corrida: es la foto de hoy).
  siniestros_distrital.csv       siniestros_viales_distrito: accidentes con
                                  víctimas por km² y por año (lo que entra al
                                  mapa vía build_indicador_zona.py).
  infracciones_distrital.csv     infracciones_transito_distrito: cantidad de
                                  infracciones por año y distrito (dato DGPT).
  siniestralidad_historico.csv   Bitácora que SOLO crece: una fila cada vez que
                                  el conteo vigente de un distrito-año cambió
                                  respecto a la corrida anterior (COSEVI puede
                                  revisar/corregir años ya publicados). Nunca se
                                  borra ni se reescribe una fila vieja.

Los puntos crudos normalizados a CRTM05 (para el detalle de cuadra, segmentos de
200 m) van aparte: ver scripts/build_siniestralidad_segmentos_geojson.py, que
lee del mismo caché que este script deja en .cache/cosevi/accidentes_crudos.csv.

CUIDADOS
--------
- La capa SIG de COSEVI contiene únicamente los accidentes que fueron
  georreferenciados, por lo que subrepresenta el total de accidentes con
  víctimas registrados en el parte oficial de tránsito.
- La cantidad de infracciones mide presencia policial además de conducta; un
  distrito con muchas infracciones puede indicar más control, no
  necesariamente más riesgo. No debe leerse como índice de peligrosidad.
- "siniestros_viales_distrito" se normaliza por km² (no por población ni por
  vehículo-km, que no están disponibles a este nivel) -- es densidad de
  siniestros en el territorio, no una tasa de riesgo per cápita.
- Los campos codigocanton/codigodistrito del WFS de COSEVI no traen
  confirmado si ya son el código compuesto de 3/5 dígitos que usa el resto de
  OBSERVA (data/distritos.geojson, campo "c") o el número dentro de la
  provincia/cantón (como en Zonas_Homogeneas_ONT, ver historizar_zonas_
  homogeneas.py). codigo_distrito() de abajo resuelve los dos casos, pero la
  primera corrida real debe revisarse a mano contra nombredistrito/
  nombrecanton (que el WFS sí trae en texto) antes de confiar en el cruce.

QUÉ FALTA (acción del usuario, no de este script)
--------------------------------------------------
1. Registrarse en https://cosevi.portal.vor-tex.io (gratis) y generar un
   auth_key.
2. Guardarlo como secreto de GitHub Actions: COSEVI_API_KEY (Settings →
   Secrets and variables → Actions). NUNCA pegarlo en el repo ni en un commit.
3. Abrir cada dataview de infracciones (ver URLs arriba) y copiar, de su
   pestaña de integración/API, el GUID real del datastream (NO el número que
   aparece en la URL pública del dataview, que es solo un ID de catálogo).
   Guardarlos también como secretos: COSEVI_GUID_INFRACCIONES_1 y
   COSEVI_GUID_INFRACCIONES_2 (uno por cada dataview listado arriba).
Sin estos tres datos, el indicador infracciones_transito_distrito queda vacío
(el resto del pipeline -- accidentes y segmentos -- no depende de ellos).
"""
import csv
import json
import os
import statistics
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date
from io import BytesIO
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DISTRITOS_GEOJSON = RAIZ / "data" / "distritos.geojson"
FUENTES = RAIZ / "observa" / "datos" / "fuentes"
CACHE = RAIZ / ".cache" / "cosevi"

URL_XLSX_2014_2018 = "https://datosabiertos.csv.go.cr/datasets/174350-datos-sig-accidentes-transito-cr.download/"
ARCHIVO_XLSX_CACHE = CACHE / "accidentes_2014_2018.xlsx"

WFS_BASE = "https://mapas.csv.go.cr/Geoservicios/wfs"
WFS_ANIOS = range(2021, 2026)  # cosevi_historico_2021 .. cosevi_historico_2025
WFS_CAMPOS = ["codigoprovincia", "codigocanton", "codigodistrito", "ano",
              "ileso_sum", "leve_sum", "grave_sum", "muerto_sum",
              "xcrtm05", "ycrtm05", "ruta", "kilometro"]

JUNAR_PLANTILLA = "https://datosabiertos.csv.go.cr/api/v2/datastreams/{guid}/data.csv?auth_key={key}"
# Las dos tablas de "Cantidad de infracciones por año según distrito" (COSEVI/DGPT)
GUID_ENV = ["COSEVI_GUID_INFRACCIONES_1", "COSEVI_GUID_INFRACCIONES_2"]

VIGENTE = FUENTES / "siniestros_vigente.csv"
HISTORICO = FUENTES / "siniestralidad_historico.csv"
SALIDA_DISTRITAL = FUENTES / "siniestros_distrital.csv"
SALIDA_INFRACCIONES = FUENTES / "infracciones_distrital.csv"
CRUDOS_ACCIDENTES = CACHE / "accidentes_crudos.csv"

COLUMNAS_VIGENTE = ["codigo_distrito", "anio", "siniestros_con_victimas"]
COLUMNAS_HISTORICO = ["fecha_deteccion", "codigo_distrito", "anio",
                       "valor_anterior", "valor_nuevo"]
COLUMNAS_CRUDOS = ["fuente", "anio", "codigo_distrito", "xcrtm05", "ycrtm05",
                    "con_victimas", "ruta", "kilometro"]


def nombres_y_areas_distrito():
    """{codigo: (nombre, area_km2)} -- el área se calcula de la geometría
    precisa (no la liviana) porque entra en un indicador por km², y la
    simplificación sí cambia el área lo suficiente como para notarse."""
    from pyproj import Transformer
    from shapely.geometry import shape

    transformer = Transformer.from_crs("EPSG:4326", "EPSG:5367", always_xy=True)
    datos = json.loads(DISTRITOS_GEOJSON.read_text(encoding="utf-8"))
    out = {}
    for f in datos["features"]:
        p = f["properties"]
        geom = shape(f["geometry"])
        from shapely.ops import transform as shp_transform
        geom_m = shp_transform(transformer.transform, geom)
        out[int(p["c"])] = (p["d"], geom_m.area / 1_000_000)  # m² -> km²
    return out


def codigo_distrito_cosevi(prov, cant, dist, nombres_validos):
    """Intenta las dos convenciones posibles (ver CUIDADOS en el docstring):
    1) cant/dist ya son el código compuesto completo.
    2) cant/dist son el número dentro de la provincia/cantón (como en
       Zonas_Homogeneas_ONT) y hay que armarlo con padding de 2 dígitos.
    Devuelve el primer código que exista de verdad en data/distritos.geojson,
    o None si ninguna de las dos calza (se descarta, nunca se inventa)."""
    candidatos = [int(f"{prov}{cant:02d}{dist:02d}")]
    if int(dist) >= 10000:
        candidatos.append(int(dist))  # dist ya era el código compuesto completo
    for c in candidatos:
        if c in nombres_validos:
            return c
    return None


def descargar(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": "PlanoExactoCR-OBSERVA/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def bajar_xlsx_2014_2018():
    """Se cachea: es un corte cerrado (2014-2018), nunca cambia."""
    CACHE.mkdir(parents=True, exist_ok=True)
    if ARCHIVO_XLSX_CACHE.exists():
        print(f"  (ya en caché: {ARCHIVO_XLSX_CACHE.relative_to(RAIZ)})")
        return ARCHIVO_XLSX_CACHE
    try:
        datos = descargar(URL_XLSX_2014_2018, timeout=120)
    except (urllib.error.URLError, TimeoutError) as e:
        print(f"  AVISO: no se pudo bajar el Excel 2014-2018 ({e}); se sigue sin esa parte")
        return None
    ARCHIVO_XLSX_CACHE.write_bytes(datos)
    print(f"  guardado: {ARCHIVO_XLSX_CACHE.relative_to(RAIZ)} ({len(datos)} bytes)")
    return ARCHIVO_XLSX_CACHE


# Nombres de columna candidatos por campo, en minúsculas y sin acentos, para no
# depender de que el Excel use exactamente un rótulo -- mismo espíritu que el
# resolvedor de alias de scripts/construir_deficit_mivah.py.
CANDIDATOS_COLUMNA = {
    "lat": ["latitud", "lat", "y", "ycrtm05", "y_crtm05", "y_wgs84", "ywgs84"],
    "lon": ["longitud", "long", "lon", "x", "xcrtm05", "x_crtm05", "x_wgs84", "xwgs84"],
    "anio": ["ano", "anio", "año", "anno"],
    "canton": ["codcanton", "codigocanton", "cod_canton"],
    "distrito": ["coddistrito", "codigodistrito", "cod_distrito"],
    "provincia": ["codprovincia", "codigoprovincia", "cod_provincia"],
    "canton_nombre": ["canton", "cantón"],
    "distrito_nombre": ["distrito"],
    "gravedad": ["gravedad", "condicion", "resultado", "tipoaccidente", "clase de accidente"],
}


def _sin_acentos(s):
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def _normalizar_encabezado(s):
    """minúsculas, sin acentos, sin ':' ni espacios de sobra -- el Excel real de
    COSEVI trae encabezados como 'Ano:', 'Provincia:', con dos puntos pegados."""
    s = _sin_acentos(s).strip().lower()
    return s.rstrip(":").strip()


def _normalizar_nombre(s):
    """Para cruzar nombre de cantón/distrito contra data/distritos.geojson:
    mismo tratamiento que _normalizar_encabezado, pero para VALORES de celda,
    no nombres de columna."""
    return _normalizar_encabezado(str(s or ""))


def indice_nombres_distrito():
    """{(canton_norm, distrito_norm): codigo} -- para cruzar fuentes que solo
    traen el nombre del cantón/distrito en texto, sin código numérico (como el
    Excel 2014-2018 de COSEVI). Un mismo nombre de distrito puede repetirse en
    cantones distintos; por eso se indexa por el par, no por el nombre solo."""
    datos = json.loads(DISTRITOS_GEOJSON.read_text(encoding="utf-8"))
    out = {}
    for f in datos["features"]:
        p = f["properties"]
        out[(_normalizar_nombre(p["k"]), _normalizar_nombre(p["d"]))] = int(p["c"])
    return out


def leer_xlsx_2014_2018(ruta, nombres_validos, indice_nombres):
    if ruta is None:
        return []
    import openpyxl
    wb = openpyxl.load_workbook(ruta, read_only=True, data_only=True)
    hoja = wb.worksheets[0]
    filas = hoja.iter_rows(values_only=True)
    encabezado = [_normalizar_encabezado(str(c or "")) for c in next(filas)]

    def resolver(campo):
        for candidato in CANDIDATOS_COLUMNA[campo]:
            if candidato in encabezado:
                return encabezado.index(candidato)
        return None

    col = {campo: resolver(campo) for campo in CANDIDATOS_COLUMNA}
    faltan = [c for c in ("lat", "lon", "anio") if col[c] is None]
    if faltan:
        print(f"  AVISO: el Excel 2014-2018 no trae columnas reconocibles para {faltan}; "
              f"encabezado real: {encabezado} -- se descarta esta fuente, revisar a mano")
        return []
    if col["canton_nombre"] is None or col["distrito_nombre"] is None:
        print("  AVISO: el Excel 2014-2018 no trae columnas de cantón/distrito reconocibles "
              f"(encabezado real: {encabezado}) -- los accidentes se leen pero sin distrito, "
              "no entran al indicador distrital")

    from pyproj import Transformer
    transformer = Transformer.from_crs("EPSG:4326", "EPSG:5367", always_xy=True)

    out = []
    descartadas = 0
    for fila in filas:
        try:
            lat, lon = float(fila[col["lat"]]), float(fila[col["lon"]])
            anio = int(fila[col["anio"]])
        except (TypeError, ValueError, IndexError):
            descartadas += 1
            continue
        if not (-10 < lat < 12 and -86 < lon < -82):  # fuera de Costa Rica: coords mal puestas
            descartadas += 1
            continue
        codigo = None
        if col["provincia"] is not None and col["canton"] is not None and col["distrito"] is not None:
            try:
                codigo = codigo_distrito_cosevi(int(fila[col["provincia"]]), int(fila[col["canton"]]),
                                                 int(fila[col["distrito"]]), nombres_validos)
            except (TypeError, ValueError):
                codigo = None
        if codigo is None and col["canton_nombre"] is not None and col["distrito_nombre"] is not None:
            clave = (_normalizar_nombre(fila[col["canton_nombre"]]), _normalizar_nombre(fila[col["distrito_nombre"]]))
            codigo = indice_nombres.get(clave)
        x, y = transformer.transform(lon, lat)
        con_victimas = True  # el dataset ya se llama "con víctimas" en su título
        if col["gravedad"] is not None:
            texto = _sin_acentos(str(fila[col["gravedad"]] or "")).lower()
            if "solo dano" in texto or "material" in texto or "ileso" in texto:
                con_victimas = False
        out.append({"fuente": "SIG 2014-2018 (ODC-BY)", "anio": anio, "codigo_distrito": codigo,
                     "xcrtm05": round(x, 1), "ycrtm05": round(y, 1),
                     "con_victimas": con_victimas, "ruta": "", "kilometro": ""})
    if descartadas:
        print(f"  {descartadas} filas descartadas (coordenadas o año inválidos)")
    print(f"  {len(out)} accidentes 2014-2018 leídos ({sum(1 for r in out if r['codigo_distrito'] is None)} sin distrito resuelto)")
    return out


def _wfs_get_feature(capa, start_index, count):
    campos = urllib.parse.quote(",".join(WFS_CAMPOS))
    url = (f"{WFS_BASE}?service=WFS&version=2.0.0&request=GetFeature&typeName={capa}"
           f"&outputFormat=application/json&srsName=EPSG:4326"
           f"&propertyName={campos}&startIndex={start_index}&count={count}")
    crudo = descargar(url, timeout=120)
    try:
        datos = json.loads(crudo)
    except json.JSONDecodeError:
        # Diagnóstico: el error típico de JSON vacío no dice si el servidor
        # respondió con HTML (WAF, error 500 del geoservicio) o con otra cosa.
        adelanto = crudo[:1200].decode("utf-8", errors="replace")
        raise RuntimeError(f"respuesta no-JSON del WFS ({len(crudo)} bytes): {adelanto!r}")
    if "features" not in datos:
        raise RuntimeError(f"WFS sin 'features' (posible error del servidor): {str(datos)[:300]}")
    return datos["features"]


def bajar_wfs_accidentes(nombres_validos):
    """2021-2025, en vivo, sin auth_key. El servidor de COSEVI (GeoServer) se
    ha visto botar OutOfMemoryError con páginas grandes; se pide en páginas
    chicas y, si falla, se reintenta con la mitad antes de rendirse con ese
    año (nunca con todo el robot)."""
    out = []
    for anio in WFS_ANIOS:
        capa = f"COSEVI_OBSERVATORIO:cosevi_historico_{anio}"
        count = 100
        start = 0
        total_anio = 0
        while True:
            intentos_restantes = 3
            rasgos = None
            while intentos_restantes > 0:
                try:
                    rasgos = _wfs_get_feature(capa, start, count)
                    break
                except (urllib.error.URLError, RuntimeError, TimeoutError, json.JSONDecodeError) as e:
                    intentos_restantes -= 1
                    if count > 50:
                        count //= 2
                    print(f"  {capa} start={start}: {e} -- reintentando con count={count} "
                          f"({intentos_restantes} intentos más)")
            if rasgos is None:
                print(f"  AVISO: {capa} no respondió después de varios intentos; "
                      f"se sigue con lo ya bajado de ese año ({total_anio} filas)")
                break
            if not rasgos:
                break
            for r in rasgos:
                p = r.get("properties", {})
                try:
                    prov, cant, dist = int(p["codigoprovincia"]), int(p["codigocanton"]), int(p["codigodistrito"])
                    x, y = float(p["xcrtm05"]), float(p["ycrtm05"])
                except (TypeError, ValueError, KeyError):
                    continue
                codigo = codigo_distrito_cosevi(prov, cant, dist, nombres_validos)
                leve = int(p.get("leve_sum") or 0)
                grave = int(p.get("grave_sum") or 0)
                muerto = int(p.get("muerto_sum") or 0)
                out.append({"fuente": f"WFS {anio} (COSEVI)", "anio": int(p.get("ano") or anio),
                            "codigo_distrito": codigo, "xcrtm05": round(x, 1), "ycrtm05": round(y, 1),
                            "con_victimas": (leve + grave + muerto) > 0,
                            "ruta": p.get("ruta") or "", "kilometro": p.get("kilometro") or ""})
            total_anio += len(rasgos)
            if len(rasgos) < count:
                break
            start += count
        print(f"  {capa}: {total_anio} accidentes")
    return out


def bajar_infracciones():
    """Sin auth_key o sin los GUIDs reales de datastream, se salta con un
    aviso -- nunca se inventa una fila. Ver "QUÉ FALTA" en el docstring."""
    clave = os.environ.get("COSEVI_API_KEY")
    guids = [os.environ.get(v) for v in GUID_ENV]
    guids = [g for g in guids if g]
    if not clave or not guids:
        print("  AVISO: faltan COSEVI_API_KEY y/o los GUID de datastream "
              "(COSEVI_GUID_INFRACCIONES_1/2) -- se omite infracciones_transito_distrito "
              "esta corrida. Ver 'QUÉ FALTA' en el encabezado de este script.")
        return []
    filas = []
    for guid in guids:
        url = JUNAR_PLANTILLA.format(guid=guid, key=urllib.parse.quote(clave))
        try:
            crudo = descargar(url, timeout=60).decode("utf-8-sig")
        except (urllib.error.URLError, TimeoutError) as e:
            print(f"  AVISO: no se pudo bajar el datastream {guid} ({e})")
            continue
        lector = csv.DictReader(crudo.splitlines())
        encabezado = [_normalizar_encabezado(c or "") for c in (lector.fieldnames or [])]
        lector.fieldnames = encabezado
        for r in lector:
            filas.append(r)
    print(f"  {len(filas)} filas de infracciones descargadas (crudo, sin agregar todavía)")
    return filas


def escribir_csv(ruta, filas, columnas):
    ruta.parent.mkdir(parents=True, exist_ok=True)
    with ruta.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=columnas)
        w.writeheader()
        for f in filas:
            w.writerow(f)


def agregar_historico(nuevas_filas):
    existe = HISTORICO.exists()
    HISTORICO.parent.mkdir(parents=True, exist_ok=True)
    with HISTORICO.open("a", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=COLUMNAS_HISTORICO)
        if not existe:
            w.writeheader()
        for f in nuevas_filas:
            w.writerow(f)


def main():
    print("Resolviendo nombres y áreas de distrito...")
    info_distrito = nombres_y_areas_distrito()  # {codigo: (nombre, area_km2)}
    nombres_validos = set(info_distrito)
    indice_nombres = indice_nombres_distrito()

    print("Bajando accidentes 2014-2018 (Excel SIG, se cachea)...")
    ruta_xlsx = bajar_xlsx_2014_2018()
    crudos = leer_xlsx_2014_2018(ruta_xlsx, nombres_validos, indice_nombres)

    print("Bajando accidentes 2021-2025 (WFS COSEVI, en vivo)...")
    crudos += bajar_wfs_accidentes(nombres_validos)

    CACHE.mkdir(parents=True, exist_ok=True)
    escribir_csv(CRUDOS_ACCIDENTES, crudos, COLUMNAS_CRUDOS)
    print(f"  {CRUDOS_ACCIDENTES.relative_to(RAIZ)}: {len(crudos)} puntos "
          f"(insumo de scripts/build_siniestralidad_segmentos_geojson.py)")

    # ---- agregación distrital, solo "con víctimas" ----
    conteo = defaultdict(int)  # (codigo_distrito, anio) -> accidentes con víctimas
    for r in crudos:
        if r["codigo_distrito"] is not None and r["con_victimas"]:
            conteo[(r["codigo_distrito"], r["anio"])] += 1

    # ---- historización: comparar contra la corrida anterior ----
    anteriores = {}
    if VIGENTE.exists():
        with VIGENTE.open(encoding="utf-8") as fh:
            for r in csv.DictReader(fh):
                anteriores[(int(r["codigo_distrito"]), int(r["anio"]))] = int(r["siniestros_con_victimas"])
    es_primera_corrida = not anteriores

    hoy = date.today().isoformat()
    cambios = []
    for clave, n in conteo.items():
        previo = anteriores.get(clave)
        if previo == n:
            continue
        if previo is None and es_primera_corrida:
            continue  # primera captura: punto de partida, no "cambio"
        cambios.append({"fecha_deteccion": hoy, "codigo_distrito": clave[0], "anio": clave[1],
                         "valor_anterior": previo if previo is not None else "", "valor_nuevo": n})
    if es_primera_corrida:
        print(f"  Primera corrida: {len(conteo)} distrito-años quedan como punto de partida")
    else:
        print(f"  {len(cambios)} distrito-años cambiaron desde la corrida anterior "
              "(COSEVI revisó un año ya publicado, o hay distrito-años nuevos)")
    if cambios:
        agregar_historico(cambios)
        print(f"  {HISTORICO.relative_to(RAIZ)}: +{len(cambios)} filas")

    escribir_csv(VIGENTE, [{"codigo_distrito": c, "anio": a, "siniestros_con_victimas": n}
                            for (c, a), n in sorted(conteo.items())], COLUMNAS_VIGENTE)
    print(f"  {VIGENTE.relative_to(RAIZ)}: {len(conteo)} filas (sobrescrito)")

    # ---- indicador siniestros_viales_distrito: por km² ----
    filas_salida = []
    for (codigo, anio), n in sorted(conteo.items()):
        if codigo not in info_distrito:
            continue
        nombre, area_km2 = info_distrito[codigo]
        if area_km2 <= 0:
            continue
        filas_salida.append({"codigo_distrito": codigo, "distrito": nombre, "periodo": str(anio),
                              "siniestros_con_victimas": n, "area_km2": round(area_km2, 2),
                              "siniestros_por_km2": round(n / area_km2, 3)})
    escribir_csv(SALIDA_DISTRITAL, filas_salida,
                 ["codigo_distrito", "distrito", "periodo", "siniestros_con_victimas",
                  "area_km2", "siniestros_por_km2"])
    print(f"  {SALIDA_DISTRITAL.relative_to(RAIZ)}: {len(filas_salida)} filas")

    print("Bajando infracciones de tránsito...")
    crudo_infracciones = bajar_infracciones()
    # El esquema real de este CSV no se puede confirmar sin la auth_key (ver
    # docstring); se intenta resolver con los mismos candidatos de columna que
    # el Excel de accidentes, y se descarta con aviso lo que no calce -- nunca
    # se inventa una columna.
    conteo_infra = defaultdict(int)
    descartadas_infra = 0
    for r in crudo_infracciones:
        r = {_normalizar_encabezado(k or ""): v for k, v in r.items()}
        try:
            anio = int(next(r[c] for c in CANDIDATOS_COLUMNA["anio"] if c in r))
            cantidad = int(next(v for k, v in r.items() if "cantidad" in k or "total" in k))
        except (StopIteration, TypeError, ValueError):
            descartadas_infra += 1
            continue
        codigo = None
        if all(c in r for c in ("codprovincia", "codcanton", "coddistrito")):
            try:
                codigo = codigo_distrito_cosevi(int(r["codprovincia"]), int(r["codcanton"]),
                                                 int(r["coddistrito"]), nombres_validos)
            except (TypeError, ValueError):
                codigo = None
        if codigo is None and all(c in r for c in ("canton", "distrito")):
            clave = (_normalizar_nombre(r["canton"]), _normalizar_nombre(r["distrito"]))
            codigo = indice_nombres.get(clave)
        if codigo is None:
            descartadas_infra += 1
            continue
        conteo_infra[(codigo, anio)] += cantidad
    if crudo_infracciones:
        print(f"  {descartadas_infra} filas de infracciones descartadas (columnas no reconocidas)")

    filas_infra = []
    for (codigo, anio), n in sorted(conteo_infra.items()):
        if codigo not in info_distrito:
            continue
        filas_infra.append({"codigo_distrito": codigo, "distrito": info_distrito[codigo][0],
                             "periodo": str(anio), "infracciones": n})
    escribir_csv(SALIDA_INFRACCIONES, filas_infra, ["codigo_distrito", "distrito", "periodo", "infracciones"])
    print(f"  {SALIDA_INFRACCIONES.relative_to(RAIZ)}: {len(filas_infra)} filas")

    return 0


if __name__ == "__main__":
    sys.exit(main())
