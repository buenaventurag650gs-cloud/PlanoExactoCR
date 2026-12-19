// OBSERVA — mapa coroplético de los 84 cantones por indicador.
// Base cantonal: se reutiliza el mismo data/cantones.geojson que ya sirve planoexactocr.com
// y que lee muni/app.js — no se duplica. Indicadores propios: observa/datos/indicador_zona.json.

const ETIQUETAS = {
  intencion_construccion: {
    nombre: "Intención de construcción",
    unidad: "m²/año",
    detalle: "m² que el CFIA registra en trámite de construcción por cantón (dato preliminar: aún no cruzado con obras aprobadas del INEC).",
  },
  fuga_constructiva: {
    nombre: "Fuga constructiva",
    unidad: "m²/trimestre",
    detalle: "m² CFIA (intención) menos m² INEC (obras aprobadas). Positivo = construcción sin licencia.",
  },
  costo_m2_construccion: {
    nombre: "Costo de construcción",
    unidad: "₡/m²",
    detalle: "Valor de construcción declarado entre área edificada (INEC), por cantón.",
  },
  valor_terreno_mercado: {
    nombre: "Valor de terreno (mercado)",
    unidad: "US$/m²",
    detalle: "Mediana de referencias de valor de terreno del ONT, por cantón y año. Histórico real pero discontinuo: solo 2007-2009 y 2015-2022.",
  },
};

// Escala de intensidad: se arma con el acento de la app (--a-l de familia.css), de casi papel a casi tinta.
// Así el mapa cambia de color con el acento y no queda ningún verde fijo en el código.
function hexARgb(h) { h = h.replace("#", ""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); }
function mezcla(a, b, t) { // t = parte de a
  const A = hexARgb(a), B = hexARgb(b);
  return "#" + A.map((v, i) => Math.round(v * t + B[i] * (1 - t)).toString(16).padStart(2, "0")).join("");
}
function leerToken(nombre, defecto) {
  return getComputedStyle(document.documentElement).getPropertyValue(nombre).trim() || defecto;
}
const ACENTO = leerToken("--a-l", "#8177C9");
const ESCALA = [
  { max: 0, color: mezcla(ACENTO, "#FFFFFF", 0.25) },
  { max: 2000, color: mezcla(ACENTO, "#FFFFFF", 0.45) },
  { max: 8000, color: mezcla(ACENTO, "#FFFFFF", 0.75) },
  { max: 20000, color: ACENTO },
  { max: Infinity, color: mezcla(ACENTO, "#0B1210", 0.62) },
];

function colorPara(valor, maxEscala) {
  if (valor === null || valor === undefined) return getComputedStyle(document.documentElement).getPropertyValue("--sin-datos").trim();
  const fraccion = maxEscala > 0 ? Math.max(0, Math.min(1, valor / maxEscala)) : 0;
  const paso = Math.min(ESCALA.length - 1, Math.floor(fraccion * (ESCALA.length - 1)));
  return ESCALA[paso].color;
}

function formatoValor(valor, indicador) {
  if (valor === null || valor === undefined) return "sin dato";
  const unidad = ETIQUETAS[indicador].unidad;
  return `${valor.toLocaleString("es-CR")} ${unidad}`;
}

async function cargar() {
  const [geo, indicadorZona] = await Promise.all([
    fetch("https://planoexactocr.com/data/cantones.geojson").then((r) => r.json()),
    fetch("datos/indicador_zona.json").then((r) => r.json()),
  ]);

  // filasPorCanton[codigo][indicador][periodo] = fila -- cada indicador trae sus
  // propios periodos (el CFIA cubre 2014-2026, el ONT solo 2007-2009 y 2015-2022),
  // así que no se puede indexar solo por indicador o se pisan los periodos entre sí.
  const filasPorCanton = {};
  const periodosPorIndicador = {}; // indicador -> [periodo, ...] ordenados cronologicamente
  const coberturaPorIndicador = {}; // indicador -> { periodo: cantidad de cantones con dato }
  for (const fila of indicadorZona.filas) {
    filasPorCanton[fila.codigo_zona] ??= {};
    filasPorCanton[fila.codigo_zona][fila.indicador] ??= {};
    filasPorCanton[fila.codigo_zona][fila.indicador][fila.periodo] = fila;

    if (fila.estado === "calculado") {
      periodosPorIndicador[fila.indicador] ??= new Set();
      periodosPorIndicador[fila.indicador].add(fila.periodo);
      coberturaPorIndicador[fila.indicador] ??= {};
      coberturaPorIndicador[fila.indicador][fila.periodo] = (coberturaPorIndicador[fila.indicador][fila.periodo] ?? 0) + 1;
    }
  }
  for (const indicador of Object.keys(periodosPorIndicador)) {
    periodosPorIndicador[indicador] = [...periodosPorIndicador[indicador]].sort();
  }

  // Periodo por defecto: el de mejor cobertura, no el mas reciente -- en
  // valor_terreno_mercado el ultimo año (2022) tiene menos cantones con dato
  // que años anteriores, y abrir ahi seria lo menos informativo.
  function periodoPorDefecto(indicador) {
    const cobertura = coberturaPorIndicador[indicador] ?? {};
    const periodos = periodosPorIndicador[indicador] ?? [];
    // >= en vez de > : entre dos periodos con la misma cobertura maxima, se
    // queda con el mas reciente (periodos ya viene en orden cronologico).
    return periodos.reduce((mejor, p) => (cobertura[p] >= (cobertura[mejor] ?? -1) ? p : mejor), periodos[0]);
  }

  const mapa = L.map("mapa", { zoomControl: true }).setView([9.7, -84.1], 8);
  L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    { attribution: "© Esri", maxZoom: 16, maxNativeZoom: 16 }
  ).addTo(mapa);

  let indicadorActivo = "intencion_construccion";
  let periodoActivo = periodoPorDefecto(indicadorActivo);
  let capa;

  function valorMaximo(indicador, periodo) {
    const valores = Object.values(filasPorCanton)
      .map((f) => f[indicador]?.[periodo]?.valor)
      .filter((v) => typeof v === "number");
    return valores.length ? Math.max(...valores) : 1;
  }

  function estiloPara(feature) {
    const fila = filasPorCanton[feature.properties.c]?.[indicadorActivo]?.[periodoActivo];
    return {
      fillColor: colorPara(fila?.valor, valorMaximo(indicadorActivo, periodoActivo)),
      weight: 1,
      color: "#FCFBF8", // borde claro fijo: la base del mapa (Esri gris claro) es clara también en modo oscuro
      fillOpacity: 0.85,
    };
  }

  function popupPara(feature) {
    const fila = filasPorCanton[feature.properties.c]?.[indicadorActivo]?.[periodoActivo];
    const etiqueta = ETIQUETAS[indicadorActivo];
    if (!fila || fila.estado === "pendiente") {
      return `<div class="popup"><b>${feature.properties.k}</b><div class="sin-datos">${etiqueta.nombre} (${periodoActivo}): sin dato todavía</div></div>`;
    }
    return `<div class="popup">
      <b>${feature.properties.k}</b>
      <div>${etiqueta.nombre}: ${formatoValor(fila.valor, indicadorActivo)}</div>
      <div class="cobertura">periodo: ${fila.periodo}</div>
      <div class="fuente">${fila.fuente ?? ""}${fila.fecha_captura ? " · capturado " + fila.fecha_captura : ""}</div>
    </div>`;
  }

  function dibujar() {
    if (capa) mapa.removeLayer(capa);
    capa = L.geoJSON(geo, {
      style: estiloPara,
      onEachFeature: (feature, layer) => layer.bindPopup(popupPara(feature)),
    }).addTo(mapa);
  }

  function repoblarPeriodos() {
    const selectorPeriodo = document.getElementById("periodo");
    const periodos = periodosPorIndicador[indicadorActivo] ?? [];
    selectorPeriodo.innerHTML = periodos
      .map((p) => `<option value="${p}">${p}</option>`)
      .join("");
    periodoActivo = periodoPorDefecto(indicadorActivo);
    selectorPeriodo.value = periodoActivo ?? "";
    selectorPeriodo.disabled = periodos.length <= 1;
  }

  repoblarPeriodos();
  dibujar();

  const selector = document.getElementById("indicador");
  selector.addEventListener("change", () => {
    indicadorActivo = selector.value;
    document.getElementById("detalle-indicador").textContent = ETIQUETAS[indicadorActivo].detalle;
    repoblarPeriodos();
    dibujar();
  });

  document.getElementById("periodo").addEventListener("change", (e) => {
    periodoActivo = e.target.value;
    dibujar();
  });

  const leyenda = L.control({ position: "bottomleft" });
  leyenda.onAdd = () => {
    const div = L.DomUtil.create("div", "leyenda");
    div.innerHTML = `<strong>Intensidad</strong>
      <span class="cuadro" style="background:${ESCALA[0].color}"></span>baja
      <span class="cuadro" style="background:${ESCALA[ESCALA.length - 1].color}"></span>alta
      <br><span class="cuadro" style="background:var(--sin-datos)"></span>sin dato`;
    return div;
  };
  leyenda.addTo(mapa);
}

cargar().catch((err) => {
  document.getElementById("mapa").innerHTML =
    `<p style="padding:24px">No se pudo cargar el mapa: ${err.message}</p>`;
});
