#!/bin/bash
# Sondea cgrweb.cgr.go.cr (el SIPP de la Contraloría) hasta que vuelva a responder
# con contenido real, o hasta agotar el tiempo dado. Salió necesario porque el
# sitio quedó sin responder (TCP conecta, pero la página APEX nunca llega) el
# 2027-01-02 en la mañana — probado desde el contenedor Y desde el Chrome del
# usuario, así que no era un bloqueo por IP, sino el sitio caído/en mantenimiento.
#
# Uso: ./scripts/_esperar_sipp.sh <segundos_totales> [segundos_entre_intentos]
# Sale con código 0 en cuanto responde, 1 si se agota el tiempo sin respuesta.
set -u
LIMITE_S="${1:-550}"
ESPERA_S="${2:-20}"
INICIO=$(date +%s)

while true; do
  AHORA=$(date +%s)
  TRANSCURRIDO=$((AHORA - INICIO))
  if [ "$TRANSCURRIDO" -ge "$LIMITE_S" ]; then
    echo "SIGUE CAIDO tras ${TRANSCURRIDO}s de sondeo"
    exit 1
  fi
  CODIGO=$(timeout 15 python3 -c "
import urllib.request
try:
    r = urllib.request.urlopen(urllib.request.Request(
        'https://cgrweb.cgr.go.cr/apex/f?p=150210',
        headers={'User-Agent': 'Mozilla/5.0'}), timeout=10)
    print(r.status)
except Exception as e:
    print('ERR')
" 2>/dev/null)
  if [ "$CODIGO" = "200" ]; then
    echo "RESPONDIO tras ${TRANSCURRIDO}s de sondeo (HTTP $CODIGO)"
    exit 0
  fi
  echo "... sigue sin responder (${TRANSCURRIDO}s transcurridos, último intento: ${CODIGO:-sin respuesta})"
  sleep "$ESPERA_S"
done
