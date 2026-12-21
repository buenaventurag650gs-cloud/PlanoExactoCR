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
    detalle: "m² de vivienda nueva en trámite ante el CFIA menos m² de vivienda nueva que el INEC/MIVAH reportó construida ese año. Positivo sugiere construcción sin trámite o trámites que no se concretan; negativo, trámites de años anteriores que se terminan de construir. Solo en los años con Compendio del MIVAH (2016-2018 y 2023-2024; no hay edición 2019-2022).",
  },
  costo_m2_construccion: {
    nombre: "Costo de construcción",
    unidad: "₡/m²",
    detalle: "Valor declarado de la vivienda nueva entre su área, según el Compendio Estadístico de Vivienda del MIVAH (fuente: INEC). Solo en los años con esa edición (2016-2018 y 2023-2024).",
  },
  composicion_comercial: {
    nombre: "Composición: comercial",
    unidad: "%",
    detalle: "Porcentaje del área registrada ante el CFIA que es obra comercial (columna \"Obra\" del permiso).",
  },
  composicion_industrial: {
    nombre: "Composición: industrial",
    unidad: "%",
    detalle: "Porcentaje del área registrada ante el CFIA que es obra industrial.",
  },
  composicion_institucional: {
    nombre: "Composición: institucional",
    unidad: "%",
    detalle: "Porcentaje del área registrada ante el CFIA que es institucional o de salud (gobierno, educación, clínicas y hospitales).",
  },
  composicion_otros_usos: {
    nombre: "Composición: otros usos",
    unidad: "%",
    detalle: "Porcentaje del área en el resto de usos: turístico, agroindustrial, deportivo, religioso, sanitario, urbanístico y obras complementarias.",
  },
  participacion_apartamento: {
    nombre: "Apartamento vs. casa",
    unidad: "%",
    detalle: "Del área habitacional registrada ante el CFIA, porcentaje que es apartamento o condominio (el resto es casa, según la columna \"SubObra\" del permiso).",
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

// Cortes por cuantiles, no por fracción del máximo. La construcción está muy
// concentrada: a nivel de distrito, unos pocos (Liberia, Osa) tienen valores
// enormes y una escala lineal los pinta oscuros y deja los otros 490 del mismo
// tono pálido, como si no pasara nada en ellos. Con cuantiles cada clase lleva
// más o menos la misma cantidad de zonas y el mapa vuelve a distinguir.
function cortesPorCuantil(valores) {
  const ord = valores.filter((v) => typeof v === "number").sort((a, b) => a - b);
  if (!ord.length) return [];
  const cortes = [];
  for (let i = 1; i < ESCALA.length; i++) {
    cortes.push(ord[Math.floor((i / ESCALA.length) * (ord.length - 1))]);
  }
  return cortes;
}

function colorPara(valor, cortes) {
  if (valor === null || valor === undefined) return leerToken("--sin-datos", "#eeeeee");
  let i = 0;
  while (i < cortes.length && valor >= cortes[i]) i++;
  return ESCALA[Math.min(i, ESCALA.length - 1)];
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

  function valoresActivos() {
    const vs = [];
    for (const porInd of Object.values(actual.porZona)) {
      const v = porInd[indicadorActivo]?.[periodoActivo]?.valor;
      if (typeof v === "number") vs.push(v);
    }
    return vs;
  }

  function filaDe(feature) {
    return actual.porZona[feature.properties.c]?.[indicadorActivo]?.[periodoActivo];
  }

  // La leyenda muestra los cortes reales de cada clase, no un "baja/alta" genérico:
  // como los cortes son cuantiles del periodo que se está viendo, cambian al cambiar
  // de indicador o de año, y sin los números no se sabría qué significa cada tono.
  const leyenda = L.control({ position: "bottomleft" });
  leyenda.onAdd = () => { leyenda._div = L.DomUtil.create("div", "leyenda"); return leyenda._div; };

  function corto(v) {
    if (Math.abs(v) >= 1e6) return (v / 1e6).toLocaleString("es-CR", { maximumFractionDigits: 1 }) + " M";
    if (Math.abs(v) >= 1000) return Math.round(v / 1000).toLocaleString("es-CR") + " mil";
    return v.toLocaleString("es-CR", { maximumFractionDigits: 2 });
  }

  function actualizarLeyenda(cortes) {
    if (!leyenda._div) return;
    const unidad = ETIQUETAS[indicadorActivo]?.unidad ?? "";
    const filas = ESCALA.map((color, i) => {
      const desde = i === 0 ? null : cortes[i - 1];
      const hasta = cortes[i];
      let txt;
      if (desde === null) txt = `menos de ${corto(hasta)}`;
      else if (hasta === undefined) txt = `${corto(desde)} o más`;
      else txt = `${corto(desde)} a ${corto(hasta)}`;
      return `<div><span class="cuadro" style="background:${color}"></span>${txt}</div>`;
    });
    leyenda._div.innerHTML = `<strong>${unidad}</strong>${filas.join("")}
      <div><span class="cuadro" style="background:var(--sin-datos)"></span>sin dato</div>`;
  }

  function dibujar() {
    const cortes = cortesPorCuantil(valoresActivos());
    actualizarLeyenda(cortes);
    if (capa) mapa.removeLayer(capa);
    const pesoBase = nivelActivo === "distrito" ? 0.5 : 1;
    capa = L.geoJSON(actual.geo, {
      style: (feature) => ({
        className: "zona",
        fillColor: colorPara(filaDe(feature)?.valor, cortes),
        weight: pesoBase,
        color: "#FCFBF8", // borde claro fijo: la base Esri es clara también en modo oscuro
        fillOpacity: 0.85,
      }),
      onEachFeature: (feature, layer) => {
        layer.on("click", () => abrirFicha(feature));
        layer.on("mouseover", () => layer.setStyle({ weight: pesoBase + 1.5 }));
        layer.on("mouseout", () => layer.setStyle({ weight: pesoBase }));
      },
    }).addTo(mapa);
    if (codigoAbierto != null) pintarFicha(); // refleja el nuevo indicador/periodo si la ficha está abierta
  }

  // ---------- ficha de detalle ----------
  const panel = document.getElementById("ficha");
  let codigoAbierto = null;
  let nombreAbierto = "";

  // Serie de todos los periodos con dato de este indicador para una zona, en orden.
  // Es lo que alimenta el historial: deja ver dónde cae el periodo activo frente al resto.
  function construirHistorial(codigo, indicador) {
    const porPeriodo = actual.porZona[codigo]?.[indicador] ?? {};
    const periodos = actual.periodos[indicador] ?? [];
    return periodos
      .map((p) => ({ periodo: p, valor: porPeriodo[p]?.valor }))
      .filter((d) => typeof d.valor === "number");
  }

  // Gráfico de barras en SVG, sin librerías: una barra por periodo, con línea base en
  // cero (hay indicadores como fuga_constructiva que pueden ser negativos) y la barra
  // del periodo activo resaltada en el color de acento de la familia.
  function graficoHistorial(serie, indicador) {
    if (serie.length < 2) return "";
    const unidad = ETIQUETAS[indicador]?.unidad ?? "";
    const W = 300, H = 120, padT = 10, padB = 18;
    const valores = serie.map((d) => d.valor);
    const max = Math.max(...valores, 0);
    const min = Math.min(...valores, 0);
    const rango = (max - min) || 1;
    const esc = (v) => H - padB - ((v - min) / rango) * (H - padT - padB);
    const y0 = esc(0);
    const paso = W / serie.length;
    const anchoBarra = Math.max(paso * 0.55, 3);
    const barras = serie.map((d, i) => {
      const x = i * paso + (paso - anchoBarra) / 2;
      const yVal = esc(d.valor);
      const y = Math.min(yVal, y0);
      const alto = Math.max(Math.abs(yVal - y0), 1.5);
      const activa = d.periodo === periodoActivo;
      const color = activa ? "var(--accent)" : "var(--line)";
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${anchoBarra.toFixed(1)}" height="${alto.toFixed(1)}" rx="2" fill="${color}">`
        + `<title>${d.periodo}: ${d.valor.toLocaleString("es-CR")} ${unidad}</title></rect>`;
    }).join("");
    const etiquetas = serie.map((d, i) => {
      const x = i * paso + paso / 2;
      const activa = d.periodo === periodoActivo;
      // Etiqueta corta: solo el primer "token" (el año), para que periodos largos como
      // "2026 (parcial, ene-oct)" no se encimen con el vecino. El periodo completo va
      // en el <title> de la barra y arriba, en el valor grande de la ficha.
      const corta = String(d.periodo).split(" ")[0];
      return `<text x="${x.toFixed(1)}" y="${H - 4}" text-anchor="middle" font-size="9"`
        + ` fill="${activa ? "var(--ink)" : "var(--muted)"}" font-weight="${activa ? 700 : 400}">${corta}</text>`;
    }).join("");
    const linea0 = min < 0 && max > 0
      ? `<line x1="0" y1="${y0.toFixed(1)}" x2="${W}" y2="${y0.toFixed(1)}" stroke="var(--line)" stroke-width="1"/>`
      : "";
    return `<svg class="fhist-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${linea0}${barras}${etiquetas}</svg>`;
  }

  function pintarFicha() {
    if (codigoAbierto == null) return;
    const fila = actual.porZona[codigoAbierto]?.[indicadorActivo]?.[periodoActivo];
    const etiqueta = ETIQUETAS[indicadorActivo];
    const serie = construirHistorial(codigoAbierto, indicadorActivo);
    const grafico = graficoHistorial(serie, indicadorActivo);
    panel.innerHTML = `
      <div class="fhead">
        <div class="ftitle"><h2>${nombreAbierto}</h2><div class="where">${etiqueta.nombre}</div></div>
        <button type="button" class="x" id="fx" aria-label="Cerrar">✕</button>
      </div>
      <div class="fbody">
        ${fila
          ? `<div class="fvalor"><span class="big">${formatoValor(fila.valor, indicadorActivo)}</span>`
            + `<span class="periodo">${periodoActivo}</span></div>`
            + `<div class="ffuente">${fila.fuente}${actual.fechaCaptura ? " · capturado " + actual.fechaCaptura : ""}</div>`
          : `<div class="fvalor sin-datos">${etiqueta.nombre}${periodoActivo ? ` (${periodoActivo})` : ""}: sin dato</div>`}
        ${serie.length >= 2 ? `<div class="fhist"><h3>Historial</h3>${grafico}</div>` : ""}
      </div>`;
  }

  function abrirFicha(feature) {
    codigoAbierto = feature.properties.c;
    nombreAbierto = actual.nombre(feature.properties);
    pintarFicha();
    panel.classList.add("abierta");
    panel.setAttribute("aria-hidden", "false");
  }

  function cerrarFicha() {
    panel.classList.remove("abierta");
    panel.setAttribute("aria-hidden", "true");
    codigoAbierto = null;
  }

  panel.addEventListener("click", (e) => {
    if (e.target.closest("#fx")) cerrarFicha();
  });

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

  leyenda.addTo(mapa); // antes del primer dibujo: si no, la leyenda nace vacía
  refrescar();

  document.getElementById("nivel").addEventListener("change", async (e) => {
    const sel = e.target;
    sel.disabled = true;
    try {
      nivelActivo = sel.value;
      cerrarFicha();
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
}

cargar().catch((err) => {
  document.getElementById("mapa").innerHTML =
    `<p style="padding:24px">No se pudo cargar el mapa: ${err.message}</p>`;
});
