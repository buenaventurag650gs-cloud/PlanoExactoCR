"""Genera pulso/datos/base/cantones-basico.json a partir de data/base/cantones.json.

PULSO se despliega como un Worker aparte (ver pulso/wrangler.toml: [assets]
directory = "."), así que NO puede leer data/base/cantones.json del resto del
repo en producción -- solo lo que vive dentro de pulso/. Este script copia de
esa fuente única (data/base/cantones.json) los únicos campos que el export al
esquema MOPT necesita (código, nombre, provincia, código de provincia),
dejando fuera bbox/alias/clave para que el archivo sea chiquito.

Volver a correr este script cada vez que data/base/cantones.json cambie.
"""
import json

SRC = "data/base/cantones.json"
DEST = "pulso/datos/base/cantones-basico.json"

with open(SRC, encoding="utf-8") as f:
    fuente = json.load(f)

basico = [
    {"cod": c["cod"], "nombre": c["nombre"], "prov": c["prov"], "provCod": c["provCod"]}
    for c in fuente["cantones"]
]

with open(DEST, "w", encoding="utf-8") as f:
    json.dump(basico, f, ensure_ascii=False, indent=2)
    f.write("\n")

print(f"Escritos {len(basico)} cantones en {DEST}")
