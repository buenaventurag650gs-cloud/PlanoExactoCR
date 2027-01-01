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

// Combina todas las mediciones de un punto (que pueden ser de horas distintas
// del día) en una sola composición por categoría. Cada medición ya expande su
// propia muestra a un día completo (ese "tpd" por categoría viene calculado
// aparte, con la curva horaria); con una sola hora medida ese número es una
// sola estimación del total diario. Con varias horas medidas, cada una es una
// estimación independiente del MISMO total diario, así que promediarlas (en
// vez de sumarlas) reduce el error de que una sola hora represente todo el
// día — se pondera por duración de muestra, para que una muestra de 10 min
// pese más que una de 3 min. Las "muestra" (vehículos realmente contados) sí
// se suman: son conteos de cruces distintos, no estimaciones del mismo total.
function pulsoCombinarMediciones(puntoJson) {
  const porCategoria = {};
  puntoJson.mediciones.forEach((m) => {
    const peso = m.duracion_s || 1;
    m.categorias.forEach((c) => {
      const acc = porCategoria[c.nombre] || (porCategoria[c.nombre] = {
        nombre: c.nombre, color: c.color, muestra: 0, tpdPeso: 0, velPeso: 0, peso: 0,
      });
      acc.muestra += c.muestra;
      acc.tpdPeso += c.tpd * peso;
      acc.velPeso += c.velocidad_kmh * peso;
      acc.peso += peso;
    });
  });
  const categorias = Object.values(porCategoria).map((c) => ({
    nombre: c.nombre,
    color: c.color,
    muestra: c.muestra,
    tpd: c.tpdPeso / c.peso,
    velocidad_kmh: Math.round((c.velPeso / c.peso) * 10) / 10,
  }));
  return { categorias, tpdaTotal: categorias.reduce((a, c) => a + c.tpd, 0) };
}

// Combina el flujo A→B / B→A de todos los vuelos de un punto, para el
// isométrico y la ficha general. Los conteos de vehículos de cada vuelo sí se
// suman (son cruces reales, distintos entre vuelos); eso ya pondera cada
// vuelo según cuántos vehículos aportó. La velocidad se promedia ponderando
// por esos mismos conteos (un vuelo sin vehículos en un sentido no puede
// opinar sobre la velocidad de ese sentido).
function pulsoFlujoCombinado(puntoJson) {
  const out = { A_B: { vehiculos: 0, velPeso: 0, pesoVel: 0 }, B_A: { vehiculos: 0, velPeso: 0, pesoVel: 0 } };
  puntoJson.mediciones.forEach((m) => {
    ["A_B", "B_A"].forEach((dir) => {
      const f = m.flujo[dir];
      out[dir].vehiculos += f.vehiculos;
      if (f.vehiculos > 0) { out[dir].velPeso += f.velocidad_kmh * f.vehiculos; out[dir].pesoVel += f.vehiculos; }
    });
  });
  const total = out.A_B.vehiculos + out.B_A.vehiculos || 1;
  ["A_B", "B_A"].forEach((dir) => {
    out[dir].pct = Math.round((out[dir].vehiculos / total) * 1000) / 10;
    out[dir].velocidad_kmh = out[dir].pesoVel ? Math.round((out[dir].velPeso / out[dir].pesoVel) * 10) / 10 : 0;
    delete out[dir].velPeso; delete out[dir].pesoVel;
  });
  return out;
}

function pulsoHorasCubiertas(puntoJson) {
  const horas = new Set(puntoJson.mediciones.map((m) => m.hora_muestra));
  return horas.size;
}

/* ---------- Reloj de precisión ----------
   Cada medición de un punto es una extrapolación INDEPENDIENTE a día completo
   (ese es justo el supuesto detrás de pulsoCombinarMediciones: promediar, no
   sumar). La estadística de muestreo dice que el error de ese promedio se
   reduce con la raíz cuadrada de cuántas extrapolaciones independientes se
   promedian — es la misma lógica detrás de los Factores de Expansión Horarios
   (FEH) que LANAMME/MOPT estudian para la red vial de Costa Rica (ver
   LanammeUCR, "Propuesta para línea de investigación sobre factores de
   expansión horarios en la red vial cantonal", 2014): más horas y más días
   distintos medidos, menos depende el TPD final de que ESA hora en particular
   haya sido representativa.

   PULSO_CV_UNA_MEDICION es qué tan dispersa suele salir una sola extrapolación
   de un vuelo corto (10 min) a día completo, en términos relativos — es un
   valor de referencia típico de la literatura de conteos de tránsito (no es
   un valor medido para esta vía en particular ni un factor oficial de
   LANAMME/MOPT: en cuanto haya FEH reales para esta vía, este placeholder se
   reemplaza por la varianza real observada entre los propios vuelos del
   punto). Con ese valor, 6 mediciones bien repartidas en el día acercan la
   estimación a ~96% de precisión (intervalo de confianza del 95%) — el resto
   del camino hacia el 100% se vuelve cada vez más lento: hay rendimientos
   decrecientes, nunca se llega a "exacto" con una muestra finita.
*/
const PULSO_CV_UNA_MEDICION = 0.05; // dispersión relativa típica de un solo vuelo corto, sin medir aún para esta vía
const PULSO_Z_95 = 1.96;

function pulsoPrecisionEstimada(numMediciones) {
  const n = Math.max(numMediciones, 1);
  const errorRelativo = (PULSO_Z_95 * PULSO_CV_UNA_MEDICION) / Math.sqrt(n);
  const pct = Math.max(0, Math.min(99.9, 100 * (1 - errorRelativo)));
  let nivel;
  if (n >= 6) nivel = "buena";
  else if (n >= 3) nivel = "creciendo";
  else nivel = "inicial";
  return { pct: Math.round(pct * 10) / 10, nivel, n };
}

// Reloj circular (0-24h): un punto por hora, resaltado en azul si esa hora ya
// tiene una medición real. El centro muestra cuántos vuelos lleva el punto y
// la precisión estimada de ese promedio.
function pulsoDibujarRelojPrecision(svg, puntoJson) {
  const ns = "http://www.w3.org/2000/svg";
  svg.innerHTML = "";
  const horasCubiertas = new Set(puntoJson.mediciones.map((m) => m.hora_muestra));
  const n = puntoJson.mediciones.length;
  const precision = pulsoPrecisionEstimada(n);

  const W = 220, H = 220, cx = W / 2, cy = H / 2, rExterior = 92, rPunto = 7;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);

  const aro = document.createElementNS(ns, "circle");
  aro.setAttribute("cx", cx); aro.setAttribute("cy", cy); aro.setAttribute("r", rExterior);
  aro.setAttribute("fill", "none"); aro.setAttribute("stroke", "#eceef1"); aro.setAttribute("stroke-width", 2);
  svg.appendChild(aro);

  for (let h = 0; h < 24; h++) {
    const ang = (h / 24) * 2 * Math.PI - Math.PI / 2;
    const x = cx + rExterior * Math.cos(ang);
    const y = cy + rExterior * Math.sin(ang);
    const cubierta = horasCubiertas.has(h);
    const p = document.createElementNS(ns, "circle");
    p.setAttribute("cx", x); p.setAttribute("cy", y);
    p.setAttribute("r", cubierta ? rPunto : rPunto * 0.55);
    p.setAttribute("fill", cubierta ? "#257de0" : "#d9dde3");
    svg.appendChild(p);
    if (h % 3 === 0) {
      const lx = cx + (rExterior + 16) * Math.cos(ang);
      const ly = cy + (rExterior + 16) * Math.sin(ang);
      const t = document.createElementNS(ns, "text");
      t.setAttribute("x", lx); t.setAttribute("y", ly + 3.5);
      t.setAttribute("text-anchor", "middle");
      t.setAttribute("font-size", "9.5"); t.setAttribute("fill", "#9aa3af");
      t.textContent = h + "h";
      svg.appendChild(t);
    }
  }

  const pctTxt = document.createElementNS(ns, "text");
  pctTxt.setAttribute("x", cx); pctTxt.setAttribute("y", cy - 2);
  pctTxt.setAttribute("text-anchor", "middle");
  pctTxt.setAttribute("font-size", "25"); pctTxt.setAttribute("font-weight", "800");
  pctTxt.setAttribute("fill", "#257de0");
  pctTxt.textContent = precision.pct + "%";
  svg.appendChild(pctTxt);

  const subTxt = document.createElementNS(ns, "text");
  subTxt.setAttribute("x", cx); subTxt.setAttribute("y", cy + 17);
  subTxt.setAttribute("text-anchor", "middle");
  subTxt.setAttribute("font-size", "10.5"); subTxt.setAttribute("fill", "#9aa3af");
  subTxt.textContent = `${n} vuelo${n === 1 ? "" : "s"} · precisión est.`;
  svg.appendChild(subTxt);

  return precision;
}

/* ---------- Orientación: del encuadre del video al rumbo real ----------
   Cada medición declara "rumbo_arriba_deg": hacia qué rumbo real (grados desde
   el norte, en sentido horario) apunta el borde superior del cuadro del video.
   Con el norte arriba —la convención a partir del segundo vuelo— vale 0. */

const PULSO_RUMBOS = ["norte", "noreste", "este", "sureste", "sur", "suroeste", "oeste", "noroeste"];

function pulsoRumboANombre(deg) {
  const d = ((deg % 360) + 360) % 360;
  return PULSO_RUMBOS[Math.round(d / 45) % 8];
}

// Rumbo real de un vector dibujado sobre el cuadro (dy positivo = hacia abajo).
function pulsoRumboEnCuadro(dxPx, dyPx, rumboArribaDeg) {
  const rel = (Math.atan2(dxPx, -dyPx) * 180) / Math.PI; // 0 = hacia arriba del cuadro
  return (((rumboArribaDeg || 0) + rel) % 360 + 360) % 360;
}

// A qué rumbo real corresponde cada sentido, y de qué lado queda cada extremo.
function pulsoRumbosDeEscena(escena) {
  const W = escena.ancho || 1920, H = escena.alto || 1080;
  const dx = (escena.extremo_B.x - escena.extremo_A.x) * W;
  const dy = (escena.extremo_B.y - escena.extremo_A.y) * H;
  const aB = pulsoRumboEnCuadro(dx, dy, escena.rumbo_arriba_deg);
  const bA = (aB + 180) % 360;
  return {
    A_B: aB, B_A: bA,
    nombre_A_B: pulsoRumboANombre(aB),
    nombre_B_A: pulsoRumboANombre(bA),
    extremo_A: pulsoRumboANombre(bA), // A queda hacia donde apunta el sentido B→A
    extremo_B: pulsoRumboANombre(aB),
  };
}

/* ---------- La escena medida: cuadro del video con anotaciones ----------
   La foto se deja intacta y las anotaciones van en un SVG encima, con el mismo
   sistema de coordenadas del cuadro (viewBox = ancho x alto del video). Así las
   etiquetas quedan nítidas a cualquier tamaño, salen bien impresas, y mover la
   "A" o la "B" es cambiar un número en el JSON del punto, no reeditar la foto. */
function pulsoDibujarEscena(svg, escena, flujo) {
  const ns = "http://www.w3.org/2000/svg";
  svg.innerHTML = "";
  const W = escena.ancho || 1920, H = escena.alto || 1080;
  const AZUL = "#257de0", NARANJA = "#f47230", TINTA = "#1d1d1f";
  const rumbos = pulsoRumbosDeEscena(escena);

  function el(tipo, attrs, texto) {
    const n = document.createElementNS(ns, tipo);
    Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
    if (texto !== undefined) n.textContent = texto;
    svg.appendChild(n);
    return n;
  }
  // Pastilla blanca: única forma de que un texto sea legible sobre cualquier foto.
  function pastilla(x, y, texto, color, anclaje) {
    const fs = 25, padX = 13, padY = 8;
    const ancho = texto.length * fs * 0.55 + padX * 2, alto = fs + padY * 2;
    const x0 = anclaje === "fin" ? x - ancho : anclaje === "inicio" ? x : x - ancho / 2;
    el("rect", { x: x0, y: y - alto / 2, width: ancho, height: alto, rx: alto / 2,
                 fill: "rgba(255,255,255,0.95)", stroke: "rgba(0,0,0,0.14)", "stroke-width": 1.5 });
    el("text", { x: x0 + ancho / 2, y: y + fs * 0.34, "text-anchor": "middle",
                 "font-size": fs, "font-weight": 700, fill: color || TINTA }, texto);
  }
  function extremo(p, letra, color, etiqueta) {
    const x = p.x * W, y = p.y * H;
    el("circle", { cx: x, cy: y, r: 29, fill: color, stroke: "white", "stroke-width": 5 });
    el("text", { x, y: y + 12, "text-anchor": "middle", "font-size": 33, "font-weight": 800, fill: "white" }, letra);
    pastilla(x, y + 56, etiqueta, color);
  }
  function flecha(f, color, etiqueta) {
    const x1 = f.x1 * W, y1 = f.y1 * H, x2 = f.x2 * W, y2 = f.y2 * H;
    const ang = Math.atan2(y2 - y1, x2 - x1), cab = 30;
    const bx = x2 - Math.cos(ang) * cab, by = y2 - Math.sin(ang) * cab;
    el("line", { x1, y1, x2: bx, y2: by, stroke: "white", "stroke-width": 17, "stroke-linecap": "round" });
    el("line", { x1, y1, x2: bx, y2: by, stroke: color, "stroke-width": 9, "stroke-linecap": "round" });
    const p2 = [x2 - Math.cos(ang - 0.45) * cab * 1.3, y2 - Math.sin(ang - 0.45) * cab * 1.3];
    const p3 = [x2 - Math.cos(ang + 0.45) * cab * 1.3, y2 - Math.sin(ang + 0.45) * cab * 1.3];
    el("polygon", { points: `${x2},${y2} ${p2.join(",")} ${p3.join(",")}`, fill: color, stroke: "white", "stroke-width": 4 });
    // etiqueta al costado del tramo, perpendicular al sentido
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    pastilla(mx + Math.cos(ang + Math.PI / 2) * 95, my + Math.sin(ang + Math.PI / 2) * 95, etiqueta, color);
  }

  // Línea de conteo (ya viene quemada en el video): solo se rotula.
  if (escena.linea_conteo_y !== undefined) {
    const y = escena.linea_conteo_y * H;
    pastilla(W - 40, y - 42, "línea de conteo", "#c0392b", "fin");
  }

  // Flechas de sentido, con el volumen de cada uno.
  if (escena.flecha_A_B) flecha(escena.flecha_A_B, AZUL, `A → B · ${pulsoFmtNum(flujo.A_B.vehiculos)} veh.`);
  if (escena.flecha_B_A) flecha(escena.flecha_B_A, NARANJA, `B → A · ${pulsoFmtNum(flujo.B_A.vehiculos)} veh.`);

  // Extremos A y B, rotulados con el rumbo real que les corresponde.
  extremo(escena.extremo_A, "A", AZUL, `extremo ${rumbos.extremo_A}`);
  extremo(escena.extremo_B, "B", NARANJA, `extremo ${rumbos.extremo_B}`);

  // Rosa de los vientos: hacia dónde cae el norte real en este encuadre.
  const cx = 118, cy = H - 118, r = 62;
  const th = (-(escena.rumbo_arriba_deg || 0) * Math.PI) / 180;
  const ux = Math.sin(th), uy = -Math.cos(th);
  el("circle", { cx, cy, r, fill: "rgba(255,255,255,0.93)", stroke: "rgba(0,0,0,0.14)", "stroke-width": 2 });
  el("line", { x1: cx - ux * r * 0.55, y1: cy - uy * r * 0.55, x2: cx + ux * r * 0.5, y2: cy + uy * r * 0.5,
               stroke: "#55606b", "stroke-width": 5, "stroke-linecap": "round" });
  const pa = [cx + ux * r * 0.68, cy + uy * r * 0.68];
  const pb = [cx + ux * r * 0.26 - uy * 13, cy + uy * r * 0.26 + ux * 13];
  const pc = [cx + ux * r * 0.26 + uy * 13, cy + uy * r * 0.26 - ux * 13];
  el("polygon", { points: `${pa.join(",")} ${pb.join(",")} ${pc.join(",")}`, fill: "#55606b" });
  el("text", { x: cx + ux * r * 0.93, y: cy + uy * r * 0.93 + 9, "text-anchor": "middle",
               "font-size": 26, "font-weight": 800, fill: "#55606b" }, "N");

  return rumbos;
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

  poly([[-0.6, -0.6, 0], [L + 0.6, -0.6, 0], [L + 0.6, 2.6, 0], [-0.6, 2.6, 0]], "var(--line)");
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
    bg.setAttribute("rx", 5); bg.setAttribute("fill", "var(--panel)"); bg.setAttribute("stroke", "var(--line)");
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
      t.setAttribute("fill", "var(--muted)");
      t.textContent = h + "h";
      svg.appendChild(t);
    }
  });
  const axis = document.createElementNS(ns, "line");
  axis.setAttribute("x1", padL); axis.setAttribute("y1", padT + plotH);
  axis.setAttribute("x2", W - padR); axis.setAttribute("y2", padT + plotH);
  axis.setAttribute("stroke", "var(--line)");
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

/* ---------- Export al esquema MOPT (form "Análisis del flujo vehicular y
   composición del tránsito para la red vial cantonal") ----------

   Este NO es el esquema que PULSO usa para sí mismo (ese es el de
   pulsoExportarExcel, de arriba) — es el molde que usan las municipalidades al
   llenar a mano su inventario vial cantonal (el mismo que vimos en el
   relevamiento de capas de Geotecnologías: el formulario "Análisis del flujo
   vehicular" en services.arcgis.com/LjCtRQt1uf8M6LGR/.../survey123_402459938b
   324ca4aa9d528a7a162ea1_results). Los nombres de columna de abajo SON los
   nombres de campo reales de ese formulario (no una traducción nuestra), para
   que una muni pueda pegar esta fila directamente en su inventario sin
   reescribirla.

   Importante: PULSO y el formulario del MOPT NO miden lo mismo con la misma
   precisión. El formulario del MOPT separa camiones por número de ejes
   (2/3/4/5 ejes, especiales, tractores) porque un aforo manual en campo SÍ
   puede verlos y contarlos uno por uno. El modelo de IA de PULSO hoy solo
   distingue Liviano/Moto/Peatón/Pesado/Bus — "Pesado" es un solo balde que
   junta todo lo que no es liviano/moto/bus/peatón, SIN poder decir cuántos
   ejes tiene cada uno. Por eso esta función NO reparte "Pesado" entre los
   campos de camiones por eje (sería inventar una precisión que no existe):
   deja esos campos en blanco y pone el conteo total de "Pesado" en la columna
   de observaciones, para que quien revise el archivo sepa que ese número
   existe pero falta clasificarlo a mano por eje. Lo mismo con "Liviano": el
   formulario separa Automóviles de Carga liviana (pickups/paneles), y PULSO
   hoy no distingue entre esos dos — todo "Liviano" se reporta como
   Automóviles, y se anota la limitación.

   El formulario tampoco tiene una columna para peatones (es un formulario de
   flujo VEHICULAR) — el conteo de peatones de PULSO, si lo hay, también se
   anota en observaciones en vez de perderse. */
async function pulsoExportarMOPT(puntoJson) {
  const combinado = pulsoCombinarMediciones(puntoJson);
  const flujo = pulsoFlujoCombinado(puntoJson);
  const porNombre = {};
  combinado.categorias.forEach((c) => (porNombre[c.nombre] = c));

  const horasReales = puntoJson.mediciones.reduce((a, m) => a + (m.duracion_s || 0), 0) / 3600;
  const vehiculares = ["Liviano", "Moto", "Bus", "Pesado"]; // todas menos Peatón
  const muestraVehicular = vehiculares.reduce((a, n) => a + (porNombre[n]?.muestra || 0), 0);
  const tpdVehicular = vehiculares.reduce((a, n) => a + (porNombre[n]?.tpd || 0), 0);
  const velPromVehicular = muestraVehicular
    ? vehiculares.reduce((a, n) => a + (porNombre[n]?.velocidad_kmh || 0) * (porNombre[n]?.muestra || 0), 0) / muestraVehicular
    : 0;
  const totalHoras = Math.round(horasReales * 100) / 100;
  const totProm = totalHoras ? Math.round((muestraVehicular / totalHoras) * 10) / 10 : 0;
  // Factor para ir de "vehículos realmente contados" a TPD combinado -- con la
  // curva horaria genérica de PULSO, NO el factor de expansión horario oficial
  // del MOPT/LANAMME (ese se calibra con aforos de 24h reales, PULSO todavía no).
  const factExpan = muestraVehicular ? Math.round((tpdVehicular / muestraVehicular) * 100) / 100 : 0;

  const fechaUltima = puntoJson.mediciones[puntoJson.mediciones.length - 1].fecha_label;

  // Cantón/provincia: catálogo propio de PULSO (pulso/datos/base/cantones-basico.json),
  // copiado de data/base/cantones.json porque este Worker solo sirve lo que vive
  // dentro de pulso/ (ver wrangler.toml, [assets] directory = "."). Si no carga,
  // seguimos sin esos dos campos en vez de romper el export completo.
  let provincia = "", numProv = "", numCanton = "";
  try {
    const resp = await fetch("datos/base/cantones-basico.json");
    const cantones = await resp.json();
    const encontrado = cantones.find(
      (c) => c.nombre.localeCompare(puntoJson.ubicacion.canton, "es", { sensitivity: "base" }) === 0
    );
    if (encontrado) {
      provincia = encontrado.prov;
      numProv = encontrado.provCod;
      numCanton = String(encontrado.cod).slice(-2);
    }
  } catch (e) {
    // Sin catálogo de cantones no pasa nada grave: el export sale sin esos 2 campos.
  }

  // Inventario vial municipal (PR de contexto vial) si este punto cae en un
  // cantón con ese inventario -- es la única fuente que PULSO tiene para
  // ancho/carriles/tipo y estado de superficie; si no existe, esos campos
  // quedan en blanco con nota de "pendiente de levantamiento físico".
  const iv = puntoJson.inventario_vial || null;

  const notasObs = [];
  if (porNombre["Pesado"]?.muestra) {
    notasObs.push(
      `PULSO detectó ${Math.round(porNombre["Pesado"].muestra)} vehículo(s) "Pesado" sin clasificar por número de ejes ` +
      `(TPD combinado aportado: ${pulsoFmtNum(porNombre["Pesado"].tpd)}, velocidad prom. ${porNombre["Pesado"].velocidad_kmh} km/h) -- ` +
      `falta repartirlo a mano entre camiones de 2/3/4/5 ejes, especiales o tractores.`
    );
  }
  if (porNombre["Peatón"]?.muestra) {
    notasObs.push(
      `PULSO detectó ${Math.round(porNombre["Peatón"].muestra)} cruce(s) de peatones en el mismo conteo ` +
      `(TPD combinado: ${pulsoFmtNum(porNombre["Peatón"].tpd)}) -- este formulario no tiene columna para peatones.`
    );
  }
  notasObs.push(
    `Automóviles y Carga liviana se reportan juntos bajo "Automóviles": el modelo de PULSO hoy no distingue pickups/furgonetas de carga de autos particulares.`
  );
  notasObs.push(
    `total_horas/fact_expan calculados por PULSO a partir de ${puntoJson.mediciones.length} muestra(s) de dron (${totalHoras} h reales muestreadas) ` +
    `expandidas con una curva horaria genérica de día -- no son el factor de expansión horario oficial del MOPT/LANAMME, que se calibra con aforos continuos de 24 horas.`
  );
  if (!iv) {
    notasObs.push(`Sin inventario físico de la vía (ancho, carriles, tipo/estado de superficie): pendiente de levantamiento en campo.`);
  } else {
    notasObs.push(`Ancho/carriles/superficie tomados del inventario vial municipal (fuente NO oficial, ver ${iv.fuente}), tramo más cercano a ${iv.distancia_al_punto_m} m del punto.`);
  }

  const fila = {
    // --- Identificación de la vía (form1) ---
    nombre_cam: iv?.nombre_via || puntoJson.nombre,
    provincia, numprov: numProv,
    canton: puntoJson.ubicacion.canton, numcanton: numCanton,
    distrito: puntoJson.ubicacion.distrito, numdistr: "",
    tipo_sup: iv?.tipo_superficie || "", estado_sup: iv?.estado_superficie || "",
    num_carriles: iv?.carriles ?? "", ancho_sup: iv?.ancho_superficie_m ?? "", ancho_der_via: iv?.ancho_derecho_via_m ?? "",
    vel_prom: Math.round(velPromVehicular * 10) / 10,
    trans_prom: Math.round(tpdVehicular),
    // --- Análisis del flujo vehicular (form4) ---
    ubic4: `${puntoJson.nombre} (${puntoJson.ubicacion.lat}, ${puntoJson.ubicacion.lng})`,
    autom_tot: Math.round(porNombre["Liviano"]?.muestra || 0),
    autom_prom: totalHoras ? Math.round(((porNombre["Liviano"]?.muestra || 0) / totalHoras) * 10) / 10 : 0,
    buses_tot: Math.round(porNombre["Bus"]?.muestra || 0),
    buses_prom: totalHoras ? Math.round(((porNombre["Bus"]?.muestra || 0) / totalHoras) * 10) / 10 : 0,
    motos_tot: Math.round(porNombre["Moto"]?.muestra || 0),
    motos_prom: totalHoras ? Math.round(((porNombre["Moto"]?.muestra || 0) / totalHoras) * 10) / 10 : 0,
    carga_liv_tot: "", carga_liv_prom: "",
    camio_2ej_tot: "", camio_2ej_prom: "",
    camio_3e_tot: "", camio_3e_prom: "",
    camio_4ej_tot: "", camio_4ej_prom: "",
    camio_5ej_tot: "", camio_5ej_prom: "",
    camio_esp_tot: "", camio_esp_prom: "",
    tractores_tot: "", tractores_prom: "",
    tot_prom: totProm,
    fact_expan: factExpan,
    total_horas: totalHoras,
    cond_tiemp: "",
    obs_an: notasObs.join(" "),
    fecha4: fechaUltima,
    levanto: "", cargo: "", cedula: "",
  };

  const etiquetas = {
    nombre_cam: "Nombre de la calle o camino", provincia: "Provincia", numprov: "Número de provincia",
    canton: "Cantón", numcanton: "Número de cantón", distrito: "Distrito", numdistr: "Número de distrito",
    tipo_sup: "Tipo de superficie de ruedo", estado_sup: "Estado superficie de ruedo",
    num_carriles: "Número de carriles", ancho_sup: "Ancho de superficie de ruedo (m)", ancho_der_via: "Ancho derecho de vía (m)",
    vel_prom: "Velocidad promedio en KPH", trans_prom: "Tránsito Promedio Diario (TPD)",
    ubic4: "Ubicación del sitio de conteo",
    autom_tot: "Automóviles: Total", autom_prom: "Automóviles: Promedio/hr",
    buses_tot: "Buses: Total", buses_prom: "Buses: Promedio/hr",
    motos_tot: "Motos: Total", motos_prom: "Motos: Promedio/hr",
    carga_liv_tot: "Carga liviana: Total (PULSO no la distingue de Automóviles)", carga_liv_prom: "Carga liviana: Promedio/hr",
    camio_2ej_tot: "Camiones 2 Ejes: Total", camio_2ej_prom: "Camiones 2 Ejes: Promedio/hr",
    camio_3e_tot: "Camiones 3 Ejes: Total", camio_3e_prom: "Camiones 3 Ejes: Promedio/hr",
    camio_4ej_tot: "Camiones 4 Ejes: Total", camio_4ej_prom: "Camiones 4 Ejes: Promedio/hr",
    camio_5ej_tot: "Camiones 5 Ejes: Total", camio_5ej_prom: "Camiones 5 Ejes: Promedio/hr",
    camio_esp_tot: "Camiones Especiales: Total", camio_esp_prom: "Camiones Especiales: Promedio/hr",
    tractores_tot: "Tractores: Total", tractores_prom: "Tractores: Promedio/hr",
    tot_prom: "Total prom. Vehículo/hr", fact_expan: "Factor de expansión (PULSO, no oficial MOPT)",
    total_horas: "Total de Horas (muestreadas por dron)", cond_tiemp: "Condición del Tiempo",
    obs_an: "Observaciones", fecha4: "Fecha", levanto: "Levantó", cargo: "Cargo que desempeña", cedula: "Número de cédula",
  };

  const wb = XLSX.utils.book_new();
  const campos = Object.keys(fila);
  const hoja = [
    campos, // fila 1: nombres de campo reales del formulario (para pegar/importar)
    campos.map((c) => etiquetas[c] || c), // fila 2: etiqueta legible
    campos.map((c) => fila[c]), // fila 3: valores de este punto
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(hoja), "Flujo vehicular (MOPT)");

  const notas = [
    ["Qué es esta hoja"],
    [
      "Fila 1: nombres de campo EXACTOS del formulario 'Análisis del flujo vehicular y composición del tránsito " +
      "para la red vial cantonal' (Survey123, MOPT) que usan las municipalidades en su inventario vial cantonal. " +
      "Fila 2: la misma columna en español legible. Fila 3: los valores de este punto de PULSO.",
    ],
    [],
    ["Limitaciones (léase antes de usar este archivo)"],
    ...notasObs.map((n) => [n]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(notas), "Léame");

  const nombreArchivo = `PULSO - ${puntoJson.nombre} - esquema MOPT.xlsx`.replace(/[\\/:*?"<>|]/g, "");
  XLSX.writeFile(wb, nombreArchivo);
}

/* ---------- Diagrama isométrico sobre geometría real (Overpass, SVG) ----------
   Esto solo funciona en el sitio publicado: es el navegador de quien visita
   la página el que le pide los datos a Overpass, no este servidor — por eso
   en el chequeo con el emulador de artefactos esta parte no carga (su propio
   sandbox de red/CSP no deja salir a overpass-api.de), pero en producción sí.

   Trae edificios y calles reales alrededor del punto y los dibuja en el mismo
   estilo isométrico del diagrama esquemático (pulsoDibujarFlujo), con la
   dinámica de flujos encima: grosor de línea = volumen, flechas = sentido,
   marcador rojo = conflicto peatón-vehículo en su posición real a lo largo
   de la vía. Si Overpass no responde, quien llama cae al diagrama esquemático. */

// El servidor público principal de Overpass (overpass-api.de) se satura y
// responde 502/504 con bastante frecuencia porque lo comparte todo el mundo.
// En vez de depender de uno solo, se prueban varios espejos públicos en orden;
// el primero que conteste bien se usa y se recuerda (en memoria, por recarga
// de página) para no volver a probar los que ya fallaron en esta visita.
const PULSO_OVERPASS_ESPEJOS = [
  "https://overpass-api.de/api/interpreter",
  "https://lz4.overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.osm.ch/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];
let pulsoOverpassEspejoBueno = null;

async function pulsoConsultarOverpass(query) {
  const candidatos = pulsoOverpassEspejoBueno
    ? [pulsoOverpassEspejoBueno, ...PULSO_OVERPASS_ESPEJOS.filter((u) => u !== pulsoOverpassEspejoBueno)]
    : PULSO_OVERPASS_ESPEJOS;
  let ultimoError = null;
  for (const url of candidatos) {
    const ctrl = new AbortController();
    const timeoutId = setTimeout(() => ctrl.abort(), 9000);
    try {
      const resp = await fetch(url, {
        method: "POST",
        body: "data=" + encodeURIComponent(query),
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        signal: ctrl.signal,
      });
      if (!resp.ok) throw new Error("Overpass (" + url + ") respondió " + resp.status);
      const data = await resp.json();
      pulsoOverpassEspejoBueno = url;
      return data;
    } catch (e) {
      ultimoError = e;
      // Probamos el siguiente espejo en vez de rendirnos de una vez.
    } finally {
      clearTimeout(timeoutId);
    }
  }
  throw ultimoError || new Error("Ningún servidor de Overpass respondió");
}

/* El contexto vial de cada punto se baja UNA sola vez, al dar de alta el punto
   (con capturar-contexto.html), y queda guardado como archivo fijo del repo en
   datos/contexto/<id>.json. Así el reporte no le pide nada a ningún servidor
   público cuando alguien lo abre: la geometría ya viene con la página, siempre
   carga, y sirve igual en pantalla que en el PDF.

   El archivo guarda coordenadas en decímetros enteros relativos al punto (más
   liviano y más preciso de leer que lat/lon repetidos), con los anillos y las
   polilíneas "aplanados": [x1,y1,x2,y2,...]. Esta función lo devuelve a la
   forma que usa el resto del código (lat/lon por vértice). */
function pulsoExpandirContexto(c) {
  const toRad = Math.PI / 180, R = 6371000;
  const [lat0, lng0] = c.origen;
  const mPorLat = toRad * R, mPorLon = toRad * R * Math.cos(lat0 * toRad);
  function aLatLon(plano) {
    const pts = [];
    for (let i = 0; i < plano.length; i += 2) {
      pts.push([lat0 + (plano[i + 1] / 10) / mPorLat, lng0 + (plano[i] / 10) / mPorLon]);
    }
    return pts;
  }
  return {
    edificios: (c.edificios || []).map((e) => ({ anillo: aLatLon(e.a), altura: e.h })),
    vias: (c.vias || []).map((v) => ({ tipo: v.t, nombre: v.n, puntos: aLatLon(v.p) })),
    // Vía principal confirmada por quien da de alta el punto (si se usó la
    // validación de capturar-contexto.html) y letreros direccionales — "hacia
    // San José", "hacia Pavas" — ubicados por su rumbo real desde el origen,
    // así que no dependen de cómo quedó orientado un vuelo en particular.
    viaPrincipalNombre: c.via_principal || null,
    letreros: c.letreros || [],
  };
}

// Rumbo real (grados desde el norte) de un punto visto desde el origen.
function pulsoRumboDesdeOrigen(lat0, lng0, lat, lon) {
  const toRad = Math.PI / 180;
  const dEste = (lon - lng0) * Math.cos(lat0 * toRad);
  const dNorte = lat - lat0;
  return ((Math.atan2(dEste, dNorte) * 180) / Math.PI + 360) % 360;
}

// El letrero cuyo rumbo guardado queda más cerca del rumbo real de un extremo.
function pulsoLetreroParaRumbo(letreros, rumboDeg) {
  if (!letreros || !letreros.length) return null;
  let mejor = null, mejorDif = Infinity;
  letreros.forEach((l) => {
    const dif = Math.abs(((l.rumbo_deg - rumboDeg + 540) % 360) - 180);
    if (dif < mejorDif) { mejorDif = dif; mejor = l; }
  });
  return mejorDif <= 75 ? mejor : null; // si ningún letrero cae cerca de ese lado, no se inventa uno
}

// Devuelve los edificios y calles alrededor del punto. Primero busca el archivo
// fijo del punto (el caso normal); solo si el punto todavía no tiene contexto
// capturado sale a consultar Overpass en vivo, que es la parte frágil.
async function pulsoObtenerContextoVial(lat, lng, idPunto, radio) {
  try {
    const resp = await fetch(`datos/contexto/${encodeURIComponent(idPunto)}.json`);
    if (resp.ok) {
      const datos = pulsoExpandirContexto(await resp.json());
      if (datos.vias.length) return datos;
    }
  } catch (e) { /* punto sin contexto capturado todavía: seguimos a Overpass */ }

  const cacheKey = `pulso_ctx_${idPunto}`;
  const cacheMaxMs = 30 * 86400000;
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
    if (cached && Date.now() - cached.ts < cacheMaxMs && cached.radio === radio && cached.datos) {
      return cached.datos;
    }
  } catch (e) { /* sin cache utilizable, seguimos */ }

  const query = `[out:json][timeout:20];(way(around:${radio},${lat},${lng})[building];way(around:${radio},${lat},${lng})[highway][highway!~"^(footway|path|steps|pedestrian|cycleway|service|track)$"];);out geom;`;
  const data = await pulsoConsultarOverpass(query);

  function alturaDe(tags) {
    if (tags && tags.height) { const h = parseFloat(tags.height); if (!isNaN(h)) return h; }
    if (tags && tags["building:levels"]) { const n = parseFloat(tags["building:levels"]); if (!isNaN(n)) return n * 3; }
    return 6; // supuesto: ~2 niveles cuando OSM no trae altura ni niveles
  }
  const elementos = data.elements || [];
  const edificios = elementos
    .filter((el) => el.type === "way" && el.tags && el.tags.building && el.geometry && el.geometry.length > 2)
    .map((el) => ({ anillo: el.geometry.map((p) => [p.lat, p.lon]), altura: alturaDe(el.tags) }));
  const vias = elementos
    .filter((el) => el.type === "way" && el.tags && el.tags.highway && el.geometry && el.geometry.length > 1)
    .map((el) => ({ tipo: el.tags.highway, puntos: el.geometry.map((p) => [p.lat, p.lon]) }));

  if (vias.length === 0) throw new Error("Overpass no devolvió vías cercanas");

  const datos = { edificios, vias };
  try { localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), radio, datos })); } catch (e) { /* localStorage lleno o deshabilitado: seguimos sin cache */ }
  return datos;
}

// Distancia, en metros, de un punto a una polilínea de pares [lat, lon].
function pulsoDistanciaAVia(puntos, lat, lng) {
  const mLat = 111320, mLon = 111320 * Math.cos(lat * Math.PI / 180);
  const px = 0, py = 0;
  let mejor = Infinity;
  for (let i = 0; i < puntos.length - 1; i++) {
    const ax = (puntos[i][1] - lng) * mLon, ay = (puntos[i][0] - lat) * mLat;
    const bx = (puntos[i + 1][1] - lng) * mLon, by = (puntos[i + 1][0] - lat) * mLat;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    mejor = Math.min(mejor, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)));
  }
  return mejor;
}

/* Cuál de todas las vías del contexto es la que se midió.
   No alcanza con "la más cercana": en un cruce, OSM suele tener tramitos muy
   cortos de la calle transversal que pasan literalmente por encima del punto,
   y ganarían por centímetros. Así que se pondera también que la vía corra en
   el mismo eje que el sentido A→B medido en el video (lo que de verdad la
   identifica) y su jerarquía, porque un bulevar pesa más que una calle de
   barrio cuando ambos pasan igual de cerca. */
function pulsoViaDeLaMedicion(vias, lat, lng, rumboAB) {
  const jerarquia = { motorway: 5, trunk: 5, primary: 4, secondary: 3, tertiary: 2, unclassified: 1, residential: 1 };
  const candidatos = vias
    .map((via) => {
      const dist = pulsoDistanciaAVia(via.puntos, lat, lng);
      let alineacion = 1;
      if (rumboAB !== undefined && rumboAB !== null) {
        const dif = Math.abs(((pulsoRumboDeVia(via.puntos, lat) - rumboAB + 540) % 360) - 180);
        alineacion = Math.abs(Math.cos((dif * Math.PI) / 180)); // 1 = mismo eje, 0 = perpendicular
      }
      const largo = pulsoLargoDeVia(via.puntos, lat);
      return { via, dist, alineacion, jer: jerarquia[via.tipo] || 1, largo };
    })
    .filter((c) => c.dist < 40);
  if (!candidatos.length) return null;
  candidatos.forEach((c) => {
    c.puntaje = c.alineacion * 2.2 + c.jer * 0.3 + Math.min(c.largo, 150) / 500 - c.dist / 40;
  });
  candidatos.sort((a, b) => b.puntaje - a.puntaje);
  return candidatos[0].via;
}

/* Recorta una polilínea (ya en metros locales) al trozo que queda dentro de un
   radio alrededor del origen, interpolando el punto exacto donde cruza el
   borde. Se queda con el tramo continuo que pasa más cerca del centro, que es
   el que se midió, y no con un pedazo suelto que entre por otro lado. */
function pulsoRecortarEnRadio(puntosM, radio) {
  const dentro = (p) => Math.hypot(p[0], p[1]) <= radio;
  // punto sobre el segmento a→b que corta la circunferencia de radio dado
  function corte(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const A = dx * dx + dy * dy, B = 2 * (a[0] * dx + a[1] * dy), C = a[0] * a[0] + a[1] * a[1] - radio * radio;
    const disc = B * B - 4 * A * C;
    if (A === 0 || disc < 0) return b;
    const raiz = Math.sqrt(disc);
    for (const t of [(-B - raiz) / (2 * A), (-B + raiz) / (2 * A)]) {
      if (t >= 0 && t <= 1) return [a[0] + t * dx, a[1] + t * dy];
    }
    return b;
  }
  const tramos = [];
  let actual = [];
  for (let i = 0; i < puntosM.length; i++) {
    const p = puntosM[i];
    if (dentro(p)) {
      if (!actual.length && i > 0) actual.push(corte(p, puntosM[i - 1])); // entra
      actual.push(p);
    } else if (actual.length) {
      actual.push(corte(actual[actual.length - 1], p)); // sale
      tramos.push(actual);
      actual = [];
    }
  }
  if (actual.length) tramos.push(actual);
  const utiles = tramos.filter((t) => t.length > 1);
  if (!utiles.length) return puntosM;
  // el tramo que pasa más cerca del punto de medición
  return utiles.reduce((mejor, t) => {
    const d = Math.min(...t.map((p) => Math.hypot(p[0], p[1])));
    return d < mejor.d ? { d, t } : mejor;
  }, { d: Infinity, t: utiles[0] }).t;
}

function pulsoLargoDeVia(puntos, latRef) {
  const mLat = 111320, mLon = 111320 * Math.cos(latRef * Math.PI / 180);
  let total = 0;
  for (let i = 0; i < puntos.length - 1; i++) {
    total += Math.hypot((puntos[i + 1][1] - puntos[i][1]) * mLon, (puntos[i + 1][0] - puntos[i][0]) * mLat);
  }
  return total;
}

/* OSM corta una misma calle en varios tramos (uno por cruce, por cambio de
   atributo, etc.). Para dibujar el flujo hay que volver a pegarlos: se toman
   todos los tramos que comparten nombre y se encadenan por sus extremos, de
   modo que la línea de flujo recorra toda la escena en vez de quedarse en un
   pedacito de diez metros entre dos esquinas. */
function pulsoUnirTramos(vias) {
  const igual = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
  const restantes = vias.map((v) => v.puntos.slice());
  if (!restantes.length) return [];
  let cadena = restantes.shift();
  let siguio = true;
  while (siguio) {
    siguio = false;
    for (let i = 0; i < restantes.length; i++) {
      const t = restantes[i], ini = cadena[0], fin = cadena[cadena.length - 1];
      if (igual(fin, t[0])) cadena = cadena.concat(t.slice(1));
      else if (igual(fin, t[t.length - 1])) cadena = cadena.concat(t.slice().reverse().slice(1));
      else if (igual(ini, t[t.length - 1])) cadena = t.slice(0, -1).concat(cadena);
      else if (igual(ini, t[0])) cadena = t.slice().reverse().slice(0, -1).concat(cadena);
      else continue;
      restantes.splice(i, 1);
      siguio = true;
      break;
    }
  }
  return cadena;
}

function pulsoAnchoVia(tipo) {
  if (["motorway", "trunk", "primary"].includes(tipo)) return 9;
  if (["secondary", "tertiary"].includes(tipo)) return 7;
  if (tipo === "residential" || tipo === "unclassified") return 6;
  return 5;
}

// Punto en metros locales (este, norte) a una proporción 0..1 a lo largo de una
// polilínea ya proyectada a metros, más el ángulo de avance en ese punto.
function pulsoPosEnPolilinea(puntosM, prop) {
  const acumulado = [0];
  for (let i = 1; i < puntosM.length; i++) {
    acumulado.push(acumulado[i - 1] + Math.hypot(puntosM[i][0] - puntosM[i - 1][0], puntosM[i][1] - puntosM[i - 1][1]));
  }
  const total = acumulado[acumulado.length - 1] || 1;
  const objetivo = Math.max(0, Math.min(1, prop)) * total;
  for (let i = 1; i < acumulado.length; i++) {
    if (acumulado[i] >= objetivo) {
      const t = (objetivo - acumulado[i - 1]) / ((acumulado[i] - acumulado[i - 1]) || 1);
      return {
        x: puntosM[i - 1][0] + t * (puntosM[i][0] - puntosM[i - 1][0]),
        y: puntosM[i - 1][1] + t * (puntosM[i][1] - puntosM[i - 1][1]),
        ang: Math.atan2(puntosM[i][1] - puntosM[i - 1][1], puntosM[i][0] - puntosM[i - 1][0]),
      };
    }
  }
  const ult = puntosM[puntosM.length - 1];
  return { x: ult[0], y: ult[1], ang: 0 };
}

function pulsoOffsetMetros(puntosM, metros) {
  return puntosM.map((p, i) => {
    const a = puntosM[Math.max(0, i - 1)], b = puntosM[Math.min(puntosM.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1e-9;
    return [p[0] + (-dy / len) * metros, p[1] + (dx / len) * metros];
  });
}

// Dibuja edificios y calles reales (en metros locales respecto al punto medido)
// en proyección isométrica, con la dinámica de flujos encima, recortado a un
// círculo (como una "viñeta" de contexto). svg ya debe tener su viewBox puesto.
// Rumbo real (grados desde el norte) del primer al último nodo de una vía.
function pulsoRumboDeVia(puntos, latRef) {
  const p0 = puntos[0], pN = puntos[puntos.length - 1];
  const dEste = (pN[1] - p0[1]) * Math.cos((latRef * Math.PI) / 180);
  const dNorte = pN[0] - p0[0];
  return ((Math.atan2(dEste, dNorte) * 180) / Math.PI + 360) % 360;
}

function pulsoDibujarIsometricoReal(svg, ctx, viaPrincipal, flujo, conflicto, duracionS, origen, rumboArribaDeg, rumboAB) {
  const ns = "http://www.w3.org/2000/svg";
  svg.innerHTML = "";
  const W = svg.viewBox.baseVal.width || 800, H = svg.viewBox.baseVal.height || 480;

  // El plano se gira para que el diagrama quede en el mismo encuadre que el
  // video: lo que en el video está "hacia arriba" queda hacia el fondo del
  // isométrico. Con el norte arriba (rumbo 0) no gira nada. La brújula sigue
  // marcando el norte real, que es lo que no debe moverse nunca.
  const phi = ((rumboArribaDeg || 0) * Math.PI) / 180;
  const cosP = Math.cos(phi), sinP = Math.sin(phi);
  function rotar(x, y) { return [x * cosP - y * sinP, x * sinP + y * cosP]; }
  function invRotar(x, y) { return [x * cosP + y * sinP, -x * sinP + y * cosP]; }

  function aMetros([lat, lon]) {
    const toRad = Math.PI / 180, R = 6371000;
    return rotar((lon - origen.lng) * toRad * R * Math.cos(origen.lat * toRad), (lat - origen.lat) * toRad * R);
  }
  /* El sombreado de cada pared depende de hacia dónde mira, y eso se deduce del
     orden en que vienen los vértices del contorno. En OSM ese orden no es
     uniforme: unos edificios vienen en sentido horario y otros al revés, y los
     que venían al revés salían con todas las paredes oscuras, como un bloque
     negro en medio de la cuadra. Se normaliza el sentido con el área con signo. */
  function sentidoAntihorario(anillo) {
    let area = 0;
    for (let i = 0; i < anillo.length - 1; i++) {
      area += anillo[i][0] * anillo[i + 1][1] - anillo[i + 1][0] * anillo[i][1];
    }
    return area > 0;
  }
  const edificiosM = ctx.edificios.map((e) => {
    const anillo = e.anillo.map(aMetros);
    return { anillo: sentidoAntihorario(anillo) ? anillo : anillo.slice().reverse(), altura: e.altura };
  });
  const viasM = ctx.vias.map((v) => ({ ...v, puntos: v.puntos.map(aMetros) }));

  // Los nodos de una vía en OSM vienen en el orden en que alguien la digitalizó,
  // que no tiene por qué ser el sentido A→B. Si se sabe el rumbo real de A→B
  // (sale de la escena anotada), se invierte la vía cuando apunta al revés, para
  // que las flechas del diagrama señalen de verdad hacia donde va cada sentido.
  let puntosVia = viaPrincipal.puntos;
  if (rumboAB !== undefined && rumboAB !== null) {
    const rumboVia = pulsoRumboDeVia(puntosVia, origen.lat);
    const dif = Math.abs(((rumboVia - rumboAB + 540) % 360) - 180); // 0 = mismo sentido, 180 = opuesto
    if (dif > 90) puntosVia = puntosVia.slice().reverse();
  }
  // El encuadre es fijo: un radio de escena en metros alrededor del punto. Antes
  // se calculaba a partir de la extensión de los datos, y bastaba una calle que
  // se fuera 400 m fuera del círculo para que todo quedara diminuto.
  const radioM = ctx.radio_vista || 75;
  const SCALE = (Math.min(W, H) * 0.44) / radioM;
  const ORIGIN_X = W / 2, ORIGIN_Y = H * 0.58;

  // La calle medida puede ser mucho más larga que la escena: se recorta a lo que
  // de verdad entra en el círculo, interpolando donde cruza el borde, para que
  // las flechas de sentido caigan dentro del dibujo y no fuera de cuadro.
  const viaPrincipalM = pulsoRecortarEnRadio(puntosVia.map(aMetros), radioM * 1.25);

  function iso(x, y, z) {
    return [ORIGIN_X + (x - y) * Math.cos(Math.PI / 6) * SCALE, ORIGIN_Y + (x + y) * Math.sin(Math.PI / 6) * SCALE - (z || 0) * SCALE];
  }
  function shade(hex, factor) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * factor)));
    const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * factor)));
    const b = Math.max(0, Math.min(255, Math.round((n & 255) * factor)));
    return `rgb(${r},${g},${b})`;
  }

  // Recorte circular (como una viñeta de contexto, no todo el mapa de la ciudad).
  const clipId = "pulso-clip-" + Math.random().toString(36).slice(2, 8);
  const sombraId = "pulso-sombra-" + Math.random().toString(36).slice(2, 8);
  const defs = document.createElementNS(ns, "defs");
  const clip = document.createElementNS(ns, "clipPath");
  clip.setAttribute("id", clipId);
  const circ = document.createElementNS(ns, "circle");
  const centroClipY = H * 0.46, radioPx = Math.min(W, H) * 0.46;
  circ.setAttribute("cx", ORIGIN_X); circ.setAttribute("cy", centroClipY); circ.setAttribute("r", radioPx);
  clip.appendChild(circ);
  defs.appendChild(clip);
  // Sombra suave para las tarjetas flotantes (leyenda, brújula) — el mismo
  // recurso que usan los paneles de referencia para "levantarse" del fondo.
  const filtro = document.createElementNS(ns, "filter");
  filtro.setAttribute("id", sombraId);
  filtro.setAttribute("x", "-40%"); filtro.setAttribute("y", "-40%"); filtro.setAttribute("width", "180%"); filtro.setAttribute("height", "180%");
  const feDrop = document.createElementNS(ns, "feDropShadow");
  feDrop.setAttribute("dx", "0"); feDrop.setAttribute("dy", "2"); feDrop.setAttribute("stdDeviation", "3");
  feDrop.setAttribute("flood-color", "#1d1d1f"); feDrop.setAttribute("flood-opacity", "0.16");
  filtro.appendChild(feDrop);
  defs.appendChild(filtro);
  svg.appendChild(defs);

  const grupo = document.createElementNS(ns, "g");
  grupo.setAttribute("clip-path", `url(#${clipId})`);
  svg.appendChild(grupo);

  function poly(points, fill, extra) {
    const p = document.createElementNS(ns, "polygon");
    p.setAttribute("points", points.map((pt) => iso(pt[0], pt[1], pt[2]).join(",")).join(" "));
    p.setAttribute("fill", fill);
    if (extra) Object.entries(extra).forEach(([k, v]) => p.setAttribute(k, v));
    grupo.appendChild(p);
  }
  function linea(puntos, color, grosorPx, z, opacidad) {
    const l = document.createElementNS(ns, "polyline");
    l.setAttribute("points", puntos.map((p) => iso(p[0], p[1], z).join(",")).join(" "));
    l.setAttribute("fill", "none"); l.setAttribute("stroke", color); l.setAttribute("stroke-width", grosorPx);
    l.setAttribute("stroke-linecap", "round"); l.setAttribute("stroke-linejoin", "round");
    l.setAttribute("opacity", opacidad === undefined ? 0.92 : opacidad);
    grupo.appendChild(l);
  }
  function flecha(x, y, z, ang, color) {
    const p1 = iso(x, y, z);
    const p2 = iso(x + Math.cos(ang) * 0.6, y + Math.sin(ang) * 0.6, z);
    const sAng = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]);
    // Punta de flecha blanca sobre la línea de color: se lee el sentido sin
    // ensuciar el color del flujo, como una marca vial pintada sobre el asfalto.
    const largo = 11, spread = 2.5, base = 6.5;
    const tip = [p1[0] + Math.cos(sAng) * largo, p1[1] + Math.sin(sAng) * largo];
    const b1 = [p1[0] + Math.cos(sAng + spread) * base, p1[1] + Math.sin(sAng + spread) * base];
    const b2 = [p1[0] + Math.cos(sAng - spread) * base, p1[1] + Math.sin(sAng - spread) * base];
    const tri = document.createElementNS(ns, "polygon");
    tri.setAttribute("points", `${tip.join(",")} ${b1.join(",")} ${b2.join(",")}`);
    tri.setAttribute("fill", "var(--panel)"); tri.setAttribute("stroke", color); tri.setAttribute("stroke-width", "1.1");
    tri.setAttribute("stroke-linejoin", "round"); tri.setAttribute("opacity", "0.95");
    grupo.appendChild(tri);
  }
  function cinta(puntosM, anchoM, color) {
    const izq = pulsoOffsetMetros(puntosM, anchoM / 2), der = pulsoOffsetMetros(puntosM, -anchoM / 2);
    poly([...izq, ...der.slice().reverse()].map((p) => [p[0], p[1], 0.03]), color);
  }
  // Línea discontinua al centro de la vía: separa visualmente los dos carriles
  // (sentido A→B de un lado, B→A del otro) aunque uno de los dos casi no tenga
  // tránsito — sin esto, los dos haces de flujo se leían como uno solo repartido
  // al azar en vez de dos carriles distintos.
  function lineaDivisoria(puntosM) {
    linea(puntosM, "#9aa3af", Math.max(1.6, SCALE * 0.08), 0.035, 1);
    grupo.lastChild.setAttribute("stroke-dasharray", `${(SCALE * 0.9).toFixed(1)} ${(SCALE * 0.6).toFixed(1)}`);
  }
  // Rótulo discreto para una calle secundaria con nombre (no la principal),
  // puesto donde cruza la escena — como el letrero real de la esquina, para
  // ubicarse ("¿esta calle angosta cuál es?").
  function rotuloSecundario(pM, nombre) {
    const [x, y] = iso(pM[0], pM[1], 0.02);
    const fs = 10, padX = 7, padY = 4;
    const ancho = nombre.length * fs * 0.54 + padX * 2, alto = fs + padY * 2;
    const rx = x - ancho / 2, ry = y - alto - 12;
    const bg = document.createElementNS(ns, "rect");
    bg.setAttribute("x", rx); bg.setAttribute("y", ry); bg.setAttribute("width", ancho); bg.setAttribute("height", alto);
    bg.setAttribute("rx", alto / 2); bg.setAttribute("fill", "rgba(255,255,255,0.82)");
    bg.setAttribute("stroke", "#dfe2e7"); bg.setAttribute("stroke-width", "0.8");
    grupo.appendChild(bg);
    const t = document.createElementNS(ns, "text");
    t.setAttribute("x", x); t.setAttribute("y", ry + alto - padY + 0.5);
    t.setAttribute("text-anchor", "middle"); t.setAttribute("font-size", fs);
    t.setAttribute("font-weight", "700"); t.setAttribute("fill", "#8b94a0");
    t.textContent = nombre;
    grupo.appendChild(t);
  }
  // Letrero direccional ("↗ hacia San José") en el extremo visible de la vía
  // principal, apuntando hacia afuera de la escena — para ubicarse igual que
  // con un rótulo de tránsito real, sin depender de ningún servicio en vivo
  // (el nombre del lugar se bajó una sola vez, al capturar el punto).
  function letreroDireccion(pM, dirM, texto) {
    const p0 = iso(pM[0], pM[1], 0.02);
    const pAdelante = iso(pM[0] + dirM[0] * 2, pM[1] + dirM[1] * 2, 0.02);
    let ex = pAdelante[0] - p0[0], ey = pAdelante[1] - p0[1];
    const len = Math.hypot(ex, ey) || 1;
    ex /= len; ey /= len;
    const flechas = ["→", "↘", "↓", "↙", "←", "↖", "↑", "↗"];
    const angDeg = ((Math.atan2(ey, ex) * 180) / Math.PI + 360) % 360;
    const icono = flechas[Math.round(angDeg / 45) % 8];
    const texto2 = `${icono} ${texto}`;
    const fs = 11.5, padX = 11, padY = 6.5;
    const ancho = texto2.length * fs * 0.55 + padX * 2, alto = fs + padY * 2;
    let cx = p0[0] + ex * (ancho / 2 + 12), cy = p0[1] + ey * (alto / 2 + 12);
    // Que la tarjeta no quede cortada por el borde del lienzo SVG (que es un
    // rectángulo fijo, no el círculo de la viñeta): se acomoda hacia adentro.
    cx = Math.max(ancho / 2 + 4, Math.min(W - ancho / 2 - 4, cx));
    cy = Math.max(alto / 2 + 4, Math.min(H - alto / 2 - 4, cy));
    const bg = document.createElementNS(ns, "rect");
    bg.setAttribute("x", cx - ancho / 2); bg.setAttribute("y", cy - alto / 2);
    bg.setAttribute("width", ancho); bg.setAttribute("height", alto); bg.setAttribute("rx", alto / 2);
    bg.setAttribute("fill", "var(--panel)"); bg.setAttribute("stroke", "var(--line)"); bg.setAttribute("stroke-width", "1");
    bg.setAttribute("filter", `url(#${sombraId})`);
    svg.appendChild(bg);
    const t = document.createElementNS(ns, "text");
    t.setAttribute("x", cx); t.setAttribute("y", cy + fs * 0.34);
    t.setAttribute("text-anchor", "middle"); t.setAttribute("font-size", fs);
    t.setAttribute("font-weight", "700"); t.setAttribute("fill", "#55606b");
    t.textContent = texto2;
    svg.appendChild(t);
  }

  // fondo
  poly([[-radioM * 1.5, -radioM * 1.5, 0], [radioM * 1.5, -radioM * 1.5, 0], [radioM * 1.5, radioM * 1.5, 0], [-radioM * 1.5, radioM * 1.5, 0]], "var(--panel)");

  // calles (la principal también, como pavimento base; la dinámica de flujos va encima)
  viasM.forEach((v) => cinta(v.puntos, pulsoAnchoVia(v.tipo), "var(--line)"));

  // Calles secundarias con nombre (no la principal): un rótulo donde cruzan la
  // escena visible, agrupando primero los tramos que OSM parte por cruce.
  const gruposSecundarios = {};
  ctx.vias.forEach((v) => {
    if (!v.nombre || v.nombre === viaPrincipal.nombre) return;
    (gruposSecundarios[v.nombre] = gruposSecundarios[v.nombre] || []).push(v);
  });
  Object.entries(gruposSecundarios).forEach(([nombre, grupoVias]) => {
    const unidos = pulsoUnirTramos(grupoVias).map(aMetros);
    if (unidos.length < 2) return;
    let mejor = unidos[0], mejorD = Infinity;
    unidos.forEach((p) => { const d = Math.hypot(p[0], p[1]); if (d < mejorD) { mejorD = d; mejor = p; } });
    if (mejorD > radioM * 0.82) return; // deja margen para que el rótulo no quede cortado por la viñeta
    rotuloSecundario(mejor, nombre);
  });

  // edificios extruidos, ordenados de más lejos a más cerca de la cámara
  edificiosM
    .map((e) => ({ ...e, prof: e.anillo.reduce((a, p) => a + p[0] + p[1], 0) / e.anillo.length }))
    .sort((a, b) => a.prof - b.prof)
    .forEach(({ anillo, altura }) => {
      // Sombra proyectada: la misma huella, corrida un poco hacia el visitante,
      // apenas encima del piso. Es lo que le da "peso" a los bloques.
      const sombraAnillo = anillo.map(([x, y]) => [x + 1.1, y + 1.1, 0.025]);
      poly(sombraAnillo, "rgba(29,29,31,0.09)");
      for (let i = 0; i < anillo.length - 1; i++) {
        const a = anillo[i], b = anillo[i + 1];
        const normalDot = -(b[1] - a[1]) + (b[0] - a[0]);
        poly([[a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], altura], [a[0], a[1], altura]], shade("#e6e9ee", normalDot >= 0 ? 0.84 : 0.95));
      }
      poly(anillo.map((p) => [p[0], p[1], altura]), "#fdfdfe", { stroke: "#c8cfd8", "stroke-width": "0.7" });
    });

  // Dinámica de flujos sobre la vía principal real: en vez de una sola cinta
  // sólida, un haz de hebras finas (como una madeja de hilos) — el grosor y
  // la opacidad de cada hebra vienen del volumen medido, así se lee de un
  // vistazo cuál sentido concentra más viajes sin perder la textura de "flujo".
  lineaDivisoria(viaPrincipalM);

  const maxVeh = Math.max(flujo.A_B.vehiculos, flujo.B_A.vehiculos) || 1;
  const anchoBase = pulsoAnchoVia(viaPrincipal.tipo);
  // Cada haz se pone en el centro de SU carril (a un cuarto del ancho total
  // desde el eje), no pegado a la línea divisoria — antes quedaban los dos tan
  // cerca del centro que se leían como uno solo compartiendo carril, y la
  // mitad de la calzada que sí les corresponde a cada sentido quedaba vacía.
  function hazDeFlujo(signo, vehiculos, color) {
    const intensidad = vehiculos / maxVeh; // 0..1
    const nHebras = 3;
    // Piso en píxeles además del cálculo en metros: con una vía angosta o una
    // escena muy abierta, 0.33 del ancho puede seguir siendo un par de
    // píxeles — muy poco para que se lean como dos carriles aparte.
    const centro = signo * Math.max(anchoBase * 0.33, 3.6 / SCALE);
    let lineaCentral = null;
    for (let h = 0; h < nHebras; h++) {
      const t = nHebras === 1 ? 0 : (h / (nHebras - 1)) * 2 - 1; // -1..1
      const offset = centro + signo * t * Math.max(anchoBase * 0.13, 1.1 / SCALE);
      const puntos = pulsoOffsetMetros(viaPrincipalM, offset);
      if (t === 0) lineaCentral = puntos;
      const grosor = (0.55 + intensidad * 0.7) * SCALE * (1 - Math.abs(t) * 0.25);
      // Aun el sentido con poco tránsito mantiene un piso de opacidad: que un
      // carril casi vacío se vea tenue está bien, que se vea inexistente no.
      const opacidad = (0.78 - Math.abs(t) * 0.2) * (0.55 + 0.45 * Math.sqrt(Math.max(intensidad, 0.08)));
      linea(puntos, color, grosor, 0.06 + h * 0.004, opacidad);
    }
    return lineaCentral || pulsoOffsetMetros(viaPrincipalM, centro);
  }
  const lineaAB = hazDeFlujo(1, flujo.A_B.vehiculos, "#257de0");
  const lineaBA = hazDeFlujo(-1, flujo.B_A.vehiculos, "#f47230");
  // Las puntas de los dos sentidos van intercaladas a lo largo de la vía: si
  // caen a la misma altura se leen como un par de flechas enfrentadas, y lo que
  // se quiere mostrar es que son dos corrientes recorriendo la calle.
  [0.22, 0.62].forEach((prop) => {
    const pAB = pulsoPosEnPolilinea(lineaAB, prop);
    flecha(pAB.x, pAB.y, 0.12, pAB.ang, "#257de0");
  });
  [0.22, 0.62].forEach((prop) => {
    const pBA = pulsoPosEnPolilinea(lineaBA, 1 - (prop + 0.18));
    flecha(pBA.x, pBA.y, 0.12, pBA.ang + Math.PI, "#f47230");
  });

  // Letreros direccionales en los dos extremos visibles de la vía principal
  // ("hacia San José", "hacia Pavas"): el rumbo real de cada extremo decide
  // cuál letrero le corresponde, así que funciona sin importar cómo quedó
  // orientado este vuelo en particular.
  if (ctx.letreros && ctx.letreros.length && viaPrincipalM.length > 1) {
    const extremos = [
      { p: viaPrincipalM[0], vecino: viaPrincipalM[1] },
      { p: viaPrincipalM[viaPrincipalM.length - 1], vecino: viaPrincipalM[viaPrincipalM.length - 2] },
    ];
    extremos.forEach(({ p, vecino }) => {
      const [xReal, yReal] = invRotar(p[0], p[1]);
      const rumboReal = ((Math.atan2(xReal, yReal) * 180) / Math.PI + 360) % 360;
      const letrero = pulsoLetreroParaRumbo(ctx.letreros, rumboReal);
      if (!letrero) return;
      const dx = p[0] - vecino[0], dy = p[1] - vecino[1];
      const len = Math.hypot(dx, dy) || 1;
      letreroDireccion(p, [dx / len, dy / len], letrero.texto);
    });
  }

  if (conflicto) {
    const c = pulsoPosEnPolilinea(viaPrincipalM, conflicto.t_prop_s / duracionS);
    const [gx, gy] = iso(c.x, c.y, 0.15);
    const topeY = gy - 46, r = 11;
    const pole = document.createElementNS(ns, "line");
    pole.setAttribute("x1", gx); pole.setAttribute("y1", gy); pole.setAttribute("x2", gx); pole.setAttribute("y2", topeY);
    pole.setAttribute("stroke", "#ec4647"); pole.setAttribute("stroke-width", "2.5");
    grupo.appendChild(pole);
    const head = document.createElementNS(ns, "circle");
    head.setAttribute("cx", gx); head.setAttribute("cy", topeY - r * 0.7); head.setAttribute("r", r);
    head.setAttribute("fill", "#ec4647"); head.setAttribute("stroke", "white"); head.setAttribute("stroke-width", "2.5");
    head.setAttribute("filter", `url(#${sombraId})`);
    grupo.appendChild(head);
    const excl = document.createElementNS(ns, "text");
    excl.setAttribute("x", gx); excl.setAttribute("y", topeY - r * 0.7 + 4.5);
    excl.setAttribute("text-anchor", "middle"); excl.setAttribute("font-size", "12"); excl.setAttribute("font-weight", "800"); excl.setAttribute("fill", "white");
    excl.textContent = "!";
    grupo.appendChild(excl);
  }

  // Tarjeta de leyenda (esquina superior izquierda, flotando sobre el diagrama,
  // con sombra suave): mismo lenguaje visual que las referencias — swatch,
  // etiqueta, valor — y las mismas insignias A/B de la foto y la tabla.
  function fila(cy, color, relleno, textoPrincipal, textoSecundario) {
    const sw = document.createElementNS(ns, "rect");
    sw.setAttribute("x", 18); sw.setAttribute("y", cy - 7); sw.setAttribute("width", 14); sw.setAttribute("height", 14); sw.setAttribute("rx", 4);
    sw.setAttribute("fill", relleno ? color : "var(--panel)"); sw.setAttribute("stroke", color); sw.setAttribute("stroke-width", "1.6");
    svg.appendChild(sw);
    const t1 = document.createElementNS(ns, "text");
    t1.setAttribute("x", 40); t1.setAttribute("y", cy - 0.5); t1.setAttribute("font-size", "12.5");
    t1.setAttribute("font-weight", "700"); t1.setAttribute("fill", "var(--ink)");
    t1.textContent = textoPrincipal;
    svg.appendChild(t1);
    if (textoSecundario) {
      const t2 = document.createElementNS(ns, "text");
      t2.setAttribute("x", 40); t2.setAttribute("y", cy + 14); t2.setAttribute("font-size", "11");
      t2.setAttribute("fill", "#6b7280");
      t2.textContent = textoSecundario;
      svg.appendChild(t2);
    }
  }
  const filas = [
    { color: "#257de0", relleno: true, principal: `A → B  ·  ${pulsoFmtNum(flujo.A_B.vehiculos)} vehículos`, secundario: `${flujo.A_B.velocidad_kmh} km/h promedio` },
    { color: "#f47230", relleno: true, principal: `B → A  ·  ${pulsoFmtNum(flujo.B_A.vehiculos)} vehículos`, secundario: `${flujo.B_A.velocidad_kmh} km/h promedio` },
  ];
  if (conflicto) filas.push({ color: "#ec4647", relleno: true, principal: "Conflicto peatón–vehículo", secundario: null });
  // Encabezado con el nombre real de la calle, cuando OSM lo trae.
  const titulo = viaPrincipal.nombre || null;
  const altoTitulo = titulo ? 26 : 0;
  const altoFila = 34, altoTarjeta = 18 + altoTitulo + filas.length * altoFila + 6;
  const anchoTarjeta = Math.max(232, titulo ? titulo.length * 7.1 + 36 : 0);
  const tarjeta = document.createElementNS(ns, "rect");
  tarjeta.setAttribute("x", 10); tarjeta.setAttribute("y", 10); tarjeta.setAttribute("width", anchoTarjeta); tarjeta.setAttribute("height", altoTarjeta);
  tarjeta.setAttribute("rx", 12); tarjeta.setAttribute("fill", "var(--panel)"); tarjeta.setAttribute("stroke", "var(--line)"); tarjeta.setAttribute("stroke-width", "1");
  tarjeta.setAttribute("filter", `url(#${sombraId})`);
  svg.appendChild(tarjeta);
  if (titulo) {
    const t = document.createElementNS(ns, "text");
    t.setAttribute("x", 18); t.setAttribute("y", 10 + 24);
    t.setAttribute("font-size", "13.5"); t.setAttribute("font-weight", "800"); t.setAttribute("fill", "var(--ink)");
    t.textContent = titulo;
    svg.appendChild(t);
    const linea = document.createElementNS(ns, "line");
    linea.setAttribute("x1", 18); linea.setAttribute("x2", 10 + anchoTarjeta - 8);
    linea.setAttribute("y1", 10 + 34); linea.setAttribute("y2", 10 + 34);
    linea.setAttribute("stroke", "#eceef1"); linea.setAttribute("stroke-width", "1");
    svg.appendChild(linea);
  }
  filas.forEach((f, i) => fila(10 + 22 + altoTitulo + i * altoFila, f.color, f.relleno, f.principal, f.secundario));

  // Barra de escala real: a un arquitecto le interesa el tamaño real de lo
  // que está viendo, no solo la forma. 20 metros, medidos en la misma escala
  // que usa el resto del diagrama.
  const escalaM = radioM > 140 ? 50 : radioM > 60 ? 20 : 10;
  const escalaPx = escalaM * SCALE;
  const esX = 18, esY = 10 + altoTarjeta + 22;
  [esX, esX + escalaPx].forEach((x) => {
    const tick = document.createElementNS(ns, "line");
    tick.setAttribute("x1", x); tick.setAttribute("y1", esY - 4); tick.setAttribute("x2", x); tick.setAttribute("y2", esY + 4);
    tick.setAttribute("stroke", "#7a8591"); tick.setAttribute("stroke-width", "1.4");
    svg.appendChild(tick);
  });
  const esLinea = document.createElementNS(ns, "line");
  esLinea.setAttribute("x1", esX); esLinea.setAttribute("y1", esY); esLinea.setAttribute("x2", esX + escalaPx); esLinea.setAttribute("y2", esY);
  esLinea.setAttribute("stroke", "#7a8591"); esLinea.setAttribute("stroke-width", "1.4");
  svg.appendChild(esLinea);
  const esTexto = document.createElementNS(ns, "text");
  esTexto.setAttribute("x", esX + escalaPx + 8); esTexto.setAttribute("y", esY + 4);
  esTexto.setAttribute("font-size", "11"); esTexto.setAttribute("fill", "#7a8591"); esTexto.setAttribute("font-weight", "600");
  esTexto.textContent = `${escalaM} m`;
  svg.appendChild(esTexto);

  // Borde tenue de la viñeta, para que el recorte circular se lea como intencional.
  const aro = document.createElementNS(ns, "circle");
  aro.setAttribute("cx", ORIGIN_X); aro.setAttribute("cy", centroClipY); aro.setAttribute("r", radioPx);
  aro.setAttribute("fill", "none"); aro.setAttribute("stroke", "var(--line)"); aro.setAttribute("stroke-width", "1.5");
  svg.appendChild(aro);

  // Brújula: hacia dónde cae el norte geográfico real en esta proyección. El
  // plano puede girar para calzar con el video, pero esta flecha no miente.
  const norteRotado = rotar(0, 6);
  const base = iso(0, 0, 0), puntaN = iso(norteRotado[0], norteRotado[1], 0);
  const dx = puntaN[0] - base[0], dy = puntaN[1] - base[1], len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const cx = W - 62, cy = H - 52, rB = 26;
  const disco = document.createElementNS(ns, "circle");
  disco.setAttribute("cx", cx); disco.setAttribute("cy", cy); disco.setAttribute("r", rB);
  disco.setAttribute("fill", "var(--panel)"); disco.setAttribute("stroke", "var(--line)"); disco.setAttribute("stroke-width", "1.5");
  disco.setAttribute("filter", `url(#${sombraId})`);
  svg.appendChild(disco);
  const nLinea = document.createElementNS(ns, "line");
  nLinea.setAttribute("x1", cx - ux * rB * 0.55); nLinea.setAttribute("y1", cy - uy * rB * 0.55);
  nLinea.setAttribute("x2", cx + ux * rB * 0.45); nLinea.setAttribute("y2", cy + uy * rB * 0.45);
  nLinea.setAttribute("stroke", "#7a8591"); nLinea.setAttribute("stroke-width", "2.2"); nLinea.setAttribute("stroke-linecap", "round");
  svg.appendChild(nLinea);
  const pa = [cx + ux * rB * 0.62, cy + uy * rB * 0.62];
  const pb = [cx + ux * rB * 0.2 - uy * 5.5, cy + uy * rB * 0.2 + ux * 5.5];
  const pc = [cx + ux * rB * 0.2 + uy * 5.5, cy + uy * rB * 0.2 - ux * 5.5];
  const nCabeza = document.createElementNS(ns, "polygon");
  nCabeza.setAttribute("points", `${pa.join(",")} ${pb.join(",")} ${pc.join(",")}`);
  nCabeza.setAttribute("fill", "#7a8591");
  svg.appendChild(nCabeza);
  const nTexto = document.createElementNS(ns, "text");
  nTexto.setAttribute("x", cx + ux * rB * 0.88); nTexto.setAttribute("y", cy + uy * rB * 0.88 + 4);
  nTexto.setAttribute("text-anchor", "middle"); nTexto.setAttribute("font-size", "11.5");
  nTexto.setAttribute("font-weight", "800"); nTexto.setAttribute("fill", "#7a8591");
  nTexto.textContent = "N";
  svg.appendChild(nTexto);
}

// Punto de entrada: trae el contexto real (archivo fijo del punto, o Overpass
// si todavía no se capturó) y dibuja el isométrico. Devuelve qué vía se dibujó,
// para que el reporte pueda nombrarla.
async function pulsoDibujarFlujoIsometricoReal(svg, lat, lng, flujo, conflicto, duracionS, idPunto, rumboArribaDeg, rumboAB) {
  const radio = 70; // metros de contexto alrededor del punto
  const ctx = await pulsoObtenerContextoVial(lat, lng, idPunto, radio); // puede lanzar — lo maneja quien llama

  // Si al dar de alta el punto se confirmó cuál es la vía principal (con
  // capturar-contexto.html), se usa esa directamente en vez de adivinarla de
  // nuevo cada vez: es más confiable que cualquier heurística automática.
  let elegida = null;
  if (ctx.viaPrincipalNombre) {
    elegida = ctx.vias.find((v) => v.nombre === ctx.viaPrincipalNombre) || null;
  }
  if (!elegida) elegida = pulsoViaDeLaMedicion(ctx.vias, lat, lng, rumboAB);
  if (!elegida) throw new Error("No se identificó una vía principal cerca del punto");

  // Se reconstruye la calle completa a partir de todos sus tramos, para que la
  // línea de flujo cruce toda la escena y no un solo tramo entre esquinas.
  const tramos = elegida.nombre ? ctx.vias.filter((v) => v.nombre === elegida.nombre) : [elegida];
  const viaPrincipal = { ...elegida, puntos: pulsoUnirTramos(tramos) };

  pulsoDibujarIsometricoReal(svg, ctx, viaPrincipal, flujo, conflicto, duracionS, { lat, lng }, rumboArribaDeg, rumboAB);
  return { nombreVia: elegida.nombre || null, tipoVia: elegida.tipo || null, edificios: ctx.edificios.length };
}
