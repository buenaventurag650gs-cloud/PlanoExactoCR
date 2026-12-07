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
};

const ESCALA = [
  { max: 0, color: "#cfe3dc" },
  { max: 2000, color: "#9ecbb8" },
  { max: 8000, color: "#5fa98a" },
  { max: 20000, color: "#2f7a5c" },
  { max: Infinity, color: "#15503a" },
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

  const filasPorCanton = {};
  for (const fila of indicadorZona.filas) {
    filasPorCanton[fila.codigo_zona] ??= {};
    filasPorCanton[fila.codigo_zona][fila.indicador] = fila;
  }

  const mapa = L.map("mapa", { zoomControl: true }).setView([9.7, -84.1], 8);
  L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    { attribution: "© Esri", maxZoom: 16, maxNativeZoom: 16 }
  ).addTo(mapa);

  let indicadorActivo = "intencion_construccion";
  let capa;

  function valorMaximo(indicador) {
    const valores = Object.values(filasPorCanton)
      .map((f) => f[indicador]?.valor)
      .filter((v) => typeof v === "number");
    return valores.length ? Math.max(...valores) : 1;
  }

  function estiloPara(feature) {
    const fila = filasPorCanton[feature.properties.c]?.[indicadorActivo];
    return {
      fillColor: colorPara(fila?.valor, valorMaximo(indicadorActivo)),
      weight: 1,
      color: "#ffffff",
      fillOpacity: 0.85,
    };
  }

  function popupPara(feature) {
    const fila = filasPorCanton[feature.properties.c]?.[indicadorActivo];
    const etiqueta = ETIQUETAS[indicadorActivo];
    if (!fila || fila.estado === "pendiente") {
      return `<div class="popup"><b>${feature.properties.k}</b><div class="sin-datos">${etiqueta.nombre}: sin dato todavía</div></div>`;
    }
    return `<div class="popup">
      <b>${feature.properties.k}</b>
      <div>${etiqueta.nombre}: ${formatoValor(fila.valor, indicadorActivo)}</div>
      <div class="cobertura">cobertura: ${fila.cobertura} · ${fila.periodo}</div>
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

  dibujar();

  const selector = document.getElementById("indicador");
  selector.addEventListener("change", () => {
    indicadorActivo = selector.value;
    document.getElementById("detalle-indicador").textContent = ETIQUETAS[indicadorActivo].detalle;
    dibujar();
  });

  const leyenda = L.control({ position: "bottomleft" });
  leyenda.onAdd = () => {
    const div = L.DomUtil.create("div", "leyenda");
    div.innerHTML = `<strong>Intensidad</strong>
      <span class="franja" style="background:${ESCALA[0].color}"></span>baja
      <span class="franja" style="background:${ESCALA[ESCALA.length - 1].color}"></span>alta
      <br><span class="franja" style="background:var(--sin-datos)"></span>sin dato`;
    return div;
  };
  leyenda.addTo(mapa);
}

cargar().catch((err) => {
  document.getElementById("mapa").innerHTML =
    `<p style="padding:24px">No se pudo cargar el mapa: ${err.message}</p>`;
});
