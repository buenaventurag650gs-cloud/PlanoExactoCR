#!/bin/bash
# Reintenta la bajada de egresos_por_cuenta (página 18, troceada por municipalidad)
# relanzando el proceso cada vez que el navegador headless se cae, en vez de un solo
# proceso largo. Con --carpeta fija, cada reintento ve lo que el anterior ya bajó.
#
# Uso: ./scripts/_reintentar_egresos.sh <anio> <segundos_totales>
set -u
ANIO="$1"
LIMITE_S="${2:-550}"
CARPETA="egresos_backfill"
INICIO=$(date +%s)

while true; do
  AHORA=$(date +%s)
  TRANSCURRIDO=$((AHORA - INICIO))
  if [ "$TRANSCURRIDO" -ge "$LIMITE_S" ]; then
    echo "TIEMPO AGOTADO para esta corrida (${TRANSCURRIDO}s)"
    break
  fi
  N=$(ls radar/datos/sipp/bajadas/"$CARPETA"/egresos_por_cuenta_"${ANIO}"_*.csv 2>/dev/null | wc -l)
  if [ "$N" -ge 84 ]; then
    echo "LISTO: 84/84 para $ANIO"
    break
  fi
  echo "--- intento ($N/84 hasta ahora, ${TRANSCURRIDO}s transcurridos) ---"
  timeout 90 python3 scripts/radar_sipp.py --paginas 18 --desde-anio "$ANIO" --hasta-anio "$ANIO" --carpeta "$CARPETA" 2>&1 \
    | grep -Ev "dbus|crashpad|cpufreq|V8 Proxy|^\[pid|^<launch|Browser logs:|^$"
  pkill -9 -f "remote-debugging-pipe" 2>/dev/null
done

N=$(ls radar/datos/sipp/bajadas/"$CARPETA"/egresos_por_cuenta_"${ANIO}"_*.csv 2>/dev/null | wc -l)
echo "FINAL: $N/84 para $ANIO"
