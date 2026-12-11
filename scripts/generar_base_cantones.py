#!/usr/bin/env python3
"""Genera data/base/cantones.json — la "cédula del cantón" compartida.

Por qué existe: cada institución identifica el cantón a su manera. ARESEP lo escribe con el
nombre en mayúsculas ("SANTA CRUZ"), el MOPT usa el código de la División Territorial
Administrativa ("503"), LANAMME lo escribe con tildes y mayúscula inicial, y varias capas del
SNIT no traen cantón del todo. Para no resolver eso de nuevo en cada app (atlas, calibrador,
escucha), se resuelve una sola vez acá: un archivo con las cuatro formas de nombrar cada
cantón, y cada fuente declara después cuál de ellas consume.

Entrada: data/cantones.geojson (84 cantones, con código DTA en "c" y nombre en "k").
Salida:  data/base/cantones.json

Correr con:  python3 scripts/generar_base_cantones.py
"""
import json
import unicodedata
from datetime import date
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ENTRADA = RAIZ / "data" / "cantones.geojson"
SALIDA = RAIZ / "data" / "base" / "cantones.json"

# Primer dígito del código DTA = provincia. Es estable desde que existe la DTA.
PROVINCIAS = {1: "San José", 2: "Alajuela", 3: "Cartago", 4: "Heredia",
              5: "Guanacaste", 6: "Puntarenas", 7: "Limón"}


def clave(s: str) -> str:
    """Mayúsculas, sin tildes y sin espacios de más: la forma con la que se comparan nombres
    venidos de servicios distintos sin que una tilde rompa la coincidencia."""
    s = unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode()
    return " ".join(s.upper().split())


def main() -> None:
    geo = json.loads(ENTRADA.read_text(encoding="utf-8"))
    cantones = []
    for f in geo["features"]:
        p = f["properties"]
        cod = str(p["c"])
        nombre = p["k"]
        prov_cod = int(cod[0])
        cantones.append({
            "cod": cod,                      # código DTA, el que usa el MOPT: "503"
            "nombre": nombre,                # como se escribe: "Santa Cruz"
            "clave": clave(nombre),          # para comparar: "SANTA CRUZ"
            "prov": PROVINCIAS[prov_cod],
            "provCod": str(prov_cod),
            "alias": [],                     # otras formas en que una fuente puntual lo nombre
        })
    cantones.sort(key=lambda c: c["cod"])

    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    SALIDA.write_text(json.dumps({
        "version": 1,
        "generado": date.today().isoformat(),
        "nota": ("Cédula de los 84 cantones de Costa Rica: código DTA, nombre, provincia y "
                 "clave normalizada para comparar nombres entre servicios. Generado por "
                 "scripts/generar_base_cantones.py a partir de data/cantones.geojson. "
                 "Lo consumen el atlas, el calibrador de planes reguladores y escucha."),
        "cantones": cantones,
    }, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(cantones)} cantones → {SALIDA.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
