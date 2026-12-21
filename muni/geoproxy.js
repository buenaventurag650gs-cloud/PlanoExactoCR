/* Worker del tablero municipal. Sirve los archivos estáticos (binding ASSETS) y agrega un
   único endpoint: /geoproxy?url=<URL de geoservicio>.

   Para qué: el navegador no puede pedir directo las capas del SNIT/CNE/SINAC porque esos
   servidores no habilitan CORS, y algunos son solo http (contenido mixto, bloqueado en una
   página https). El proxy las pide desde el Worker (mismo origen, https) y las devuelve con
   las cabeceras CORS puestas. NO es un proxy abierto: solo deja pasar GET a una lista fija de
   servidores de geoservicios oficiales. */

const HOSTS_PERMITIDOS = new Set([
  "geos.snitcr.go.cr",
  "geos1.snitcr.go.cr",
  "geos1pne.sirefor.go.cr",
  "mapas.cne.go.cr",
  "geoserver.mag.go.cr",
  "www.snitcr.go.cr",
  "snitcr.go.cr",
  // SIRI — Registro Inmobiliario (SNIT): WMS del mosaico catastral (capas catastro,
  // catastro_aldia). Sin CORS, por eso el atlas lo rasteriza a través de este proxy.
  "siri.snitcr.go.cr",
  "images.squarespace-cdn.com",   // escudos municipales (munis.cr)
  "server.arcgisonline.com",      // relieve sombreado de fondo (World Hillshade)
  "services.arcgisonline.com",    // el mismo servicio, por su otro nombre
  // Dirección de Agua (MINAE): GeoServer con acuíferos SENARA, vulnerabilidad,
  // zonas de restricción, concesiones, pozos y geología vectorial.
  "visor.da.go.cr",
  "mapas.da.go.cr",
  // CNE — geoportal SARACC (GeoNode con GeoServer detrás).
  "geoportal-saracc.cne.go.cr",
  // SINIA (MINAE) — GeoServer con FONAFIFO (Pago por Servicios Ambientales) y otras capas.
  "geodatos.sinia.go.cr",
  // COSEVI — siniestralidad vial (GeoServer). Sin CORS, necesita proxy.
  "mapas.csv.go.cr",
  // CICG (UCR) — mapa geológico (WMS). Sin CORS.
  "cicg.ucr.ac.cr",
  // LANAMME (UCR) — puentes de la red vial (ArcGIS FeatureServer público).
  "gis.lanamme.ucr.ac.cr",
  // Copernicus DEM GLO-30 en S3. Son COG, así que admiten peticiones por rango:
  // se puede leer solo la ventana del cantón sin bajar la tesela entera. El bucket
  // no manda cabeceras CORS, por eso tiene que pasar por acá y no desde el navegador.
  "copernicus-dem-30m.s3.amazonaws.com",
  // CTP — Visor de Transporte Público: paradas de autobús (servicio JSON propio, sin CORS).
  "visortp.ctp.go.cr",
  // MIVAH — ArcGIS Server propio (no es *.arcgis.com): capa de asentamientos informales.
  "sig.mivah.go.cr",
]);

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  // `range` va acá para que el navegador pueda pedir pedazos de un COG (ver más abajo).
  "access-control-allow-headers": "content-type, range",
};

async function geoproxy(url, request) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }
  if (request.method !== "GET") {
    return new Response("Solo GET", { status: 405, headers: CORS });
  }

  const destino = url.searchParams.get("url");
  if (!destino) {
    return new Response("Falta ?url=", { status: 400, headers: CORS });
  }

  let u;
  try {
    u = new URL(destino);
  } catch {
    return new Response("URL inválida", { status: 400, headers: CORS });
  }
  // Los servicios de ArcGIS viven en muchos subdominios (services1, services7, tiles…),
  // así que se permiten por sufijo en vez de listarlos uno por uno. Sigue siendo una lista
  // cerrada: cualquier otro dominio se rechaza.
  const esArcGIS = /(^|\.)arcgis\.com$/.test(u.hostname) || /(^|\.)arcgisonline\.com$/.test(u.hostname);
  if (!HOSTS_PERMITIDOS.has(u.hostname) && !esArcGIS) {
    return new Response(`Host no permitido: ${u.hostname}`, { status: 403, headers: CORS });
  }

  /* Peticiones por rango: los GeoTIFF de Copernicus son COG, o sea que se puede leer
     solo el pedazo que interesa (la ventana del cantón, o una vista general) en vez de
     bajar los 25 MB de la tesela. Esas NO se guardan en el cache de borde: la clave del
     cache es la URL y no incluye el rango, así que cachearlas devolvería los bytes
     equivocados a quien pida otro rango. */
  const rango = request.headers.get("range");

  const cache = caches.default;
  const claveCache = new Request(url.toString(), { method: "GET" });
  if (!rango) {
    const enCache = await cache.match(claveCache);
    if (enCache) return enCache;
  }

  let upstream;
  try {
    const cabeceras = { accept: "application/json, */*" };
    if (rango) cabeceras.range = rango;
    upstream = await fetch(u.toString(), {
      method: "GET",
      headers: cabeceras,
      // Los servidores del SNIT a veces tardan; el Worker tiene su propio límite.
      cf: rango ? {} : { cacheTtl: 3600, cacheEverything: true },
    });
  } catch (e) {
    return new Response(`No se pudo contactar el geoservicio: ${e}`, { status: 502, headers: CORS });
  }

  const tipo = upstream.headers.get("content-type") || "application/json";
  const cuerpo = await upstream.arrayBuffer();
  // El relieve sombreado no cambia nunca: se guarda un mes, así la segunda lámina del mismo
  // cantón sale al instante. Las capas del SNIT sí se revisan cada hora.
  const vida = /arcgisonline\.com$/.test(u.hostname) ? 2592000 : 3600;
  const cabecerasResp = {
    ...CORS,
    "content-type": tipo,
    "cache-control": `public, max-age=${vida}`,
    // Sin esto el lector de COG del navegador no sabe que puede pedir por rango.
    "access-control-expose-headers": "content-range, content-length, accept-ranges",
    "accept-ranges": upstream.headers.get("accept-ranges") || "bytes",
  };
  const contentRange = upstream.headers.get("content-range");
  if (contentRange) cabecerasResp["content-range"] = contentRange;

  const resp = new Response(cuerpo, { status: upstream.status, headers: cabecerasResp });
  if (upstream.ok && !rango) {
    // Guarda en cache de borde sin bloquear la respuesta.
    cache.put(claveCache, resp.clone());
  }
  return resp;
}

/* Base de datos de escudos municipales, abierta al resto de las apps de PlanoExactoCR.

   Los 82 escudos se identifican una sola vez acá y los demás productos del mundo privado
   (por ejemplo el calibrador de planes reguladores en calibrador.planoexactocr.com) los piden
   a este endpoint en vez de volver a armar la lista. Así, cuando se corrige un escudo viejo,
   se corrige para todos.

   - GET /api/escudos                 → { escudos: { "<cantón>": "<url>" } }
   - GET /api/escudos?canton=Mora     → { canton, url, imagen } ; `imagen` es el escudo ya
     descargado y en base64, listo para meter en un PDF sin pelear con CORS ni hotlink.

   Solo lectura y solo desde los dominios de PlanoExactoCR. */
const ORIGENES_PERMITIDOS = /^https:\/\/([a-z0-9-]+\.)?planoexactocr\.com$/;

function corsPara(request) {
  const origen = request.headers.get("origin") || "";
  if (ORIGENES_PERMITIDOS.test(origen)) {
    return { ...CORS, "access-control-allow-origin": origen, vary: "Origin" };
  }
  return CORS;
}

async function apiEscudos(url, request, env) {
  const cors = corsPara(request);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "GET") return new Response("Solo GET", { status: 405, headers: cors });

  const base = new URL("/escudos.json", url.origin);
  const doc = await env.ASSETS.fetch(new Request(base)).then((r) => r.json()).catch(() => null);
  const escudos = (doc && doc.escudos) || {};

  const canton = url.searchParams.get("canton");
  if (!canton) {
    return new Response(JSON.stringify({ n: Object.keys(escudos).length, escudos }), {
      headers: { ...cors, "content-type": "application/json", "cache-control": "public, max-age=86400" },
    });
  }

  const directo = escudos[canton];
  if (!directo) {
    return new Response(JSON.stringify({ error: `Sin escudo para el cantón "${canton}"` }), {
      status: 404, headers: { ...cors, "content-type": "application/json" },
    });
  }

  // Se devuelve también la imagen en base64: quien arma un PDF la mete tal cual.
  let imagen = null;
  try {
    const r = await fetch(directo, { cf: { cacheTtl: 86400, cacheEverything: true } });
    if (r.ok) {
      const bytes = new Uint8Array(await r.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const tipo = r.headers.get("content-type") || "image/png";
      imagen = `data:${tipo};base64,${btoa(bin)}`;
    }
  } catch { /* se devuelve solo la url */ }

  return new Response(JSON.stringify({ canton, url: directo, imagen }), {
    headers: { ...cors, "content-type": "application/json", "cache-control": "public, max-age=86400" },
  });
}

// ---------- Acceso con cuenta (correo + clave), aprobación manual ----------
import { initDB, usuarioActual, registrar, entrar, borrarSesion } from "../app-acceso.js";
const APP = "atlas", COOKIE = "atlas_u";

const pagina = (titulo, cuerpo) => `<!doctype html>
<html lang="es" data-app="pacifico">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titulo} · Atlas</title>
<link rel="icon" type="image/svg+xml" href="https://planoexactocr.com/assets/img/favicon.svg">
<link rel="stylesheet" href="https://planoexactocr.com/assets/familia.css">
<style>
  body{display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px}
  .caja{width:100%;max-width:380px}
  .caja h1{font-size:22px;margin:0 0 4px}
  .caja p.sub{color:var(--muted);margin:0 0 20px;font-size:14px}
  .campo{margin-bottom:14px}
  .campo label{display:block;font-size:13px;font-weight:600;margin-bottom:5px}
  .campo input{width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--line);font-size:15px;background:var(--panel);color:inherit}
  .btn{width:100%;padding:11px;border-radius:10px;border:none;background:var(--accent);color:var(--accent-text);font-weight:700;font-size:15px;cursor:pointer}
  .aviso{background:color-mix(in oklab, var(--accent) 10%, var(--panel));border:1px solid var(--line);border-radius:10px;padding:10px 12px;font-size:13.5px;margin-bottom:16px}
  .err{background:#fde8e8;color:#8a1f1f;border-radius:10px;padding:10px 12px;font-size:13.5px;margin-bottom:16px}
  .alt{text-align:center;margin-top:16px;font-size:13.5px}
  .alt a{color:var(--accent-text);font-weight:600;text-decoration:none}
  .wm{font-weight:800;font-size:19px;display:block;text-align:center;margin-bottom:22px;color:var(--accent-text);text-decoration:none}
</style>
</head>
<body>
<div class="caja">
  <a class="wm" href="https://planoexactocr.com/">Atlas<i>.</i></a>
  ${cuerpo}
</div>
</body>
</html>`;

function paginaEntrar({ error, volver }) {
  const v = volver ? `<input type="hidden" name="volver" value="${volver.replace(/"/g, "&quot;")}">` : "";
  return pagina("Entrar", `
    <h1>Entrar al Atlas</h1>
    <p class="sub">Atlas municipal de PlanoExacto.</p>
    ${error ? `<div class="err">${error}</div>` : ""}
    <form method="POST" action="/api/cuenta/entrar">
      ${v}
      <div class="campo"><label>Correo</label><input type="email" name="correo" required autofocus></div>
      <div class="campo"><label>Contraseña</label><input type="password" name="clave" required></div>
      <button class="btn" type="submit">Entrar</button>
    </form>
    <p class="alt">¿No tenés cuenta? <a href="/registro">Pedí acceso</a></p>
  `);
}
function paginaRegistro({ error, ok }) {
  if (ok) return pagina("Cuenta creada", `
    <h1>Listo</h1>
    <div class="aviso">Tu cuenta quedó registrada. Te avisamos por correo apenas esté activa.</div>
    <p class="alt"><a href="/entrar">Volver a entrar</a></p>
  `);
  return pagina("Pedir acceso", `
    <h1>Pedir acceso al Atlas</h1>
    <p class="sub">Tu cuenta queda pendiente hasta que la activemos.</p>
    ${error ? `<div class="err">${error}</div>` : ""}
    <form method="POST" action="/api/cuenta/crear">
      <div class="campo"><label>Nombre</label><input type="text" name="nombre"></div>
      <div class="campo"><label>Correo</label><input type="email" name="correo" required autofocus></div>
      <div class="campo"><label>Contraseña</label><input type="password" name="clave" required minlength="8"></div>
      <button class="btn" type="submit">Pedir acceso</button>
    </form>
    <p class="alt">¿Ya tenés cuenta? <a href="/entrar">Entrar</a></p>
  `);
}
async function leerForm(request) {
  const ct = request.headers.get("content-type") || "";
  if (ct.includes("application/json")) return request.json().catch(() => ({}));
  const fd = await request.formData().catch(() => null);
  if (!fd) return {};
  const o = {}; for (const [k, v] of fd.entries()) o[k] = v; return o;
}
const quiereJSON = (request) => (request.headers.get("accept") || "").includes("application/json");

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;
    if (url.pathname === "/geoproxy") {
      return geoproxy(url, request);
    }
    if (url.pathname === "/api/escudos") {
      return apiEscudos(url, request, env);
    }
    if (!env.DB) return new Response("Falta la base de datos (D1).", { status: 503 });
    await initDB(env, APP);

    if (p === "/entrar") return new Response(paginaEntrar({ volver: url.searchParams.get("volver") }), { headers: { "content-type": "text/html; charset=utf-8" } });
    if (p === "/registro") return new Response(paginaRegistro({}), { headers: { "content-type": "text/html; charset=utf-8" } });
    if (p === "/salir") return new Response(null, { status: 303, headers: { Location: "/entrar", "Set-Cookie": borrarSesion(COOKIE) } });

    if (p === "/api/cuenta/crear" && request.method === "POST") {
      const b = await leerForm(request);
      const r = await registrar(env, APP, b);
      if (quiereJSON(request)) return new Response(JSON.stringify(r), { status: r.error ? 400 : 200, headers: { "content-type": "application/json" } });
      return new Response(paginaRegistro(r.error ? { error: r.error } : { ok: true }), { status: r.error ? 400 : 200, headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (p === "/api/cuenta/entrar" && request.method === "POST") {
      const b = await leerForm(request);
      const r = await entrar(env, APP, COOKIE, b);
      if (quiereJSON(request)) return new Response(JSON.stringify(r), { status: r.error ? 401 : 200, headers: Object.assign({ "content-type": "application/json" }, r.cookie ? { "Set-Cookie": r.cookie } : {}) });
      if (r.error) return new Response(paginaEntrar({ error: r.error, volver: b.volver }), { status: 401, headers: { "content-type": "text/html; charset=utf-8" } });
      const destino = (typeof b.volver === "string" && b.volver.startsWith("/")) ? b.volver : "/";
      return new Response(null, { status: 303, headers: { Location: destino, "Set-Cookie": r.cookie } });
    }

    const us = await usuarioActual(env, APP, COOKIE, request);
    if (!us || !us.activo) {
      return new Response(null, { status: 302, headers: { Location: "/entrar?volver=" + encodeURIComponent(p + url.search) } });
    }
    return env.ASSETS.fetch(request);
  },
};
