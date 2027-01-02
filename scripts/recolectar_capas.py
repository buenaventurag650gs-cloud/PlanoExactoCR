#!/usr/bin/env python3
"""Robot mensual: baja las capas oficiales completas y les lleva el historial.

QUÉ PROBLEMA RESUELVE
---------------------
Hasta ahora el Atlas le pedía cada capa al servidor del gobierno en el momento de dibujar,
y cantón por cantón. Eso tiene dos problemas serios:

  1. Cuando el servidor se cae, no hay lámina. El 1 de enero de 2027, geos.snitcr.go.cr
     estuvo caído el día entero (error 520) y geos1pne.sirefor.go.cr contestaba con el texto
     "ERROR :(" — ninguna lámina de Alajuelita salió completa, ni siquiera la más simple.
  2. La misma capa nacional se baja hasta 82 veces, una por cantón, y nunca se tiene
     completa. Eso impide cualquier análisis que cruce cantones.

Este robot baja cada capa UNA vez, completa, y la guarda en nuestro propio almacén. A partir
de ahí el Atlas lee de ahí y el servidor del gobierno deja de ser un punto único de falla.

CÓMO DECIDE SI HAY VERSIÓN NUEVA
--------------------------------
Los servicios del SNIT y del SINAC no publican "fecha de última actualización" en ningún lado
confiable: simplemente un día los datos son otros. Así que el robot compara el CONTENIDO.

De cada capa calcula una huella (sha256) sobre el archivo ya ordenado y normalizado. Ordenar
antes de medir es lo que hace que la huella sirva: un WFS puede devolver los mismos elementos
en distinto orden de una vez a otra, y sin ordenar eso se vería como "cambió" todos los meses.

  - Huella igual  -> no hay nada nuevo. Solo se anota que se revisó ese día. No se escribe
                     ni un byte más. La mayoría de los meses va a ser esto, y está bien.
  - Huella distinta -> es versión nueva: pasa a ser la vigente y la anterior se va al
                     historial, con la fecha en que se detectó.
  - El origen falla -> no se toca nada. La vigente sigue siendo la vigente. Se anota el
                     intento fallido. Un servidor caído NUNCA debe borrar lo que ya tenemos.

CUIDADO CON LAS FECHAS
----------------------
La fecha que se guarda es la fecha en que ESTE ROBOT detectó el cambio, no la fecha en que la
institución lo publicó (esa no viene en el servicio). Corriendo una vez al mes, el margen de
error es de hasta un mes. Misma advertencia que en historizar_zonas_homogeneas.py, que hace
esto mismo para las zonas homogéneas de Hacienda.

DÓNDE SE GUARDA
---------------
En el balde R2 "planoexactocr-capas", que ya existe:

  nacional/catalogo.json                              índice de todo: qué capas hay, cuál es
                                                      la versión vigente de cada una, su
                                                      historial y las últimas revisiones.
  nacional/<slug>/actual.geojson.gz                   la versión vigente (lo que lee el Atlas)
  nacional/<slug>/historial/<AAAA-MM-DD>.geojson.gz   las versiones anteriores

CÓMO LLEGA A LOS SERVIDORES DEL GOBIERNO
----------------------------------------
Primero lo intenta directo y, si no se puede, a través de nuestro propio Worker
(atlas.planoexactocr.com/geoproxy), que habla con esos servidores todos los días — es como el
Atlas los consulta desde siempre.

El rodeo por el Worker NO es un lujo: es el único camino para el SNIT. Probado desde el
runner de GitHub el 2027-01-02, geos.snitcr.go.cr corta la conexión sin contestar nada
("RemoteDisconnected: Remote end closed connection without response"), incluso mandando
user-agent propio. No es que el servidor esté caído: es que no atiende tráfico que venga de
un servidor en la nube. Por eso el intento directo queda igual (cuesta menos de un segundo y
sirve para los servidores que sí dejan pasar, como los de Hacienda, que actualizar.py
consulta directo todos los días), pero para las capas del SNIT siempre va a terminar pasando
por el Worker.

Se corre desde .github/workflows/recolectar_capas.yml, una vez al mes.
Para probarlo sin tocar el almacén: python3 scripts/recolectar_capas.py --ensayo
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import io
import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone

import requests

# Las versiones se fechan en hora de Costa Rica, no en UTC. Si no, una corrida de las 7 de
# la noche quedaría fechada al día siguiente (Costa Rica es UTC-6) y el historial se leería
# corrido respecto a lo que pasó de verdad.
CR = timezone(timedelta(hours=-6))

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFINICION = os.path.join(RAIZ, "data", "capas_nacionales.json")

# Sin user-agent propio, geos.snitcr.go.cr corta la conexión sin responder (confirmado en
# scripts/medir_capas_pesadas.py). El mismo que ya usa actualizar.py contra el catastro.
UA = {"user-agent": "PlanoExactoCR/1.0 (recoleccion mensual de capas oficiales)"}

GEOPROXY = "https://atlas.planoexactocr.com/geoproxy"
CLAVE_CATALOGO = "nacional/catalogo.json"

# Cuántas revisiones se guardan por capa. Es una bitácora para saber si el robot corrió y qué
# encontró; no hace falta conservarla entera para siempre (el historial de versiones sí).
MAX_REVISIONES = 24


# --------------------------------------------------------------------------- descarga

def _pedir(sesion: requests.Session, url: str, params: dict, timeout: int = 180) -> bytes:
    """Pide una página al servicio. Primero directo; si no se puede, por nuestro Worker.

    Devuelve el cuerpo en bytes o levanta excepción. El rodeo por el Worker existe porque
    algunos servidores del gobierno rechazan el tráfico que viene de servidores en la nube
    pero sí contestan a Cloudflare, que es por donde pasa el Atlas todos los días.
    """
    try:
        r = sesion.get(url, params=params, headers=UA, timeout=timeout)
        if r.ok and r.content:
            return r.content
        ultimo = f"HTTP {r.status_code}"
    except Exception as e:  # noqa: BLE001 - cualquier fallo de red vale para reintentar
        ultimo = f"{type(e).__name__}: {e}"

    destino = requests.Request("GET", url, params=params).prepare().url
    r = sesion.get(GEOPROXY, params={"url": destino}, headers=UA, timeout=timeout)
    if not r.ok:
        raise RuntimeError(f"directo falló ({ultimo}) y por el Worker también: HTTP {r.status_code}")
    return r.content


def _json_o_error(cuerpo: bytes, de_donde: str) -> dict:
    """Convierte el cuerpo en JSON, explicando bien cuando no lo es.

    geos1pne.sirefor.go.cr contesta 200 OK con el texto literal "ERROR :(" cuando falla, en
    vez de dar un código de error. Sin este chequeo, esa basura se guardaría como si fuera la
    capa — que es exactamente lo que pasó antes en la copia por cantón y dejó capas vacías
    durante semanas.
    """
    try:
        return json.loads(cuerpo.decode("utf-8"))
    except Exception:
        muestra = cuerpo[:80].decode("utf-8", "replace").strip()
        raise RuntimeError(f"{de_donde} no devolvió datos válidos (empieza con: {muestra!r})")


def descargar_wfs(sesion: requests.Session, capa: dict, registrar) -> list:
    """Baja TODOS los elementos de una capa WFS, de tanda en tanda.

    Se pide por tandas (startIndex + count) en vez de todo de un solo pedido porque los
    servidores del SNIT se atoran con pedidos grandes: contestan 200 OK con un cuerpo
    truncado, o simplemente cortan. De tanda en tanda tardan más pero llegan completos.
    """
    elementos: list = []
    inicio = 0
    pagina = int(capa.get("pagina") or 5000)
    vistos = set()

    while True:
        params = {
            "service": "WFS", "version": "2.0.0", "request": "GetFeature",
            "typeName": capa["typeName"], "outputFormat": "application/json",
            "srsName": "EPSG:4326", "count": pagina, "startIndex": inicio,
        }
        cuerpo = _pedir(sesion, capa["origen"], params)
        datos = _json_o_error(cuerpo, capa["slug"])
        tanda = datos.get("features") or []
        if not tanda:
            break

        # Un servicio mal configurado puede ignorar startIndex y devolver siempre la primera
        # tanda. Sin esta defensa, el robot daría vueltas para siempre juntando lo mismo.
        nuevos = [f for f in tanda if (f.get("id") or id(f)) not in vistos]
        if not nuevos:
            registrar(f"      el servicio repite los mismos elementos: se corta en {len(elementos)}")
            break
        for f in nuevos:
            vistos.add(f.get("id") or id(f))
        elementos.extend(nuevos)

        registrar(f"      {len(elementos)} elementos…")
        if len(tanda) < pagina:
            break
        inicio += pagina
        time.sleep(0.5)  # no atropellar al servidor del gobierno

    return elementos


# --------------------------------------------------------------------------- huella

def canonizar(elementos: list) -> bytes:
    """Arma el archivo final, siempre igual para los mismos datos.

    Ordenar antes de guardar es lo que permite comparar huellas de un mes a otro: un WFS
    puede devolver los mismos elementos en otro orden, y sin ordenar cada corrida parecería
    un cambio. Se ordena por el identificador que da el servicio y, si no lo da, por el
    contenido del elemento, que siempre existe.
    """
    def clave(f):
        return f.get("id") or json.dumps(f, sort_keys=True, ensure_ascii=False)

    ordenados = sorted(elementos, key=clave)
    fc = {"type": "FeatureCollection", "features": ordenados}
    return json.dumps(fc, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def huella(datos: bytes) -> str:
    return "sha256:" + hashlib.sha256(datos).hexdigest()


# --------------------------------------------------------------------------- almacén R2

class Almacen:
    """Guarda y lee del balde R2, usando su interfaz compatible con S3.

    Las credenciales llegan por variables de entorno (secretos de GitHub). En modo ensayo no
    se conecta a nada: informa lo que haría, para poder probar el robot sin tocar el almacén.
    """

    def __init__(self, ensayo: bool = False):
        self.ensayo = ensayo
        self.balde = os.environ.get("R2_BUCKET", "planoexactocr-capas")
        if ensayo:
            self.cliente = None
            return
        import boto3  # se importa acá para que el modo ensayo no lo necesite

        cuenta = os.environ["R2_ACCOUNT_ID"]
        self.cliente = boto3.client(
            "s3",
            endpoint_url=f"https://{cuenta}.r2.cloudflarestorage.com",
            aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
            aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
            region_name="auto",
        )

    def leer_json(self, clave: str):
        if self.ensayo and self.cliente is None:
            return None
        try:
            obj = self.cliente.get_object(Bucket=self.balde, Key=clave)
            return json.loads(obj["Body"].read().decode("utf-8"))
        except Exception:
            return None

    def guardar_bytes(self, clave: str, datos: bytes, tipo: str):
        if self.ensayo:
            print(f"      [ensayo] guardaría {clave} ({len(datos):,} bytes)")
            return
        self.cliente.put_object(Bucket=self.balde, Key=clave, Body=datos, ContentType=tipo)

    def copiar(self, desde: str, hasta: str):
        if self.ensayo:
            print(f"      [ensayo] movería {desde} -> {hasta}")
            return
        self.cliente.copy_object(
            Bucket=self.balde, Key=hasta, CopySource={"Bucket": self.balde, "Key": desde}
        )


def comprimir(datos: bytes) -> bytes:
    """Comprime el GeoJSON. Estas capas son texto y bajan entre 5 y 10 veces de tamaño."""
    buf = io.BytesIO()
    # mtime=0 para que el mismo contenido dé siempre el mismo archivo comprimido (si no, el
    # gzip mete la hora y dos archivos idénticos se verían distintos).
    with gzip.GzipFile(fileobj=buf, mode="wb", compresslevel=9, mtime=0) as z:
        z.write(datos)
    return buf.getvalue()


# --------------------------------------------------------------------------- robot

def recolectar(solo: list[str] | None = None, ensayo: bool = False) -> int:
    definicion = json.load(open(DEFINICION, encoding="utf-8"))
    capas = definicion["capas"]
    if solo:
        capas = [c for c in capas if c["slug"] in solo]
        if not capas:
            print(f"Ninguna capa coincide con {solo}. Slugs disponibles: "
                  f"{', '.join(c['slug'] for c in definicion['capas'])}")
            return 2

    almacen = Almacen(ensayo=ensayo)
    catalogo = almacen.leer_json(CLAVE_CATALOGO) or {"capas": {}}
    catalogo.setdefault("capas", {})
    hoy = datetime.now(CR).date().isoformat()

    sesion = requests.Session()
    nuevas = iguales = fallidas = 0

    for capa in capas:
        slug = capa["slug"]
        print(f"\n== {capa['nombre']} ({slug})")
        ficha = catalogo["capas"].setdefault(slug, {
            "nombre": capa["nombre"], "capas_json": capa.get("capas_json"),
            "origen": capa["origen"], "typeName": capa.get("typeName"),
            "vigente": None, "historial": [], "revisiones": [],
        })
        ficha["nombre"] = capa["nombre"]
        ficha["capas_json"] = capa.get("capas_json")
        ficha["origen"] = capa["origen"]

        def anotar(resultado: str, detalle: str = ""):
            ficha["revisiones"].insert(0, {"fecha": hoy, "resultado": resultado, **({"detalle": detalle} if detalle else {})})
            del ficha["revisiones"][MAX_REVISIONES:]

        try:
            elementos = descargar_wfs(sesion, capa, registrar=print)
        except Exception as e:  # noqa: BLE001
            # Un servidor caído no debe borrar ni tocar lo que ya tenemos guardado.
            print(f"   FALLÓ: {e}")
            print("   se deja la versión vigente como está")
            anotar("falló el origen", str(e)[:200])
            fallidas += 1
            continue

        if not elementos:
            print("   el servicio contestó, pero sin ningún elemento: se deja lo que hay")
            anotar("sin elementos")
            fallidas += 1
            continue

        crudo = canonizar(elementos)
        h = huella(crudo)
        vigente = ficha.get("vigente")

        if vigente and vigente.get("huella") == h:
            print(f"   sin cambios ({len(elementos):,} elementos, misma huella que "
                  f"{vigente.get('fecha')})")
            anotar("sin cambios")
            iguales += 1
            continue

        comprimido = comprimir(crudo)
        clave_actual = f"nacional/{slug}/actual.geojson.gz"

        # La que estaba vigente se va al historial ANTES de que la nueva la pise. Se copia,
        # no se mueve: si algo falla a media subida, la vigente sigue en su lugar.
        if vigente:
            # Si ya hay una versión archivada con esa misma fecha (pasa si el robot corre a
            # mano el mismo día que encontró un cambio), se le agrega un sufijo en vez de
            # pisarla: el historial solo crece, nunca se sobrescribe.
            fechados = {h.get("fecha_archivo", h["fecha"]) for h in ficha["historial"]}
            etiqueta, n = vigente["fecha"], 1
            while etiqueta in fechados:
                n += 1
                etiqueta = f"{vigente['fecha']}-{n}"
            clave_hist = f"nacional/{slug}/historial/{etiqueta}.geojson.gz"
            almacen.copiar(clave_actual, clave_hist)
            ficha["historial"].insert(0, {**vigente, "clave": clave_hist, "fecha_archivo": etiqueta})
            print(f"   la versión del {vigente['fecha']} pasa al historial")

        almacen.guardar_bytes(clave_actual, comprimido, "application/geo+json")
        ficha["vigente"] = {
            "fecha": hoy, "huella": h, "elementos": len(elementos),
            "bytes": len(crudo), "bytes_comprimido": len(comprimido), "clave": clave_actual,
        }
        anotar("versión nueva", f"{len(elementos):,} elementos")
        print(f"   VERSIÓN NUEVA: {len(elementos):,} elementos, "
              f"{len(comprimido)/1e6:.1f} MB comprimidos")
        nuevas += 1

    catalogo["generado"] = datetime.now(CR).isoformat(timespec="seconds")
    catalogo["revisado"] = hoy
    almacen.guardar_bytes(
        CLAVE_CATALOGO,
        json.dumps(catalogo, ensure_ascii=False, indent=1).encode("utf-8"),
        "application/json",
    )

    print(f"\n---\nVersiones nuevas: {nuevas} | sin cambios: {iguales} | fallaron: {fallidas}")
    if fallidas and not nuevas and not iguales:
        print("Ninguna capa se pudo revisar. Lo más probable es que los servidores del "
              "gobierno estén caídos; se reintenta el mes que viene (o a mano).")
        return 1
    return 0


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--ensayo", action="store_true",
                   help="descarga y compara, pero no escribe nada en el almacén")
    p.add_argument("--capa", action="append", dest="solo", metavar="SLUG",
                   help="recolectar solo esta capa (se puede repetir)")
    args = p.parse_args()
    return recolectar(solo=args.solo, ensayo=args.ensayo)


if __name__ == "__main__":
    sys.exit(main())
