/* PULSO — funciones compartidas entre la portada y el reporte de cada punto. */

// Un punto se considera más confiable cuantas más horas del día (6am-8pm, 14 franjas)
// tiene cubiertas por al menos una medición. Esto NO es "más mediciones" sin más —
// 5 mediciones a la misma hora no suman cobertura nueva.
const PULSO_HORAS_OBJETIVO = 14; // 6:00 a 19:00

function pulsoEstadoPunto(horasCubiertas) {
  if (horasCubiertas >= 10) return { clase: "solido", label: "Sólido" };
  if (horasCubiertas >= 4) return { clase: "aceptable", label: "Aceptable" };
  return { clase: "preliminar", label: "Preliminar" };
}

function pulsoFmtNum(n) {
  return Math.round(n).toLocaleString("es-CR");
}

// Suma de TPD de todas las categorías de la medición más reciente de un punto
// (cuando haya varias mediciones con horas distintas, esto se vuelve el promedio
// ponderado entre ellas — por ahora, con una sola medición, es directo).
function pulsoTpdaDelPunto(puntoJson) {
  const m = puntoJson.mediciones[puntoJson.mediciones.length - 1];
  return m.categorias.reduce((acc, c) => acc + c.tpd, 0);
}

function pulsoHorasCubiertas(puntoJson) {
  const horas = new Set(puntoJson.mediciones.map((m) => m.hora_muestra));
  return horas.size;
}

/* ---------- Diagrama isométrico de dinámica de flujos (SVG nativo) ---------- */
function pulsoDibujarFlujo(svg, flujo, conflicto, duracionS) {
  const ns = "http://www.w3.org/2000/svg";
  svg.innerHTML = "";
  const ORIGIN_X = 400, ORIGIN_Y = 160, SCALE = 34;
  function iso(x, y, z) {
    const sx = ORIGIN_X + (x - y) * Math.cos(Math.PI / 6) * SCALE;
    const sy = ORIGIN_Y + (x + y) * Math.sin(Math.PI / 6) * SCALE - z * SCALE;
    return [sx, sy];
  }
  function poly(points, fill) {
    const p = document.createElementNS(ns, "polygon");
    p.setAttribute("points", points.map((pt) => iso(...pt).join(",")).join(" "));
    p.setAttribute("fill", fill);
    svg.appendChild(p);
    return p;
  }
  function shade(hex, factor) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.max(0, Math.min(255, Math.round(r * factor)));
    g = Math.max(0, Math.min(255, Math.round(g * factor)));
    b = Math.max(0, Math.min(255, Math.round(b * factor)));
    return `rgb(${r},${g},${b})`;
  }
  function box(x0, x1, y0, y1, h, color) {
    poly([[x0, y0, h], [x1, y0, h], [x1, y1, h], [x0, y1, h]], shade(color, 1.15));
    poly([[x0, y1, 0], [x1, y1, 0], [x1, y1, h], [x0, y1, h]], shade(color, 0.8));
    poly([[x1, y0, 0], [x1, y1, 0], [x1, y1, h], [x1, y0, h]], shade(color, 0.6));
  }

  const L = 11;
  const maxVeh = Math.max(flujo.A_B.vehiculos, flujo.B_A.vehiculos) || 1;
  const hAB = 0.5 + (flujo.A_B.vehiculos / maxVeh) * 0.9;
  const hBA = 0.5 + (flujo.B_A.vehiculos / maxVeh) * 0.9;

  poly([[-0.6, -0.6, 0], [L + 0.6, -0.6, 0], [L + 0.6, 2.6, 0], [-0.6, 2.6, 0]], "#d8dde3");
  poly([[-0.2, 1.0, 0.01], [L + 0.2, 1.0, 0.01], [L + 0.2, 1.12, 0.01], [-0.2, 1.12, 0.01]], "#aeb6bf");

  box(0, L, 1.15, 2.0, hBA, "#f47230");
  box(0, L, 0.0, 0.85, hAB, "#257de0");

  function chevron(xc, y, h, dirSign) {
    const w = 0.22, d = 0.5;
    const tip = [xc + dirSign * d, y, h + 0.001];
    const b1 = [xc - dirSign * d * 0.4, y - w, h + 0.001];
    const b2 = [xc - dirSign * d * 0.4, y + w, h + 0.001];
    poly([tip, b1, b2], "rgba(255,255,255,0.85)");
  }
  [2.2, 5.2, 8.2].forEach((xc) => chevron(xc, 0.42, hAB, 1));
  [2.2, 5.2, 8.2].forEach((xc) => chevron(xc, 1.57, hBA, -1));

  if (conflicto) {
    const propX = (conflicto.t_prop_s / duracionS) * L;
    const markH = Math.max(hAB, hBA) + 0.65;
    const baseTop = iso(propX, 1.0, Math.max(hAB, hBA));
    const poleTop = iso(propX, 1.0, markH);
    const pole = document.createElementNS(ns, "line");
    pole.setAttribute("x1", baseTop[0]); pole.setAttribute("y1", baseTop[1]);
    pole.setAttribute("x2", poleTop[0]); pole.setAttribute("y2", poleTop[1]);
    pole.setAttribute("stroke", "#ec4647"); pole.setAttribute("stroke-width", "2.5");
    svg.appendChild(pole);
    const headR = 11;
    const head = document.createElementNS(ns, "circle");
    head.setAttribute("cx", poleTop[0]); head.setAttribute("cy", poleTop[1] - headR * 0.7);
    head.setAttribute("r", headR); head.setAttribute("fill", "#ec4647");
    head.setAttribute("stroke", "white"); head.setAttribute("stroke-width", "2.5");
    svg.appendChild(head);
    const excl = document.createElementNS(ns, "text");
    excl.setAttribute("x", poleTop[0]); excl.setAttribute("y", poleTop[1] - headR * 0.7 + 4.5);
    excl.setAttribute("text-anchor", "middle"); excl.setAttribute("font-size", "12"); excl.setAttribute("font-weight", "800");
    excl.setAttribute("fill", "white"); excl.textContent = "!";
    svg.appendChild(excl);

    const cPos = iso(propX, 1.0, markH);
    const clabelText = "conflicto peatón-vehículo";
    const bgW = clabelText.length * 6.3 + 16;
    const bg = document.createElementNS(ns, "rect");
    bg.setAttribute("x", cPos[0] - bgW / 2); bg.setAttribute("y", cPos[1] - headR - 30);
    bg.setAttribute("width", bgW); bg.setAttribute("height", 20);
    bg.setAttribute("rx", 5); bg.setAttribute("fill", "white"); bg.setAttribute("stroke", "#e2e4e8");
    svg.appendChild(bg);
    const clabel = document.createElementNS(ns, "text");
    clabel.setAttribute("x", cPos[0]); clabel.setAttribute("y", cPos[1] - headR - 16);
    clabel.setAttribute("text-anchor", "middle"); clabel.setAttribute("font-size", "11.5"); clabel.setAttribute("fill", "#9a4b00");
    clabel.setAttribute("font-weight", "700");
    clabel.textContent = clabelText;
    svg.appendChild(clabel);
  }

  const topLabelAB = document.createElementNS(ns, "text");
  topLabelAB.setAttribute("x", 20); topLabelAB.setAttribute("y", 26);
  topLabelAB.setAttribute("font-size", "13.5"); topLabelAB.setAttribute("font-weight", "700");
  topLabelAB.setAttribute("fill", "#1757ac");
  topLabelAB.textContent = `A → B  ·  ${pulsoFmtNum(flujo.A_B.vehiculos)} vehículos  ·  ${flujo.A_B.velocidad_kmh} km/h promedio`;
  svg.appendChild(topLabelAB);
  const topLabelBA = document.createElementNS(ns, "text");
  topLabelBA.setAttribute("x", 20); topLabelBA.setAttribute("y", 48);
  topLabelBA.setAttribute("font-size", "13.5"); topLabelBA.setAttribute("font-weight", "700");
  topLabelBA.setAttribute("fill", "#b2480f");
  topLabelBA.textContent = `B → A  ·  ${pulsoFmtNum(flujo.B_A.vehiculos)} vehículos  ·  ${flujo.B_A.velocidad_kmh} km/h promedio`;
  svg.appendChild(topLabelBA);
}

/* ---------- Curva horaria: barras + horas ya cubiertas por mediciones ---------- */
function pulsoDibujarCurva(svg, curva, horasCubiertasSet) {
  const ns = "http://www.w3.org/2000/svg";
  svg.innerHTML = "";
  const horas = Object.keys(curva).map(Number).sort((a, b) => a - b);
  const vals = horas.map((h) => curva[h]);
  const maxV = Math.max(...vals);
  const W = 800, H = 200, padL = 30, padB = 24, padT = 10, padR = 10;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const barW = plotW / horas.length;
  horas.forEach((h, i) => {
    const bh = (vals[i] / maxV) * plotH;
    const x = padL + i * barW;
    const y = padT + plotH - bh;
    const rect = document.createElementNS(ns, "rect");
    rect.setAttribute("x", x + 1);
    rect.setAttribute("y", y);
    rect.setAttribute("width", Math.max(barW - 2, 1));
    rect.setAttribute("height", bh);
    rect.setAttribute("rx", 2);
    rect.setAttribute("fill", horasCubiertasSet.has(h) ? "#257de0" : "#c7d6e8");
    svg.appendChild(rect);
    if (h % 3 === 0) {
      const t = document.createElementNS(ns, "text");
      t.setAttribute("x", x + barW / 2);
      t.setAttribute("y", H - 6);
      t.setAttribute("text-anchor", "middle");
      t.setAttribute("font-size", "10.5");
      t.setAttribute("fill", "#666666");
      t.textContent = h + "h";
      svg.appendChild(t);
    }
  });
  const axis = document.createElementNS(ns, "line");
  axis.setAttribute("x1", padL); axis.setAttribute("y1", padT + plotH);
  axis.setAttribute("x2", W - padR); axis.setAttribute("y2", padT + plotH);
  axis.setAttribute("stroke", "#e2e4e8");
  svg.appendChild(axis);
}

/* ---------- Export a Excel (SheetJS, vendorizado en vendor/xlsx.full.min.js) ---------- */
function pulsoExportarExcel(puntoJson) {
  const wb = XLSX.utils.book_new();
  const m = puntoJson.mediciones[puntoJson.mediciones.length - 1];

  const resumen = [
    ["Punto", puntoJson.nombre],
    ["Cantón", puntoJson.ubicacion.canton],
    ["Distrito", puntoJson.ubicacion.distrito + (puntoJson.ubicacion.distrito_estimado ? " (estimado)" : "")],
    ["Coordenadas", `${puntoJson.ubicacion.lat}, ${puntoJson.ubicacion.lng}`],
    ["Tipo de vía", puntoJson.ubicacion.tipo_via],
    [],
    ["Fecha de la medición", m.fecha_label],
    ["Duración de muestra (s)", m.duracion_s],
    ["Día", m.dia_tipo],
    ["Altura de vuelo (m)", m.altura_vuelo_m],
    [],
    ["TPDA estimado (vehículos/día)", m.categorias.reduce((a, c) => a + c.tpd, 0)],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resumen), "Resumen");

  const cat = [["Categoría", "En la muestra", "Est. por hora", "TPD (este día)", "Velocidad (km/h)"]];
  m.categorias.forEach((c) => cat.push([c.nombre, c.muestra, c.est_hora, c.tpd, c.velocidad_kmh]));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cat), "Composición y velocidad");

  const flujo = [
    ["Sentido", "Vehículos", "% del total", "Velocidad promedio (km/h)"],
    ["A→B", m.flujo.A_B.vehiculos, m.flujo.A_B.pct, m.flujo.A_B.velocidad_kmh],
    ["B→A", m.flujo.B_A.vehiculos, m.flujo.B_A.pct, m.flujo.B_A.velocidad_kmh],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(flujo), "Dinámica de flujos");

  const curvaRows = [["Hora", "Fracción del día (genérica)"]];
  Object.keys(m.curva_horaria).map(Number).sort((a, b) => a - b)
    .forEach((h) => curvaRows.push([h, m.curva_horaria[h]]));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(curvaRows), "Curva horaria");

  const nombreArchivo = `PULSO - ${puntoJson.nombre} - ${m.fecha_label}.xlsx`.replace(/[\\/:*?"<>|]/g, "");
  XLSX.writeFile(wb, nombreArchivo);
}

/* ---------- Mapa real de dinámica de flujos (Overpass + Leaflet) ----------
   Esto solo funciona en el sitio publicado: es el navegador de quien visita
   la página el que le pide los datos a Overpass, no este servidor — por eso
   en el chequeo con el emulador de artefactos esta parte no carga (su propio
   sandbox de red no deja salir a overpass-api.de), pero en producción sí. */

function pulsoDistanciaMetros(lat1, lon1, lat2, lon2) {
  const R = 6371000, toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad, dLon = (lon2 - lon1) * toRad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Busca, vía Overpass, la vía (calle) más cercana al punto, y guarda el resultado
// en localStorage (30 días) para no golpear Overpass en cada visita.
async function pulsoObtenerGeometriaVia(lat, lng, idPunto) {
  const cacheKey = `pulso_via_${idPunto}`;
  const cacheMaxMs = 30 * 86400000;
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
    if (cached && Date.now() - cached.ts < cacheMaxMs && Array.isArray(cached.geom) && cached.geom.length > 1) {
      return cached.geom;
    }
  } catch (e) { /* sin cache utilizable, seguimos */ }

  const query = `[out:json][timeout:15];way(around:60,${lat},${lng})[highway][highway!~"^(footway|path|steps|pedestrian|cycleway|service|track)$"];out geom;`;
  const ctrl = new AbortController();
  const timeoutId = setTimeout(() => ctrl.abort(), 12000);
  let data;
  try {
    const resp = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      body: "data=" + encodeURIComponent(query),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: ctrl.signal,
    });
    if (!resp.ok) throw new Error("Overpass respondió " + resp.status);
    data = await resp.json();
  } finally {
    clearTimeout(timeoutId);
  }

  const ways = (data.elements || []).filter((el) => el.type === "way" && el.geometry && el.geometry.length > 1);
  if (ways.length === 0) throw new Error("Overpass no devolvió vías cercanas");

  function distPuntoASegmento(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }
  let mejor = null, mejorDist = Infinity;
  for (const w of ways) {
    for (let i = 0; i < w.geometry.length - 1; i++) {
      const a = w.geometry[i], b = w.geometry[i + 1];
      const d = distPuntoASegmento(lat, lng, a.lat, a.lon, b.lat, b.lon);
      if (d < mejorDist) { mejorDist = d; mejor = w; }
    }
  }
  const geom = mejor.geometry.map((p) => [p.lat, p.lon]);
  try { localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), geom })); } catch (e) { /* localStorage lleno o deshabilitado: seguimos sin cache */ }
  return geom;
}

function pulsoOffsetPerpendicular(p1, p2, metros) {
  const dLat = p2[0] - p1[0], dLng = p2[1] - p1[1];
  const norm = Math.hypot(dLat, dLng) || 1e-9;
  const nx = -dLng / norm, ny = dLat / norm;
  const mLat = metros / 111320;
  const mLng = metros / (111320 * Math.cos((p1[0] * Math.PI) / 180) || 1);
  return [nx * mLat, ny * mLng];
}

// Dibuja, sobre un mapa Leaflet ya creado en contenedorEl, el trazado real de la vía
// con la dinámica de flujos encima (grosor = volumen, flechas = sentido, marcador rojo
// = conflicto peatón-vehículo en su posición real a lo largo de la vía).
async function pulsoDibujarMapaFlujo(contenedorEl, lat, lng, flujo, conflicto, duracionS, idPunto) {
  const geomBase = await pulsoObtenerGeometriaVia(lat, lng, idPunto); // puede lanzar — lo maneja quien llama

  const mapa = L.map(contenedorEl, { zoomControl: true, scrollWheelZoom: false });
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(mapa);

  const acumulado = [0];
  for (let i = 1; i < geomBase.length; i++) {
    acumulado.push(acumulado[i - 1] + pulsoDistanciaMetros(geomBase[i - 1][0], geomBase[i - 1][1], geomBase[i][0], geomBase[i][1]));
  }
  const largoTotal = acumulado[acumulado.length - 1] || 1;

  const maxVeh = Math.max(flujo.A_B.vehiculos, flujo.B_A.vehiculos) || 1;
  const pesoAB = 3 + (flujo.A_B.vehiculos / maxVeh) * 6;
  const pesoBA = 3 + (flujo.B_A.vehiculos / maxVeh) * 6;

  function offsetLinea(signo) {
    return geomBase.map((p, i) => {
      const prev = geomBase[Math.max(0, i - 1)], next = geomBase[Math.min(geomBase.length - 1, i + 1)];
      const [oLat, oLng] = pulsoOffsetPerpendicular(prev, next, 2.5 * signo);
      return [p[0] + oLat, p[1] + oLng];
    });
  }
  const lineaAB = offsetLinea(1);
  const lineaBA = offsetLinea(-1);

  L.polyline(lineaAB, { color: "#257de0", weight: pesoAB, opacity: 0.9 }).addTo(mapa)
    .bindTooltip(`A → B · ${pulsoFmtNum(flujo.A_B.vehiculos)} veh. · ${flujo.A_B.velocidad_kmh} km/h`, { sticky: true });
  L.polyline(lineaBA, { color: "#f47230", weight: pesoBA, opacity: 0.9 }).addTo(mapa)
    .bindTooltip(`B → A · ${pulsoFmtNum(flujo.B_A.vehiculos)} veh. · ${flujo.B_A.velocidad_kmh} km/h`, { sticky: true });

  function puntoEnProporcion(linea, prop) {
    const objetivo = Math.max(0, Math.min(1, prop)) * largoTotal;
    for (let i = 1; i < acumulado.length; i++) {
      if (acumulado[i] >= objetivo) {
        const t = (objetivo - acumulado[i - 1]) / ((acumulado[i] - acumulado[i - 1]) || 1);
        return {
          lat: linea[i - 1][0] + t * (linea[i][0] - linea[i - 1][0]),
          lng: linea[i - 1][1] + t * (linea[i][1] - linea[i - 1][1]),
          brg: (Math.atan2(linea[i][1] - linea[i - 1][1], linea[i][0] - linea[i - 1][0]) * 180) / Math.PI,
        };
      }
    }
    const ult = linea[linea.length - 1];
    return { lat: ult[0], lng: ult[1], brg: 0 };
  }
  function flechaIcon(color, rotDeg) {
    return L.divIcon({
      className: "",
      html: `<div style="transform:rotate(${rotDeg}deg);width:0;height:0;border-top:6px solid transparent;border-bottom:6px solid transparent;border-left:11px solid ${color};filter:drop-shadow(0 0 1px white)"></div>`,
      iconSize: [11, 12],
      iconAnchor: [5, 6],
    });
  }
  [0.2, 0.5, 0.8].forEach((prop) => {
    const pAB = puntoEnProporcion(lineaAB, prop);
    L.marker([pAB.lat, pAB.lng], { icon: flechaIcon("#257de0", pAB.brg), interactive: false }).addTo(mapa);
    const pBA = puntoEnProporcion(lineaBA, 1 - prop);
    L.marker([pBA.lat, pBA.lng], { icon: flechaIcon("#f47230", pBA.brg + 180), interactive: false }).addTo(mapa);
  });

  if (conflicto) {
    const propConf = conflicto.t_prop_s / duracionS;
    const pConf = puntoEnProporcion(geomBase, propConf);
    L.marker([pConf.lat, pConf.lng], {
      icon: L.divIcon({
        className: "",
        html: `<div style="background:#ec4647;color:white;border:2px solid white;border-radius:50%;width:22px;height:22px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;box-shadow:0 1px 3px rgba(0,0,0,.3)">!</div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      }),
    }).addTo(mapa).bindTooltip("Conflicto peatón–vehículo");
  }

  mapa.fitBounds(L.latLngBounds(geomBase), { padding: [18, 18] });
  return mapa;
}
