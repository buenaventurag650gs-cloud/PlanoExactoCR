# Solicitud de datos al INEC — pendiente de enviar

OBSERVA necesita, por cantón y periodo, lo que el INEC ya registra en su base de
"Estadísticas de la Construcción" (confirmado en su propio catálogo de microdatos:
las palabras clave del estudio incluyen Provincia, Cantón, Área y Valor por permiso).
No lo publican armado por cantón — solo por provincia en el Anuario — así que hay que
pedirlo directamente.

**A quién escribir** (Unidad de Estadísticas Económicas / Centro de Información, INEC):
- informacion@inec.go.cr (canal general de información)
- rocio.portilla@inec.go.cr (Centro de Información)
- ana.umana@inec.go.cr (coordinadora, Unidad Estadísticas Económicas — citada en prensa
  sobre estas mismas estadísticas)

**Borrador del correo** (copiar y enviar; ajustar remitente/firma):

---

Asunto: Solicitud de datos agregados — Estadísticas de la Construcción por cantón

Estimados,

Les escribo para solicitar un corte específico de las Estadísticas de la Construcción
que ya produce el INEC, agregado por cantón (no requerimos microdatos a nivel de
permiso individual, solo el agregado).

Para cada uno de los 84 cantones y por periodo (semestral o anual, el que tengan
disponible, de 2023 a la fecha), necesitamos:

1. Área total de construcciones y ampliaciones aprobadas (m²), igual a como se
   publica en el Cuadro 5.17 del Anuario Estadístico pero desagregado por cantón en
   vez de por provincia.
2. Valor total declarado de esas construcciones (en miles o millones de colones),
   igual a como se publica en el Cuadro 5.18 pero por cantón.

Es para un observatorio público y gratuito de actividad constructiva
(observa.planoexactocr.com), que cruza este dato con la intención de construcción que
publica el CFIA. Con gusto citamos al INEC como fuente en cada cifra que publiquemos,
con su fecha de corte.

¿Nos podrían indicar si este corte ya existe en algún informe interno, o si hay que
tramitarlo como solicitud formal de información estadística? Quedamos atentos al
procedimiento y a cualquier costo asociado.

Muchas gracias,
[nombre] — PlanoExactoCR

---

**Qué hacer con la respuesta:** cuando llegue el archivo (Excel o CSV), pasarlo a
`observa/datos/fuentes/inec_obras_cantonal.csv` con las columnas
`codigo_canton,canton,periodo,valor_colones,area_m2,m2_aprobados` (ver LEEME.md) y
correr `scripts/build_indicador_zona.py`. Ahí sí los dos indicadores empiezan a
calcularse de verdad, en vez de quedar en "pendiente".
