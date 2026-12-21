// OBSERVA — mapa coroplético por indicador, en dos niveles territoriales.
// Geometría: se reutiliza la misma que ya sirve planoexactocr.com y que lee muni/app.js
// (cantones.geojson, distritos.geojson) — no se duplica.
// Indicadores propios: observa/datos/indicador_zona.json y indicador_distrito.json.

const ETIQUETAS = {
  intencion_construccion: {
    nombre: "Intención de construcción",
    unidad: "m²",
    detalle: "m² que el CFIA registra en trámite de construcción (dato preliminar: aún no cruzado con obras aprobadas del INEC).",
  },
  participacion_habitacional: {
    nombre: "Peso de la vivienda",
    unidad: "%",
    detalle: "Porcentaje del área registrada ante el CFIA que es vivienda. El resto es comercio, industria, bodegas, obra pública.",
  },
  vivienda_interes_social: {
    nombre: "Vivienda de interés social",
    unidad: "m²",
    detalle: "m² de casa de interés social registrados ante el CFIA. Se identifica por la subobra declarada, no por la exoneración (que también cubre escuelas, puentes y carreteras).",
  },
  participacion_obra_nueva: {
    nombre: "Obra nueva",
    unidad: "%",
    detalle: "Porcentaje del área que es obra nueva. Lo que falta para 100% es remodelación, ampliación y obra temporal.",
  },
  densificacion: {
    nombre: "Densificación",
    unidad: "pisos",
    detalle: "Pisos promedio por proyecto. Solo se publica donde al menos 5 proyectos traen el dato registrado.",
  },
  valor_terreno_mercado: {
    nombre: "Valor de terreno (mercado)",
    unidad: "US$/m²",
    detalle: "Mediana de referencias de valor de terreno del ONT. Histórico real pero discontinuo: solo 2007-2009 y 2015-2022. No está ajustado por calidad, así que no debe leerse como una serie de precios.",
  },
  fuga_constructiva: {
    nombre: "Fuga constructiva",
    unidad: "m²",
    detalle: "m² CFIA (intención) menos m² INEC (obras aprobadas). Positivo = construcción sin licencia.",
  },
  costo_m2_construccion: {
    nombre: "Costo de construcción",
    unidad: "₡/m²",
    detalle: "Valor de construcción declarado entre área edificada (INEC).",
  },
};

const NIVELES = {
  canton: {
    datos: "datos/indicador_zona.json",
    geo: "https://planoexactocr.com/data/cantones.geojson",
    nombre: (p) => p.k,
  },
  distrito: {
    datos: "datos/indicador_distrito.json",
    geo: "https://planoexactocr.com/data/distritos.geojson",
    nombre: (p) => `${p.d}, ${p.k}`,
  },
};

// Escala de intensidad: se arma con el acento de la app (--a-l de familia.css), de casi papel a casi tinta.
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
  mezcla(ACENTO, "#FFFFFF", 0.25),
  mezcla(ACENTO, "#FFFFFF", 0.45),
  mezcla(ACENTO, "#FFFFFF", 0.75),
  ACENTO,
  mezcla(ACENTO, "#0B1210", 0.62),
];

function colorPara(valor, maxEscala) {
  if (valor === null || valor === undefined) return leerToken("--sin-datos", "#eeeeee");
  const fraccion = maxEscala > 0 ? Math.max(0, Math.min(1, valor / maxEscala)) : 0;
  return ESCALA[Math.min(ESCALA.length - 1, Math.floor(fraccion * (ESCALA.length - 1)))];
}

function formatoValor(valor, indicador) {
  if (valor === null || valor === undefined) return "sin dato";
  const unidad = ETIQUETAS[indicador]?.unidad ?? "";
  return `${valor.toLocaleString("es-CR")} ${unidad}`;
}

// El JSON viene en formato compacto: cada fila es un arreglo y las columnas
// indicador, periodo y fuente son índices a los catálogos del propio archivo.
// Ver scripts/build_indicador_zona.py.
function decodificar(d) {
  // Las posiciones se leen del propio archivo, no se asumen.
  const col = Object.fromEntries(d.columnas.map((nombre, i) => [nombre, i]));
  const cI = col.indicador, cZ = col.codigo_zona, cP = col.periodo;
  const cV = col.valor, cC = col.cobertura, cF = col.fuente;
  const porZona = {};          // codigo -> indicador -> periodo -> {valor, cobertura, fuente}
  const periodos = {};         // indicador -> Set(periodo)
  const cobertura = {};        // indicador -> periodo -> cuántas zonas tienen dato

  for (const f of d.filas) {
    const indicador = d.claves_indicador[f[cI]];
    const codigo = f[cZ];
    const periodo = d.periodos[f[cP]];
    porZona[codigo] ??= {};
    porZona[codigo][indicador] ??= {};
    porZona[codigo][indicador][periodo] = {
      valor: f[cV], cobertura: f[cC], fuente: d.textos_fuente[f[cF]],
    };
    periodos[indicador] ??= new Set();
    periodos[indicador].add(periodo);
    cobertura[indicador] ??= {};
    cobertura[indicador][periodo] = (cobertura[indicador][periodo] ?? 0) + 1;
  }
  for (const k of Object.keys(periodos)) periodos[k] = [...periodos[k]].sort();
  return { porZona, periodos, cobertura, fechaCaptura: d.fecha_captura, indicadores: d.indicadores };
}

async function cargar() {
  const mapa = L.map("mapa", { zoomControl: true }).setView([9.7, -84.1], 8);
  L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    { attribution: "© Esri", maxZoom: 16, maxNativeZoom: 16 }
  ).addTo(mapa);

  const cache = {};
  async function nivelDatos(nivel) {
    if (!cache[nivel]) {
      const cfg = NIVELES[nivel];
      const [geo, crudo] = await Promise.all([
        fetch(cfg.geo).then((r) => r.json()),
        fetch(cfg.datos).then((r) => r.json()),
      ]);
      cache[nivel] = { geo, ...decodificar(crudo), nombre: cfg.nombre };
    }
    return cache[nivel];
  }

  let nivelActivo = "canton";
  let indicadorActivo = "intencion_construccion";
  let periodoActivo;
  let capa;
  let actual = await nivelDatos("canton");

  // Periodo por defecto: el de mejor cobertura, no el más reciente. En
  // valor_terreno_mercado el último año (2022) tiene menos zonas con dato que años
  // anteriores, y abrir ahí sería lo menos informativo. Con empate gana el más reciente.
  function periodoPorDefecto(indicador) {
    const cob = actual.cobertura[indicador] ?? {};
    const ps = actual.periodos[indicador] ?? [];
    return ps.reduce((mejor, p) => (cob[p] >= (cob[mejor] ?? -1) ? p : mejor), ps[0]);
  }

  function valorMaximo() {
    let max = 0;
    for (const porInd of Object.values(actual.porZona)) {
      const v = porInd[indicadorActivo]?.[periodoActivo]?.valor;
      if (typeof v === "number" && v > max) max = v;
    }
    return max || 1;
  }

  function filaDe(feature) {
    return actual.porZona[feature.properties.c]?.[indicadorActivo]?.[periodoActivo];
  }

  function dibujar() {
    const max = valorMaximo();
    if (capa) mapa.removeLayer(capa);
    capa = L.geoJSON(actual.geo, {
      style: (feature) => ({
        fillColor: colorPara(filaDe(feature)?.valor, max),
        weight: nivelActivo === "distrito" ? 0.5 : 1,
        color: "#FCFBF8", // borde claro fijo: la base Esri es clara también en modo oscuro
        fillOpacity: 0.85,
      }),
      onEachFeature: (feature, layer) => {
        const fila = filaDe(feature);
        const etiqueta = ETIQUETAS[indicadorActivo];
        const nombre = actual.nombre(feature.properties);
        if (!fila) {
          layer.bindPopup(`<div class="popup"><b>${nombre}</b>
            <div class="sin-datos">${etiqueta.nombre}${periodoActivo ? ` (${periodoActivo})` : ""}: sin dato</div></div>`);
          return;
        }
        layer.bindPopup(`<div class="popup">
          <b>${nombre}</b>
          <div>${etiqueta.nombre}: ${formatoValor(fila.valor, indicadorActivo)}</div>
          <div class="cobertura">periodo: ${periodoActivo}</div>
          <div class="fuente">${fila.fuente}${actual.fechaCaptura ? " · capturado " + actual.fechaCaptura : ""}</div>
        </div>`);
      },
    }).addTo(mapa);
  }

  function repoblarIndicadores() {
    const sel = document.getElementById("indicador");
    sel.innerHTML = Object.entries(ETIQUETAS).map(([clave, e]) => {
      const hay = (actual.periodos[clave] ?? []).length > 0;
      return `<option value="${clave}"${hay ? "" : " disabled"}>${e.nombre}${hay ? "" : " — sin datos"}</option>`;
    }).join("");
    if (!(actual.periodos[indicadorActivo] ?? []).length) {
      indicadorActivo = Object.keys(ETIQUETAS).find((k) => (actual.periodos[k] ?? []).length) ?? indicadorActivo;
    }
    sel.value = indicadorActivo;
    document.getElementById("detalle-indicador").textContent = ETIQUETAS[indicadorActivo].detalle;
  }

  function repoblarPeriodos() {
    const sel = document.getElementById("periodo");
    const ps = actual.periodos[indicadorActivo] ?? [];
    sel.innerHTML = ps.map((p) => `<option value="${p}">${p}</option>`).join("");
    periodoActivo = periodoPorDefecto(indicadorActivo);
    sel.value = periodoActivo ?? "";
    sel.disabled = ps.length <= 1;
  }

  function refrescar() {
    repoblarIndicadores();
    repoblarPeriodos();
    dibujar();
  }

  refrescar();

  document.getElementById("nivel").addEventListener("change", async (e) => {
    const sel = e.target;
    sel.disabled = true;
    try {
      nivelActivo = sel.value;
      actual = await nivelDatos(nivelActivo);
      refrescar();
    } finally {
      sel.disabled = false;
    }
  });

  document.getElementById("indicador").addEventListener("change", (e) => {
    indicadorActivo = e.target.value;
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
      <span class="cuadro" style="background:${ESCALA[0]}"></span>baja
      <span class="cuadro" style="background:${ESCALA[ESCALA.length - 1]}"></span>alta
      <br><span class="cuadro" style="background:var(--sin-datos)"></span>sin dato`;
    return div;
  };
  leyenda.addTo(mapa);
}

cargar().catch((err) => {
  document.getElementById("mapa").innerHTML =
    `<p style="padding:24px">No se pudo cargar el mapa: ${err.message}</p>`;
});
