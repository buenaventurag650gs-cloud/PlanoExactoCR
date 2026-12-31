#!/usr/bin/env python3
"""
Integra a datos/costeros.json el inventario real de planes reguladores costeros que
publica el ICT, leído del DOM de su página de Zona Marítimo Terrestre el 2026-12-31.

La página usa pares de ids: #rlta-<slug> es la pestaña (el nombre del sector) y
#rlta-panel-<slug> es su contenido (los archivos). Por eso un barrido de texto plano
no logra asociar archivo con sector: hay que emparejar por esos ids.

Este script NO borra lo que ya estaba. Fusiona por nombre y conserva las notas,
vigencias y hallazgos previos (sobre todo los que vinieron del SINALEVI).
"""
import json
import re
import unicodedata
from pathlib import Path

RUTA = Path(__file__).resolve().parent.parent / "datos" / "costeros.json"
LEIDO = "2026-12-31"

# ---------------------------------------------------------------- datos del ICT
# {CANTON: {sector: [documentos]}}
ICT = {
 "CARRILLO": {
   "Cantón de Carrillo (lámina total)": ["Plan Regulador Carrillo Total Gaceta", "Plan Regulador Carrillo Total Lámina"],
   "Playa Hermosa - El Coco - Bahía Azul": ["PRI Playa Hermosa El Coco Bahía Azul Documento",
                                            "PRI Playa Hermosa El Coco Bahía Azul Lámina",
                                            "PRI Playa Hermosa El Coco Bahía Azul Gaceta"],
   "Playa Rueda hasta las Playitas": ["Punta Rueda hasta las playitas"],
 },
 "HOJANCHA": {
   "Puerto Carrillo": ["Actualizacion Puerto Carrillo", "Reglamento Plan Parcial Puerto Carrillo"],
   "Punta Islita (acantilado no turístico)": ["Punta Islita (acantilado no turístico)"],
   "Punta Roble y Punta Islita": ["Punta Roble y Punta Islita"],
 },
 "LA CRUZ": {
   "PRI Acantilados al Norte de Playa Jobo - Punta Manzanillo": ["PRI El Jobo - Manzanillo Documento",
                                                                 "PRI El Jobo - Manzanillo Lámina",
                                                                 "PRI El Jobo - Manzanillo Gaceta"],
   "Playa Copal y Playa Papaturro (parcial)": ["Playa Copal y Playa Papaturro Parcial"],
   "Playa Coyotera": ["Playa Coyotera"],
   "Playa Cuajiniquil": ["Playa Cuajiniquil"],
   "Puerto Soley": ["Puerto Soley"],
   "Punta Castilla": ["Punta Castilla"],
   "Punta y Playa Zacate": ["Punta y Playa Zacate"],
 },
 "NANDAYURE": {
   "Playa Corozalito (sector no turístico)": ["Playa Corozalito No Turístico"],
   "Playa Coyote": ["San Miguel Coyote"],
   "Islita (actualización)": ["Playa Islita Actualización"],
   "Playa San Miguel (actualización)": ["San Miguel Coyote - Actualización Mojones"],
   "Puerto Coyote": ["Puerto Coyote"],
 },
 "NICOYA": {
   "Playa Sámara": ["Playa Sámara Lámina 1-8", "Playa Sámara Lámina 9-13",
                    "Playa Sámara Lámina 14-19", "Playa Sámara Lámina 19-24"],
   "Playa Sámara (modificación parcial)": ["Playa Samara Modificación"],
 },
 "SANTA CRUZ": {
   "Avellanas – Junquillal": ["ALCA214 05 09 2017 Publicación Gaceta PRI Avellanas Junquillal",
                              "ATLAS PRI Avellanas Junquillal 2017",
                              "Lámina Muni Avellanas Junquillal 2017",
                              "Plan Regulador Integral Avellanas Junquillal 2017"],
   "Playa Azul": ["PR Playa Azul (dos archivos con el mismo nombre)"],
   "Playa Brasilito": ["Playa Brasilito"],
   "Playa Conchal": ["Playa Conchal"],
   "Playa Honda y Roble (modificación)": ["Playa Honda y Modificación Roble"],
   "Playa Nombre de Jesús y Zapotillal": ["Playa Nombre de Jesús y Zapotillal"],
   "Playa Penca": ["Playa Penca"],
   "Playa Pitahaya-Cóncavas": ["Playa Pitahaya - Concavas"],
   "Playa Pleito": ["Playa Pleito"],
   "Playa Potrero": ["Playa Potrero Segmento"],
   "Playa Prieta": ["Playa Prieta"],
   "Playa Real y Roble": ["Playa Real y Roble",
                          "Playa Real y Roble cambio uso suelo mojones 1 y 50a",
                          "Playa Real y Roble mojones 4 y 5"],
   "Playa San Juanillo": ["Playa San Juanillo"],
   "Playa Tamarindo": ["Playa Tamarindo"],
   "Playa Lagarto": ["Playa Lagarto"],
   "Playa Cementerio y extremo sur de Frijolar": ["Playa Cementerio y Extremo sur de Frijolar"],
   "Ampliación Playa Tamarindo": ["Gaceta N° 96 AMPLIACION PLAYA TAMARINDO", "Ampliación Playa Tamarindo"],
 },
 "POCOCI": {
   "Tortuguero": ["Tortuguero"],
 },
 "TALAMANCA": {
   "Talamanca (zonificación cantonal costera)": ["Publicación TALAMANCA ALCANCE 193 A LA GACETA 183",
                                                 "Mapa Zonificación Talamanca"],
 },
 "LIMON": {
   "Boca Río Estrella": ["Boca Rio Estrella"],
 },
 "QUEPOS": {
   "Playa Espadilla": ["Playa Espadilla"],
   "Matapalo – Barú": ["PRI Matapalo - Barú Documento", "PRI Matapalo - Barú Lámina", "PRI Matapalo - Barú Gaceta"],
 },
 "GARABITO": {
   "Playa Hermosa": ["Playa Hermosa Modificacion", "Playa Hermosa Modificación 1993"],
   "Playa Herradura": ["Playa Herradura"],
   "Punta Conejo": ["Esquema uso del suelo Punta Conejo"],
 },
 "GOLFITO": {
   "Bahía Pavón, sector Río Claro": ["Bahia Pavon Sector Rio Claro"],
   "Isla Grande": ["Isla Grande"],
   "Pavones": ["Pavones Quebrada Macho a Quebrada Higo", "Pavones Quebrada Mangle a Quebrada Higo",
               "Pavones Quebrada Salea a Quebrada Mangle", "Pavones a Puerto Pilón",
               "Pavones B y C Quebrada Macho y Quebrada Piña"],
   "Playa Delfín Cañaza": ["Playa Delfín Cañaza"],
   "Playa Platanares Puntarenitas": ["Playa Platanares Puntarenitas"],
   "Playa Sombrero": ["Playa Sombrero Parcial"],
   "Punta Zancudo": ["Punta Zancudo"],
   "Puerto Jiménez": ["Puerto Jimenez Parcial"],
   "Punta Banco": ["Punta Banco", "Reglamento Punta Banco"],
   "Playa Platanares": ["Playa Platanares Parcial"],
 },
 "OSA": {
   "Boca Coronado (sector no turístico)": ["Boca Coronado (No Turístico)"],
   "Playa Ballena": ["Playa Ballena"],
   "Las Caletas y Cocalito": ["Las Caletas y Cocalito", "Playa Las Caletas Parcial"],
   "Playa Colorada": ["Playa Colorada Parcial"],
   "Playa Dominical": ["Playa Dominical"],
   "Dominical": ["Dominical Ampliación", "Dominical Sector Sur", "Punta Dominical"],
   "Playa Piñuela": ["Playa Piñuela", "Playa Piñuela Ampliación"],
   "Puerto Nuevo": ["Puerto Nuevo (No turístico)"],
   "Punta Agujitas": ["Punta Agujitas (No Turístico)"],
   "Punta San José": ["Punta San José Actualización"],
   "Punta San Josecito": ["Punta San Josecito (Campanario)"],
   "Punta Ventanas": ["Punta Ventanas"],
   "Rocas de Amancio": ["Rocas de Amancio", "Rocas de Amancio – Sector Sur-Este"],
   "San Martín": ["San Martín Integral", "San Martín (No Turístico II Parte)", "San Martín I Etapa"],
 },
 "PARRITA": {
   "Isla Damas": ["Isla Damas Ampliación", "Isla Damas Cambio Uso del Suelo y Vialidad", "Isla Damas Noroeste"],
   "Isla Palo Seco (actualización)": ["Ampliacion en Isla Palo Seco", "Isla Palo Seco Actualizacion"],
   "Playa Bejuco": ["Playa Bejuco", "Playa Bejuco Notificación"],
   "Playa Esterillos (secciones)": ["Esterillos Oeste", "Esterillos Sector B", "Esterillos Sector C",
                                    "Esterillos Sector D", "Esterillos Sector E", "Esterillos Sector F"],
   "Playa Palma": ["Playa Palma"],
 },
 "PUNTARENAS": {
   "Isla Caballo": ["Isla Caballo Parcial 1", "Isla Caballo Parcial 2"],
   "Playa Blanquita": ["Playa Blanquita"],
   "Mal País": ["Mal País Usos del Suelo"],
   "Playa Carmen": ["Playa El Carmen", "El Carmen Sur - Este"],
   "Cocal del Peñón": ["Cocal del Peñón"],
   "El Peñón de Ario": ["El Peñón de Ario"],
   "Hermosa Sector Norte": ["Hermosa Sector Norte"],
   "Playa Manzanillo": ["Playa Manzanillo Parcial"],
   "Playa Santa Teresa": ["Playa Santa Teresa"],
   "Punta Barrigona (anexo)": ["Punta Barrigona y Quebrada Barrigona", "Anexo Punta Barrigona"],
   "Playa Tambor": ["Playa Tambor"],
   "Isla Cedros": ["Isla Cedros I Sector"],
   "Cabuya – Montezuma (distrito de Cóbano)": ["PRI Cabuya - Montezuma Documento",
                                               "PRI Cabuya - Montezuma Lámina",
                                               "PRI Cabuya - Montezuma Gaceta"],
   "Hermosa de Ario A": ["Hermosa de Ario A"],
 },
 "ESPARZA": {
   "Playa Tivives": ["Lámina PR Playa Tivives Gaceta", "Publicación en Gaceta N°114"],
 },
}

URL_ICT = "https://www.ict.go.cr/es/informacion-institucional/zona-maritimo-terrestre.html"


def clave(s):
    """Normaliza un nombre de sector para poder compararlo."""
    s = unicodedata.normalize("NFKD", s.lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"\b(playa|playas|punta|puerto|isla|pri|plan regulador|integral|sector|de|del|la|el|los|las|y)\b", " ", s)
    s = re.sub(r"[^a-z0-9]+", "", s)
    return s


def main():
    d = json.loads(RUTA.read_text(encoding="utf-8"))
    d["actualizado"] = LEIDO
    cant = d["cantones"]

    # el aviso viejo ya no aplica: ahora sí se leyeron los archivos de cada pestaña
    d.pop("avisoBarridoICT", None)
    d["comoSeLeyoElICT"] = (
        "El inventario de sectores y documentos se leyó del DOM de la página de ZMT del ICT el " + LEIDO + ". "
        "La página arma cada cantón con pares de identificadores: #rlta-<sector> es la pestaña con el nombre y "
        "#rlta-panel-<sector> es el contenido con los archivos. Por eso un barrido de texto plano NO logra asociar "
        "archivo con sector (los nombres salen primero y los paneles después, y todo queda pegado al último sector): "
        "hay que emparejar por esos identificadores. Queda anotado para no repetir el error. "
        "Script: scripts/merge_ict_costeros.py"
    )
    d["campos"]["documentosICT"] = ("Títulos de los archivos que el ICT publica para ese sector, tal como aparecen en su "
                                    "página. El ICT no publica SHP ni DWG: son PDF y láminas en imagen.")

    nuevos = fusionados = 0
    for canton, sectores in ICT.items():
        if canton not in cant:
            cant[canton] = {"cantonCod": None, "sectores": []}
        previos = cant[canton]["sectores"]
        indice = {clave(s["sector"]): s for s in previos}

        for nombre, docs in sectores.items():
            k = clave(nombre)
            tiene_gaceta = any("gaceta" in x.lower() for x in docs)
            if k in indice:                      # ya lo teníamos: se le suman los documentos
                s = indice[k]
                s["documentosICT"] = docs
                s["nombreICT"] = nombre
                s.pop("tambienEnICT", None)
                if s.get("estado") == "listado_sin_documento":
                    s["estado"] = "sin_confirmar"
                fusionados += 1
            else:                                 # sector nuevo
                previos.append({
                    "sector": nombre,
                    "integral": nombre.lower().startswith("pri") or "integral" in nombre.lower(),
                    "estado": "vigente_segun_ict" if tiene_gaceta else "sin_confirmar",
                    "gaceta": "El ICT publica la Gaceta de este sector; falta leerla para sacar número y fecha."
                              if tiene_gaceta else None,
                    "documentos": [{"titulo": "Ficha del sector en la página de ZMT del ICT", "url": URL_ICT}],
                    "documentosICT": docs,
                    "fuente": "ICT",
                    "nota": "Sector leído de la página de ZMT del ICT el " + LEIDO + "."
                            + (" El ICT publica su Gaceta, así que es un plan publicado, no una propuesta."
                               if tiene_gaceta else ""),
                })
                nuevos += 1

        # limpiar los placeholders que quedaron sin uso
        cant[canton]["sectores"] = [s for s in previos
                                    if s["sector"] != "Sin detalle de sector todavía"]

    # los que quedaron marcados como listado_sin_documento y el ICT no los confirmó
    for canton, v in cant.items():
        for s in v["sectores"]:
            if s.get("estado") == "listado_sin_documento":
                s["estado"] = "sin_confirmar"
                s["nota"] = (s.get("nota") or "") + (
                    " || Revisado el " + LEIDO + " contra el DOM del ICT: no se encontró archivo para este sector "
                    "con este nombre; puede estar bajo otro nombre en la lista del ICT.")

    d["campos"]["estado"] = (
        "vigente = se confirmó que rige. vigente_segun_ict = el ICT publica su Gaceta, o sea está publicado, "
        "pero todavía no se leyó la Gaceta para sacar número y fecha. propuesta = el ICT lo publica como propuesta. "
        "revisar_si_fue_derogado = hay un plan posterior que pudo haberlo sustituido. "
        "sin_confirmar = el ICT publica el documento pero su página no aclara si está vigente, y no se verificó por "
        "otra vía. Por defecto sin_confirmar: no se asume vigencia."
    )

    RUTA.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")

    tot = sum(len(v["sectores"]) for v in cant.values())
    con_doc = sum(1 for v in cant.values() for s in v["sectores"] if s.get("documentosICT"))
    print(f"sectores nuevos: {nuevos} | fusionados con los que ya teníamos: {fusionados}")
    print(f"TOTAL: {len(cant)} cantones, {tot} sectores, {con_doc} con documento del ICT")
    from collections import Counter
    print("por estado:", dict(Counter(s["estado"] for v in cant.values() for s in v["sectores"])))


if __name__ == "__main__":
    main()
