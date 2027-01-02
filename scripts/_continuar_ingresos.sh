#!/bin/bash
# Orquestador de una sola llamada para retomar el trabajo en el SIPP apenas vuelva
# a responder: espera, confirma el menú de páginas disponibles (una sola vez,
# marcando radar/datos/sipp/.menu_confirmado) y sigue bajando ingresos_por_cuenta
# (página 17) año por año, 2026 hacia atrás hasta 2010, con la misma carpeta fija
# para que sea resumible entre llamadas. Pensado para invocarse repetidas veces
# (una por turno) hasta que termine, igual que se hizo con egresos.
#
# Uso: ./scripts/_continuar_ingresos.sh <segundos_totales_de_esta_llamada>
set -u
LIMITE_TOTAL="${1:-550}"
INICIO=$(date +%s)
CARPETA="ingresos_backfill"
MARCA="radar/datos/sipp/.menu_confirmado"

restante() {
  local ahora; ahora=$(date +%s)
  echo $((LIMITE_TOTAL - (ahora - INICIO)))
}

# 1) Esperar a que el SIPP responda, con lo que quede de tiempo.
R=$(restante)
if [ "$R" -le 20 ]; then
  echo "Sin tiempo para sondear esta vez."
  exit 1
fi
bash scripts/_esperar_sipp.sh "$R" 15
if [ $? -ne 0 ]; then
  echo "El SIPP sigue sin responder; nada más que hacer esta corrida."
  exit 1
fi

# 2) Confirmar el menú de páginas disponibles, una sola vez (se marca con un archivo).
if [ ! -f "$MARCA" ]; then
  echo "=== Confirmando el menú completo del SIPP (primera vez que responde) ==="
  timeout 110 python3 scripts/_explorar_menu_sipp.py 2>&1 \
    | grep -Ev "dbus|crashpad|cpufreq|V8 Proxy|^\[pid|^<launch|Browser logs:" \
    | tee radar/datos/sipp/_menu_dump.txt
  pkill -9 -f "remote-debugging-pipe" 2>/dev/null
  date > "$MARCA"
fi

# 3) Seguir bajando ingresos_por_cuenta, año más reciente primero, con lo que
#    quede de tiempo de esta llamada.
for ANIO in 2026 2025 2024 2023 2022 2021 2020 2019 2018 2017 2016 2015 2014 2013 2012 2011 2010; do
  R=$(restante)
  if [ "$R" -le 30 ]; then
    echo "Tiempo agotado para esta llamada (quedaba ${R}s)."
    break
  fi
  N=$(ls radar/datos/sipp/bajadas/"$CARPETA"/ingresos_por_cuenta_"${ANIO}"_*.csv 2>/dev/null | wc -l)
  if [ "$N" -ge 84 ]; then
    continue
  fi
  echo "=== Año $ANIO ($N/84 hasta ahora) — quedan ${R}s en esta llamada ==="
  bash scripts/_reintentar_troceado.sh 17 ingresos_por_cuenta "$CARPETA" "$ANIO" "$R"
done

echo "--- resumen por año ---"
for ANIO in 2010 2011 2012 2013 2014 2015 2016 2017 2018 2019 2020 2021 2022 2023 2024 2025 2026; do
  N=$(ls radar/datos/sipp/bajadas/"$CARPETA"/ingresos_por_cuenta_"${ANIO}"_*.csv 2>/dev/null | wc -l)
  echo "$ANIO: $N/84"
done
