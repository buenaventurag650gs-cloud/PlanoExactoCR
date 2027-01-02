#!/bin/bash
# Reintenta una bajada troceada por municipalidad (páginas 17/18) relanzando el
# proceso cada vez que el navegador headless se cae, en vez de un solo proceso
# largo. Con --carpeta fija, cada reintento ve lo que el anterior ya bajó.
# Generaliza a _reintentar_egresos.sh (que queda para no romper nada que ya lo
# invoque) a cualquier página/slug troceados, para poder usarlo también con la
# página 17 (ingresos_por_cuenta).
#
# Uso: ./scripts/_reintentar_troceado.sh <pagina> <slug> <carpeta> <anio> <segundos_totales>
# Ejemplo: ./scripts/_reintentar_troceado.sh 17 ingresos_por_cuenta ingresos_backfill 2026 550
set -u
PAGINA="$1"
SLUG="$2"
CARPETA="$3"
ANIO="$4"
LIMITE_S="${5:-550}"
INICIO=$(date +%s)

while true; do
  AHORA=$(date +%s)
  TRANSCURRIDO=$((AHORA - INICIO))
  if [ "$TRANSCURRIDO" -ge "$LIMITE_S" ]; then
    echo "TIEMPO AGOTADO para esta corrida (${TRANSCURRIDO}s)"
    break
  fi
  N=$(ls radar/datos/sipp/bajadas/"$CARPETA"/"${SLUG}"_"${ANIO}"_*.csv 2>/dev/null | wc -l)
  if [ "$N" -ge 84 ]; then
    echo "LISTO: 84/84 para $ANIO"
    break
  fi
  echo "--- intento ($N/84 hasta ahora, ${TRANSCURRIDO}s transcurridos) ---"
  timeout 90 python3 scripts/radar_sipp.py --paginas "$PAGINA" --desde-anio "$ANIO" --hasta-anio "$ANIO" --carpeta "$CARPETA" 2>&1 \
    | grep -Ev "dbus|crashpad|cpufreq|V8 Proxy|^\[pid|^<launch|Browser logs:|^$"
  pkill -9 -f "remote-debugging-pipe" 2>/dev/null
done

N=$(ls radar/datos/sipp/bajadas/"$CARPETA"/"${SLUG}"_"${ANIO}"_*.csv 2>/dev/null | wc -l)
echo "FINAL: $N/84 para $ANIO"
