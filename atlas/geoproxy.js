/* Worker del tablero municipal. Sirve los archivos estáticos (binding ASSETS) y agrega dos
   endpoints para las capas del SNIT/CNE/SINAC:

     /geoproxy?url=<URL de geoservicio>                      caché de borde, una hora
     /capas/snapshot?capa=<id>&canton=<cod>&url=<...>        copia guardada en R2, ~un mes

   Para qué: el navegador no puede pedir directo las capas del SNIT/CNE/SINAC porque esos
   servidores no habilitan CORS, y algunos son solo http (contenido mixto, bloqueado en una
   página https). El proxy las pide desde el Worker (mismo origen, https) y las devuelve con
   las cabeceras CORS puestas. NO es un proxy abierto: solo deja pasar GET a una lista fija de
   servidores de geoservicios oficiales — la misma lista vale para los dos endpoints. */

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

/* Algunos de estos geoservicios, cuando la consulta les pesa demasiado (un cantón grande
   contra una capa nacional pesada, como cobertura forestal en Talamanca), no responden con
   un error HTTP: responden 200 OK con un cuerpo de texto tipo "ERROR :(" — un mensaje de
   error del propio geoservicio, pero disfrazado de éxito. Sin este chequeo, upstream.ok
   es true, el proxy lo trata como dato bueno, y en /capas/snapshot ese texto de error queda
   guardado en R2 como si fuera la capa — sirviéndose como "fresca" hasta por un mes.
   Se detectó así: M1.2.02 (Cobertura forestal) salía vacío en Talamanca, y el cuerpo
   guardado resultó ser justo ese texto de 8 bytes.
   Esto solo aplica a respuestas que dicen ser JSON: una COG o una tesela de ArcGIS no son
   JSON y no deben pasar por este chequeo. */
function cuerpoValido(buf, tipo) {
  if (!/json/i.test(tipo || "")) return true;
  if (!buf || buf.byteLength === 0) return false;
  try {
    JSON.parse(new TextDecoder().decode(buf));
    return true;
  } catch {
    return false;
  }
}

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
    // "cacheEverything" aquí (además del cache.put explícito de más abajo) hacía que un 200
    // engañoso (ver cuerpoValido) quedara cacheado por Cloudflare a nivel de subpedido, por
    // fuera del control de este código: aunque cuerpoValido diga que no es válido y nunca se
    // llame a cache.put, ese subpedido ya había quedado guardado igual. Por eso ya no se usa
    // — el cache.put explícito de abajo, que sí revisa validez primero, alcanza para el mismo
    // efecto (servir rápido la segunda vez) sin ese agujero.
    upstream = await fetch(u.toString(), { method: "GET", headers: cabeceras });
  } catch (e) {
    return new Response(`No se pudo contactar el geoservicio: ${e}`, { status: 502, headers: CORS });
  }

  const tipo = upstream.headers.get("content-type") || "application/json";
  const cuerpo = await upstream.arrayBuffer();
  // Algunos geoservicios responden 200 OK con un cuerpo de error de texto (p. ej. "ERROR :(")
  // cuando la consulta les pesa demasiado — no es un fallo HTTP, así que sin este chequeo
  // quedaría cacheado una hora como si fuera la capa de verdad. Se trata como si el
  // geoservicio hubiera fallado: no se cachea y se devuelve 502 en vez del 200 engañoso.
  const valido = cuerpoValido(cuerpo, tipo);
  // El relieve sombreado no cambia nunca: se guarda un mes, así la segunda lámina del mismo
  // cantón sale al instante. Las capas del SNIT sí se revisan cada hora.
  const vida = /arcgisonline\.com$/.test(u.hostname) ? 2592000 : 3600;
  const cabecerasResp = {
    ...CORS,
    "content-type": tipo,
    "cache-control": valido ? `public, max-age=${vida}` : "no-store",
    // Sin esto el lector de COG del navegador no sabe que puede pedir por rango.
    "access-control-expose-headers": "content-range, content-length, accept-ranges",
    "accept-ranges": upstream.headers.get("accept-ranges") || "bytes",
  };
  const contentRange = upstream.headers.get("content-range");
  if (contentRange) cabecerasResp["content-range"] = contentRange;

  const resp = new Response(cuerpo, { status: valido ? upstream.status : 502, headers: cabecerasResp });
  if (upstream.ok && valido && !rango) {
    // Guarda en cache de borde sin bloquear la respuesta.
    cache.put(claveCache, resp.clone());
  }
  return resp;
}

/* Copia guardada (R2) de las capas del gobierno que se piden por cantón.

   El problema que resuelve: 49 de las capas del atlas se piden en vivo, cantón por cantón,
   a 18 servidores distintos del gobierno (SNIT, CNE, MAG, Dirección de Agua, etc.). El caché
   de borde de /geoproxy de arriba solo dura una hora, así que si esos servidores están
   lentos o caídos, el atlas también se ve lento o caído, y se les pide lo mismo una y otra vez.

   Esta copia es más duradera: vive en R2 (binding CAPAS) y se refresca sola, cantón por
   cantón, la primera vez que alguien la pide después de que pasó más de un mes desde la
   última vez — "el robot mensual" no es un cron a ciegas, es que cada pedido revisa su
   propia fecha y decide si ya le toca. Mientras tanto, responde desde la copia guardada:
   más rápido, y sigue funcionando aunque el servidor del gobierno esté caído.

   GET /capas/snapshot?capa=<id>&canton=<código DTA, 3 dígitos>&url=<fuente original>
     - capa y canton arman la llave de guardado en R2 (capas/<canton>/<capa>.bin).
     - url es de dónde se trae el dato la primera vez o cuando toca refrescar; tiene que
       ser uno de los mismos servidores de la lista de arriba (HOSTS_PERMITIDOS) o un
       servicio de ArcGIS.
     - &forzar=1 ignora la copia guardada y vuelve a pedir ya mismo, aunque no haya pasado
       un mes (lo usa el botón "Actualizar ahora" del atlas).

   Si el pedido en vivo falla y hay una copia guardada (aunque esté vieja), se devuelve esa
   en vez de un error: una respuesta desactualizada es mejor que ninguna. La cabecera
   x-capas-estado dice cuál de los tres casos fue: fresca | guardada | guardada-vieja. */
const UN_MES_MS = 32 * 24 * 3600 * 1000; // con holgura sobre 30 días, para no refrescar de más

function claveCapas(capa, canton) {
  // Los dos tienen que ser slugs/códigos simples: así no se puede usar esto para escribir
  // en rutas arbitrarias del balde.
  if (!/^[a-z0-9-]{1,80}$/.test(capa || "") || !/^\d{3}$/.test(canton || "")) return null;
  return `capas/${canton}/${capa}.bin`;
}

/* Algunos WFS (p. ej. cobertura forestal en Talamanca, el cantón más grande del país) no
   fallan con un código de error cuando la consulta es demasiado pesada: se cuelgan y
   responden 200 con "ERROR :(" (ver cuerpoValido arriba). El parámetro count=150000 ya
   limita la CANTIDAD de features, pero en un cantón enorme y montañoso los polígonos de
   bosque tienen tantos vértices que el geoservicio igual no los arma a tiempo. La salida:
   si el pedido entero falla, se parte el bbox en 4 cuadrantes y se pide cada uno por
   separado (un cuarto del área cada uno, mucho más liviano) y se juntan los features.
   Si algún cuadrante también falla, se intenta partirlo de nuevo, hasta un límite de
   profundidad para no encadenar pedidos para siempre contra un servidor que ya está mal. */
function bboxDeUrl(cadena) {
  const m = /[?&]bbox=(-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)(?:,[^&]*)?/.exec(cadena);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
}
function urlConBboxReemplazado(cadena, [minx, miny, maxx, maxy]) {
  return cadena.replace(
    /([?&]bbox=)-?[\d.]+,-?[\d.]+,-?[\d.]+,-?[\d.]+((?:,[^&]*)?)/,
    `$1${minx},${miny},${maxx},${maxy}$2`
  );
}
function cuadrantes([minx, miny, maxx, maxy]) {
  const mx = (minx + maxx) / 2, my = (miny + maxy) / 2;
  return [
    [minx, miny, mx, my], [mx, miny, maxx, my],
    [minx, my, mx, maxy], [mx, my, maxx, maxy],
  ];
}
async function pedirConReintentoPorCuadrantes(destino, profundidad) {
  let upstream;
  try {
    upstream = await fetch(destino, { headers: { accept: "application/json, */*" } });
  } catch {
    return null;
  }
  const tipo = upstream.headers.get("content-type") || "application/json";
  const cuerpo = await upstream.arrayBuffer();
  if (upstream.ok && cuerpoValido(cuerpo, tipo)) return { tipo, cuerpo };
  if (profundidad <= 0) return null;

  const bbox = bboxDeUrl(destino);
  if (!bbox) return null; // no hay bbox que partir (p. ej. capas sin filtrar_canton)

  const partes = await Promise.all(
    cuadrantes(bbox).map((c) => pedirConReintentoPorCuadrantes(urlConBboxReemplazado(destino, c), profundidad - 1))
  );
  if (partes.some((p) => !p)) return null; // un cuadrante falló incluso partido: no se arma a medias

  const features = [];
  let tipoFinal = "application/json";
  for (const p of partes) {
    try {
      const j = JSON.parse(new TextDecoder().decode(p.cuerpo));
      if (Array.isArray(j.features)) features.push(...j.features);
      tipoFinal = p.tipo;
    } catch {
      return null;
    }
  }
  const fc = { type: "FeatureCollection", features };
  return { tipo: tipoFinal, cuerpo: new TextEncoder().encode(JSON.stringify(fc)).buffer };
}

async function capasSnapshot(url, request, env) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "GET") return new Response("Solo GET", { status: 405, headers: CORS });
  if (!env.CAPAS) return new Response("Falta configurar el almacenamiento de capas (R2) en este Worker.", { status: 503, headers: CORS });

  const capa = url.searchParams.get("capa") || "";
  const canton = url.searchParams.get("canton") || "";
  const destino = url.searchParams.get("url") || "";
  const forzar = url.searchParams.get("forzar") === "1";

  const llave = claveCapas(capa, canton);
  if (!llave || !destino) return new Response("Faltan o no son válidos: capa, canton o url.", { status: 400, headers: CORS });

  let u;
  try { u = new URL(destino); } catch { return new Response("URL inválida", { status: 400, headers: CORS }); }
  const esArcGIS = /(^|\.)arcgis\.com$/.test(u.hostname) || /(^|\.)arcgisonline\.com$/.test(u.hostname);
  if (!HOSTS_PERMITIDOS.has(u.hostname) && !esArcGIS) {
    return new Response(`Host no permitido: ${u.hostname}`, { status: 403, headers: CORS });
  }

  const guardado = await env.CAPAS.get(llave);
  const fechaGuardado = guardado && guardado.customMetadata && guardado.customMetadata.actualizado;
  // Se lee el cuerpo guardado una sola vez (R2Object.arrayBuffer() no se puede releer) y se
  // valida: algunos geoservicios responden 200 OK con un texto de error (p. ej. "ERROR :(")
  // en vez de un código de error HTTP, y ese texto pudo quedar guardado en R2 como si fuera
  // la capa de verdad, antes de que existiera este chequeo. Si lo guardado no es válido, no
  // cuenta como "fresca" ni como respaldo ("guardada-vieja"), así que el próximo pedido
  // vuelve a intentar en vivo — esto autorepara cualquier capa que haya quedado así.
  const tipoGuardado = (guardado && guardado.httpMetadata && guardado.httpMetadata.contentType) || "application/json";
  const cuerpoGuardado = guardado ? await guardado.arrayBuffer() : null;
  const guardadoValido = guardado && cuerpoValido(cuerpoGuardado, tipoGuardado);
  const fresca = !forzar && fechaGuardado && guardadoValido && (Date.now() - new Date(fechaGuardado).getTime()) < UN_MES_MS;

  const respuestaGuardada = (estado) => new Response(cuerpoGuardado, {
    headers: { ...CORS, "content-type": tipoGuardado, "x-capas-estado": estado, "x-capas-fecha": fechaGuardado || "", "cache-control": "no-store" },
  });

  if (fresca) return respuestaGuardada("guardada");

  // Profundidad 2: si el pedido entero falla, se parte en 4 cuadrantes (4^1); si alguno de
  // esos también falla, se vuelve a partir (hasta 4^2 = 16 pedacitos en el peor caso) antes
  // de darse por vencido. De ahí para abajo un cuadrante ya es chico y si igual falla es
  // que el geoservicio está realmente caído, no que el pedido era muy pesado.
  const resultado = await pedirConReintentoPorCuadrantes(u.toString(), 2);
  if (!resultado) {
    if (guardadoValido) return respuestaGuardada("guardada-vieja");
    return new Response("El geoservicio no respondió con datos válidos (ni entero ni partido en cuadrantes).", { status: 502, headers: CORS });
  }
  const { tipo, cuerpo } = resultado;
  const ahora = new Date().toISOString();
  await env.CAPAS.put(llave, cuerpo, {
    httpMetadata: { contentType: tipo },
    customMetadata: { actualizado: ahora, capa, canton },
  });

  return new Response(cuerpo, {
    headers: { ...CORS, "content-type": tipo, "x-capas-estado": "fresca", "x-capas-fecha": ahora, "cache-control": "no-store" },
  });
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

// La Matriz PR (bloques/componentes/mapas, insumos I01-I32, geoservicios revisados) ya no
// se ve dentro del Atlas: vive como pestaña de información en el admin de toda la familia
// (planoexactocr.com/admin.html), en otro dominio. Como no inicia sesión de atlas, necesita
// esta ruta pública — igual que /api/escudos — para que el admin la pueda leer con fetch().
async function apiMatriz(url, request, env) {
  const cors = corsPara(request);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "GET") return new Response("Solo GET", { status: 405, headers: cors });

  const base = new URL("/datos/matriz_pr.json", url.origin);
  const datos = await env.ASSETS.fetch(new Request(base)).then((r) => r.json()).catch(() => null);
  if (!datos) {
    return new Response(JSON.stringify({ error: "No se pudo leer la Matriz PR" }), {
      status: 500, headers: { ...cors, "content-type": "application/json" },
    });
  }

  return new Response(JSON.stringify(datos), {
    headers: { ...cors, "content-type": "application/json", "cache-control": "public, max-age=3600" },
  });
}

// ---------- Acceso por correo (sin contraseña), con activación manual ----------
// /geoproxy, /api/escudos y /api/matriz quedan públicos a propósito: los usan otras apps de
// la familia. Todo lo demás del Atlas pasa por el candado. La lógica y las pantallas viven en
// ../app-acceso.js, compartidas con OBSERVA, PULSO y Calibrador.
import { initDB, manejarAcceso, exigirCuenta } from "../app-acceso.js";

const CFG = {
  app: "atlas",
  cookie: "atlas_u",
  marca: "ATLAS",
  etiqueta: "ATLAS",
  acento: "ocre",
  icono: "correo-icono-atlas.png",
  sub: "Atlas municipal de PlanoExacto.",
};

/* ---------- base propia de capas nacionales ----------

   Lee lo que dejó el robot mensual (scripts/recolectar_capas.py): una copia COMPLETA de cada
   capa oficial, con su historial. La diferencia con /capas/snapshot es de fondo:

   - /capas/snapshot guarda pedacitos por cantón, y solo se actualiza cuando alguien abre ese
     cantón. Si el servidor del gobierno está caído el día que alguien lo abre por primera
     vez, no hay nada que mostrar.
   - /capas/nacional sirve una copia del país entero que ya está guardada de antes, revisada
     una vez al mes. El servidor del gobierno puede estar caído una semana y al Atlas le da
     igual.

   GET /capas/catalogo              qué capas hay, de qué fecha es cada una y su historial
   GET /capas/nacional?capa=<slug>  la versión vigente de esa capa
       &bbox=minx,miny,maxx,maxy    opcional: solo lo que cae en ese rectángulo (el Atlas lo
                                    usa para pedir un cantón sin bajarse el país entero)
       &fecha=<AAAA-MM-DD>          opcional: una versión del historial en vez de la vigente */

async function capasCatalogo(request, env) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (!env.CAPAS) return new Response("Falta configurar el almacenamiento de capas (R2).", { status: 503, headers: CORS });
  const obj = await env.CAPAS.get("nacional/catalogo.json");
  if (!obj) {
    return new Response(JSON.stringify({
      capas: {},
      aviso: "Todavía no se ha recolectado ninguna capa. El robot mensual corre el día 1; " +
             "se puede disparar a mano desde GitHub Actions (workflow 'Recolectar capas oficiales').",
    }), { headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" } });
  }
  return new Response(obj.body, {
    headers: { ...CORS, "content-type": "application/json", "cache-control": "public, max-age=3600" },
  });
}

// Deja solo lo que toca el rectángulo pedido. Se compara contra la caja de cada elemento, no
// contra su forma exacta: es una criba barata para no mandar el país entero, y un polígono de
// más en el borde no molesta (el Atlas igual recorta al contorno del cantón al dibujar).
function dentroDeBbox(geom, [minx, miny, maxx, maxy]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const ver = (c) => {
    if (typeof c[0] === "number") {
      if (c[0] < x0) x0 = c[0];
      if (c[0] > x1) x1 = c[0];
      if (c[1] < y0) y0 = c[1];
      if (c[1] > y1) y1 = c[1];
      return;
    }
    for (const sub of c) ver(sub);
  };
  if (!geom || !geom.coordinates) return false;
  ver(geom.coordinates);
  return x0 <= maxx && x1 >= minx && y0 <= maxy && y1 >= miny;
}

async function capasNacional(url, request, env) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (!env.CAPAS) return new Response("Falta configurar el almacenamiento de capas (R2).", { status: 503, headers: CORS });

  const capa = (url.searchParams.get("capa") || "").trim();
  if (!/^[a-z0-9-]{2,60}$/.test(capa)) {
    return new Response("Falta 'capa' o no es un nombre válido.", { status: 400, headers: CORS });
  }
  const fecha = (url.searchParams.get("fecha") || "").trim();
  if (fecha && !/^\d{4}-\d{2}-\d{2}(-\d+)?$/.test(fecha)) {
    return new Response("'fecha' debe ser AAAA-MM-DD.", { status: 400, headers: CORS });
  }
  const clave = fecha
    ? `nacional/${capa}/historial/${fecha}.geojson.gz`
    : `nacional/${capa}/actual.geojson.gz`;

  const obj = await env.CAPAS.get(clave);
  if (!obj) {
    return new Response(
      `Esa capa todavía no está en la base propia (${clave}). Mientras tanto el Atlas la ` +
      `sigue pidiendo en vivo al geoservicio.`,
      { status: 404, headers: CORS });
  }

  const bbox = (url.searchParams.get("bbox") || "").split(",").map(Number);
  const pedirCaja = bbox.length === 4 && bbox.every((n) => Number.isFinite(n));

  // Sin recorte se devuelve el archivo tal cual viene de R2, comprimido: el navegador lo
  // descomprime solo y no hay que abrirlo acá (una capa nacional no cabe cómoda en la
  // memoria de un Worker, así que cuanto menos se toque, mejor).
  if (!pedirCaja) {
    return new Response(obj.body, {
      headers: {
        ...CORS, "content-type": "application/geo+json", "content-encoding": "gzip",
        "cache-control": "public, max-age=86400",
        "x-capas-origen": "base-propia", "x-capas-clave": clave,
      },
    });
  }

  // Con recorte sí hay que abrirlo. DecompressionStream evita tener el archivo comprimido y
  // descomprimido a la vez en memoria.
  let fc;
  try {
    const texto = await new Response(obj.body.pipeThrough(new DecompressionStream("gzip"))).text();
    fc = JSON.parse(texto);
  } catch (e) {
    return new Response(`No se pudo leer la copia guardada de ${capa}: ${e}`, { status: 500, headers: CORS });
  }
  const dentro = (fc.features || []).filter((f) => dentroDeBbox(f.geometry, bbox));
  return new Response(JSON.stringify({ type: "FeatureCollection", features: dentro }), {
    headers: {
      ...CORS, "content-type": "application/geo+json", "cache-control": "public, max-age=86400",
      "x-capas-origen": "base-propia", "x-capas-clave": clave,
      "x-capas-total": String((fc.features || []).length), "x-capas-devueltos": String(dentro.length),
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Rutas abiertas: proxy de capas, copia guardada de capas (R2) y base de escudos municipales.
    if (url.pathname === "/geoproxy") return geoproxy(url, request);
    if (url.pathname === "/capas/snapshot") return capasSnapshot(url, request, env);
    if (url.pathname === "/capas/catalogo") return capasCatalogo(request, env);
    if (url.pathname === "/capas/nacional") return capasNacional(url, request, env);
    if (url.pathname === "/api/escudos") return apiEscudos(url, request, env);
    if (url.pathname === "/api/matriz") return apiMatriz(url, request, env);

    if (!env.DB) return new Response("Falta la base de datos (D1).", { status: 503 });
    await initDB(env, CFG.app);

    const resp = await manejarAcceso(request, env, CFG);
    if (resp) return resp;

    const { us, redir } = await exigirCuenta(request, env, CFG);
    if (!us) return redir;
    return env.ASSETS.fetch(request);
  },
};
