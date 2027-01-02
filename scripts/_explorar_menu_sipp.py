# Dump de referencia del menú lateral completo del SIPP (cgrweb.cgr.go.cr), para
# confirmar que no hay páginas/reportes nuevos aparte de los ya catalogados en
# PAGINAS (scripts/radar_sipp.py). Se invoca una sola vez por _continuar_ingresos.sh,
# apenas el sitio vuelve a responder tras haber estado caído. Uso directo:
#   python3 scripts/_explorar_menu_sipp.py
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from radar_sipp import abrir_navegador, URL_INICIO, TIEMPO_LIMITE_MS  # noqa: E402

pw, nav = abrir_navegador()
ctx = nav.new_context()
pagina = ctx.new_page()
pagina.goto(URL_INICIO, timeout=TIEMPO_LIMITE_MS, wait_until="domcontentloaded")
pagina.get_by_role("treeitem", name="Planificación", exact=True).first.wait_for(
    state="visible", timeout=TIEMPO_LIMITE_MS
)

# Dump de todo el árbol de menú: todos los treeitem visibles, con su nivel de indentación (aria-level).
items = pagina.get_by_role("treeitem").all()
print(f"TOTAL treeitems visibles: {len(items)}")
for it in items:
    try:
        nombre = it.inner_text().strip().replace("\n", " | ")
        nivel = it.get_attribute("aria-level")
        expandido = it.get_attribute("aria-expanded")
        print(f"[nivel={nivel} expandido={expandido}] {nombre}")
    except Exception as e:
        print("ERR", e)

# Ahora expandir todos los nodos colapsados (aria-expanded=false) y volver a listar, una pasada.
for it in items:
    try:
        if it.get_attribute("aria-expanded") == "false":
            it.click()
            pagina.wait_for_timeout(200)
    except Exception:
        pass

pagina.wait_for_timeout(1000)
items2 = pagina.get_by_role("treeitem").all()
print(f"\nTOTAL treeitems tras expandir: {len(items2)}")
for it in items2:
    try:
        nombre = it.inner_text().strip().replace("\n", " | ")
        nivel = it.get_attribute("aria-level")
        print(f"[nivel={nivel}] {nombre}")
    except Exception as e:
        print("ERR", e)

ctx.close()
nav.close()
pw.stop()
