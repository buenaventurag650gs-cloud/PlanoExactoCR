// ORDENA (by PlanoExacto) — la capa normativa nacional: los planes reguladores de Costa Rica
// leídos y traducidos a una sola escala comparable (el transecto de CALIBRA).
//
// A diferencia de las otras apps de la familia, ORDENA tiene DOS puertas:
//
//   1. La portada es PÚBLICA. El mapa nacional de estado de los planes reguladores (qué cantón
//      tiene plan, de qué año, cuán viejo) no necesita cuenta: se arma solo con el listado del
//      INVU y La Gaceta, que son públicos.
//   2. El visor normativo (la zonificación traducida a transecto, cantón por cantón) pide
//      cuenta, aprobada a mano desde planoexactocr.com/admin, igual que OBSERVA, PULSO, ATLAS,
//      CALIBRA y ESCUCHA. Toda esa lógica vive en ../app-acceso.js y lee el mismo D1 (binding DB).
//
// Además el Worker hace de intermediario con los servidores de las municipalidades (/api/capa):
// varios no mandan cabeceras CORS y algunos tardan, así que se consultan del lado del servidor
// y se guarda la respuesta en caché un rato. Ninguna geometría se publica como copia propia
// mientras la licencia de esa capa no esté verificada (ver datos/planes.json).
import { initDB, manejarAcceso, exigirCuenta } from "../app-acceso.js";

const CFG = {
  app: "ordena",
  cookie: "ordn_u",
  marca: "ORDENA",
  etiqueta: "ORDENA",
  acento: "oliva",
  icono: "correo-icono-ordena.png",
  sub: "Los planes reguladores de Costa Rica en una sola escala comparable.",
};

// Lo que se puede ver sin cuenta: la portada y lo que la portada necesita para dibujarse.
const LIBRE = new Set([
  "/",
  "/index.html",
  "/metodologia.html",
  // Cloudflare le quita la extensión a las páginas .html antes de servirlas: una visita a
  // /metodologia.html llega acá, pasa este candado, pero el propio Assets le contesta con una
  // redirección a /metodologia (sin extensión) — y esa segunda petición vuelve a pasar por este
  // mismo Worker. Sin esta línea, /metodologia (la que el navegador termina pidiendo) no estaba
  // en la lista y caía al login: por eso cualquier visitante sin cuenta que entraba a
  // Metodología veía la pantalla de "Entrar". Pasa lo mismo con "/" e "/index.html": los dos
  // están arriba porque / es a donde cae index.html después de la misma redirección.
  "/metodologia",
  // El índice costero es público a propósito: los datos son del ICT, que ya los publica
  // abiertos, y sirve de puerta de entrada (alguien busca "plan regulador Tamarindo" y cae
  // acá). Van las dos rutas, con y sin extensión, por la redirección de Cloudflare explicada
  // arriba; sin la de abajo, un visitante sin cuenta terminaría en el login.
  "/costeros.html",
  "/costeros",
  "/costeros.js",
  "/ordena.css",
  "/app.js",
  "/favicon.svg",
  "/datos/transecto.json",
  "/datos/enlaces.json",
  "/datos/actualizaciones.json",
  "/datos/costeros.json",
  // Los pide app.js para armar la ficha de cada cantón en la portada, que es gratuita. Si no
  // están acá, el Worker manda esas dos peticiones al login, app.js lo lee como "no hay datos"
  // y la ficha se dibuja sin el historial de Gacetas ni la licitación, sin dar error: con
  // sesión de administrador se ve bien y para el público no. Las dos salen de fuentes públicas
  // (el listado del INVU y SICOP), así que no hay nada que proteger.
  "/datos/gacetas.json",
  "/datos/licitaciones.json",
]);

const esLibre = (p) => LIBRE.has(p) || p.startsWith("/api/publico/") || p.startsWith("/assets/");

// De dónde se leen los datos compartidos de la familia (viven en el Worker principal).
const CASA = "https://planoexactocr.com";

// Lo único que /api/publico/ tiene permitido traer, y de dónde. Lista cerrada a propósito:
// este endpoint no debe convertirse en un portillo para leer cualquier cosa del sitio principal.
// Son los dos archivos que necesita la portada: el estado de los planes por cantón (con la
// geometría del cantón adentro) y la cédula de los 84 cantones, para agrupar por provincia.
const PUBLICO_OK = {
  "planes_reguladores.geojson": "/data/publico/planes_reguladores.geojson",
  "cantones.json": "/data/base/cantones.json",
};

const json = (o, status = 200, maxAge = 0) =>
  new Response(JSON.stringify(o), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": maxAge ? `public, max-age=${maxAge}` : "no-store",
    },
  });

// Trae un archivo del sitio principal y lo reenvía. Así la portada no depende de que
// planoexactocr.com mande cabeceras CORS hacia este subdominio.
async function traerPublico(archivo, ctx) {
  const ruta = Object.prototype.hasOwnProperty.call(PUBLICO_OK, archivo) ? PUBLICO_OK[archivo] : null;
  if (!ruta) return json({ error: "Archivo no disponible." }, 404);
  const url = CASA + ruta;
  const cache = caches.default;
  const llave = new Request(url, { method: "GET" });
  let r = await cache.match(llave);
  if (!r) {
    r = await fetch(url, { cf: { cacheTtl: 3600, cacheEverything: true } });
    if (!r.ok) return json({ error: `No se pudo leer ${archivo} (HTTP ${r.status}).` }, 502);
    r = new Response(r.body, r);
    r.headers.set("cache-control", "public, max-age=3600");
    ctx.waitUntil(cache.put(llave, r.clone()));
  }
  return r;
}

// Lee la información base de la familia (cantones.json, etc.) desde el Worker principal.
async function traerBase(archivo) {
  if (!/^[a-z0-9-]+$/.test(archivo)) return json({ error: "Nombre inválido." }, 400);
  const r = await fetch(`${CASA}/data/base/${archivo}.json`, { cf: { cacheTtl: 3600, cacheEverything: true } });
  if (!r.ok) return json({ error: `No se pudo leer ${archivo} (HTTP ${r.status}).` }, 502);
  const out = new Response(r.body, r);
  out.headers.set("cache-control", "public, max-age=3600");
  return out;
}

// ---------- área e Índice de Intensidad Urbana, del lado del servidor ----------
// Mismo cálculo que visor.js (calcularAreas + calcularIndicadores), reescrito acá para que el
// ranking nacional de la portada pueda ser público: /api/capa pide cuenta, así que la portada
// no puede consultarlo directamente. Esto SÍ se puede publicar porque no republica la
// geometría de ninguna municipalidad: solo un número derivado (el índice), igual que
// cobertura.json ya resume planes.json sin copiar ninguna capa.
function claveZ(s) {
  return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
}

function areaAnillo(anillo, latMedia) {
  const kx = 111320 * Math.cos((latMedia * Math.PI) / 180);
  const ky = 110540;
  let s = 0;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const x1 = anillo[i][0] * kx, y1 = anillo[i][1] * ky;
    const x2 = anillo[j][0] * kx, y2 = anillo[j][1] * ky;
    s += (x2 + x1) * (y2 - y1);
  }
  return Math.abs(s / 2);
}

function areaGeometria(g) {
  if (!g) return 0;
  const polis = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
  let total = 0;
  for (const poli of polis) {
    const anillo = poli[0] || [];
    const lats = anillo.map((c) => c[1]);
    const latMedia = lats.length ? lats.reduce((a, b) => a + b, 0) / lats.length : 0;
    let a = areaAnillo(anillo, latMedia);
    for (let h = 1; h < poli.length; h++) a -= areaAnillo(poli[h], latMedia);
    total += a;
  }
  return total;
}

async function traerRankingIIU(env, u, ctx) {
  const cache = caches.default;
  const llave = new Request(`${u.origin}/api/publico/ranking-iiu.json`, { method: "GET" });
  const cacheado = await cache.match(llave);
  if (cacheado) return cacheado;

  const [planes, zonas, transecto] = await Promise.all([
    env.ASSETS.fetch(new Request(`${u.origin}/datos/planes.json`)).then((r) => r.json()),
    env.ASSETS.fetch(new Request(`${u.origin}/datos/zonas.json`)).then((r) => r.json()),
    env.ASSETS.fetch(new Request(`${u.origin}/datos/transecto.json`)).then((r) => r.json()),
  ]);

  const eje = (transecto.zonas || []).filter((z) => z.id !== "ZE");
  const ejeMax = eje.length ? eje[eje.length - 1].orden : 0;
  const ordenPorId = {};
  eje.forEach((z) => { ordenPorId[z.id] = z.orden; });

  // Un plan por cantón: el de la vigencia más reciente que SÍ tenga geometría.
  // Solo PRT: un plan regulador costero (PRC) cubre una franja de playa dentro de la zona
  // restringida de la ZMT, no el cantón, así que su índice no es comparable con el de un
  // cantón entero y no puede entrar en este ranking. Sin tipo = PRT, por las entradas viejas.
  const porCanton = new Map();
  for (const pl of planes.planes || []) {
    if (!pl.geometria) continue;
    if ((pl.tipo || "PRT") !== "PRT") continue;
    const actual = porCanton.get(pl.cantonCod);
    if (!actual || (pl.vigencia?.desde || "") > (actual.vigencia?.desde || "")) porCanton.set(pl.cantonCod, pl);
  }

  const resultados = await Promise.all([...porCanton.values()].map(async (plan) => {
    const g = plan.geometria;
    if (g.tipo !== "arcgis") return null;
    const campos = ["codigo", "nombre"].map((k) => plan.campos?.[k]).filter(Boolean);
    const q = new URLSearchParams({
      where: "1=1", outFields: campos.join(","), outSR: "4326",
      returnGeometry: "true", geometryPrecision: "6", f: "geojson",
    });
    let geo;
    try {
      const resp = await fetch(`${g.servicio}/${g.capa}/query?${q}`, { signal: AbortSignal.timeout(20000) });
      if (!resp.ok) return null;
      geo = await resp.json();
      if (geo.error) return null;
    } catch (e) { return null; }

    const filasPlan = (zonas.zonas || []).filter((z) => z.plan === plan.id);
    const porCod = {}, porCodNom = {};
    filasPlan.forEach((z) => {
      porCodNom[claveZ(z.codigo) + "|" + claveZ(z.nombre)] = z;
      if (!porCod[claveZ(z.codigo)]) porCod[claveZ(z.codigo)] = z;
    });

    let areaTotal = 0, areaClasificada = 0, suma = 0;
    for (const f of geo.features || []) {
      const props = f.properties || {};
      const cod = props[plan.campos.codigo];
      const nom = plan.campos.nombre ? props[plan.campos.nombre] : "";
      const z = porCodNom[claveZ(cod) + "|" + claveZ(nom)] || porCod[claveZ(cod)] || null;
      const a = areaGeometria(f.geometry);
      areaTotal += a;
      if (!z || z.transecto == null || z.transecto === "ZE") continue;
      const orden = ordenPorId[z.transecto];
      if (orden == null) continue;
      areaClasificada += a;
      suma += a * orden;
    }

    return {
      canton: plan.canton,
      cantonCod: plan.cantonCod,
      plan: plan.id,
      iiu: areaClasificada > 0 ? suma / areaClasificada : null,
      ejeMax: ejeMax,
      pctClasificada: areaTotal ? (areaClasificada / areaTotal) * 100 : 0,
      areaTotalM2: areaTotal,
    };
  }));

  const salida = json({ generado: planes.generado, cantones: resultados.filter(Boolean) }, 200, 1800);
  ctx.waitUntil(cache.put(llave, salida.clone()));
  return salida;
}

// Consulta la zonificación de un plan contra el servidor de su municipalidad.
// El id del plan tiene que estar en datos/planes.json: no se acepta una URL suelta por
// parámetro, para que este endpoint no sirva de proxy abierto hacia cualquier servidor.
async function traerCapa(env, u, ctx) {
  const idPlan = u.searchParams.get("plan") || "";
  const planes = await (await env.ASSETS.fetch(new Request(`${u.origin}/datos/planes.json`))).json();
  const plan = (planes.planes || []).find((p) => p.id === idPlan);
  if (!plan) return json({ error: "Plan desconocido." }, 404);
  if (!plan.geometria) return json({ error: "De esa vigencia todavía no tenemos la geometría.", plan: plan.id }, 404);

  const g = plan.geometria;
  if (g.tipo !== "arcgis") return json({ error: "Tipo de servicio no soportado todavía." }, 501);

  // Solo lo que se necesita para pintar: geometría simplificada en WGS84 y los campos del plan.
  const campos = ["codigo", "nombre", "nombreAlterno"]
    .map((k) => (typeof plan.campos?.[k] === "string" ? plan.campos[k] : null))
    .filter(Boolean);
  const q = new URLSearchParams({
    where: "1=1",
    outFields: campos.join(",") || "*",
    outSR: "4326",
    returnGeometry: "true",
    geometryPrecision: "6",
    f: "geojson",
  });
  const url = `${g.servicio}/${g.capa}/query?${q}`;

  const cache = caches.default;
  const llave = new Request(`${u.origin}/api/capa?plan=${encodeURIComponent(idPlan)}`, { method: "GET" });
  let r = await cache.match(llave);
  if (r) return r;

  let resp;
  try {
    resp = await fetch(url, { signal: AbortSignal.timeout(25000) });
  } catch (e) {
    return json({ error: "El servidor de la municipalidad no respondió a tiempo.", plan: plan.id }, 504);
  }
  if (!resp.ok) return json({ error: `El servidor de la municipalidad respondió HTTP ${resp.status}.`, plan: plan.id }, 502);

  const datos = await resp.json();
  if (datos.error) return json({ error: "El servidor de la municipalidad devolvió un error.", detalle: datos.error.message || null }, 502);

  const salida = json({
    ok: true,
    plan: plan.id,
    canton: plan.canton,
    vigencia: plan.vigencia,
    gaceta: plan.gaceta,
    licencia: { publicable: plan.licencia?.publicable ?? false, verificado: plan.licencia?.verificado ?? false },
    toleranciaM: plan.toleranciaM ?? null,
    campos: { codigo: plan.campos?.codigo || null, nombre: plan.campos?.nombre || null },
    geojson: datos,
  }, 200, 1800);
  ctx.waitUntil(cache.put(llave, salida.clone()));
  return salida;
}

// Qué cantones ya tiene traducidos ORDENA. Sale de datos/planes.json, así que nunca queda
// desactualizado respecto al catálogo. Es público a propósito: dice qué cantones hay y desde
// qué vigencia, pero ninguna zona ni ningún parámetro (eso pide cuenta).
async function traerCobertura(env, u) {
  const planes = await (await env.ASSETS.fetch(new Request(`${u.origin}/datos/planes.json`))).json();
  const porCanton = new Map();
  for (const pl of planes.planes || []) {
    const actual = porCanton.get(pl.cantonCod) || {
      canton: pl.canton, cantonCod: pl.cantonCod, vigencias: 0, conGeometria: 0, desde: null,
    };
    actual.vigencias += 1;
    if (pl.geometria) actual.conGeometria += 1;
    if (!actual.desde || (pl.vigencia?.desde && pl.vigencia.desde < actual.desde)) actual.desde = pl.vigencia?.desde || actual.desde;
    porCanton.set(pl.cantonCod, actual);
  }
  return json({ generado: planes.generado, cantones: [...porCanton.values()] }, 200, 1800);
}

export default {
  async fetch(request, env, ctx) {
    if (!env.DB) return new Response("Falta la base de datos (D1).", { status: 503 });
    const u = new URL(request.url);
    const p = u.pathname;

    // Datos de la portada: públicos, antes de cualquier candado.
    if (p === "/api/publico/cobertura.json") return traerCobertura(env, u);
    if (p === "/api/publico/ranking-iiu.json") return traerRankingIIU(env, u, ctx);
    if (p.startsWith("/api/publico/")) return traerPublico(p.slice("/api/publico/".length), ctx);

    await initDB(env, CFG.app);

    // Pantallas de ingreso, enlaces de un solo uso, salida.
    const resp = await manejarAcceso(request, env, CFG);
    if (resp) return resp;

    if (esLibre(p)) return env.ASSETS.fetch(request);

    // De aquí para abajo todo pide cuenta aprobada.
    const { us, redir } = await exigirCuenta(request, env, CFG);
    if (!us) return redir;

    if (p === "/api/capa") return traerCapa(env, u, ctx);
    if (p.startsWith("/api/base/")) return traerBase(p.slice("/api/base/".length));

    return env.ASSETS.fetch(request);
  },
};
