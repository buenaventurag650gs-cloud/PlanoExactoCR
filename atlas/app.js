/* Tablero de mapas — configura los mapas oficiales (SETENA 44710 / INVU MAPRIOT) de un
   cantón y los imprime, cada uno en su lámina con título y cajetín.

   Flujo: 1) elegir cantón → 2) prender las capas base que se quieren ver → 3) marcar los
   mapas (ojito = verlo en pantalla, impresora = incluirlo en el PDF) → 4) exportar.

   Dos ideas importantes:
   - Solo se ve UN mapa temático a la vez. Al prender el ojito de otro, el anterior se apaga,
     para que la leyenda de abajo corresponda siempre a lo que se está viendo.
   - Los mapas del IFA (ejes 1 a 5) son resultados calculados: no se dibujan en pantalla,
     solo salen en el PDF. En el catálogo tienen el ojito apagado y la etiqueta "solo PDF".

   Archivos que lee:
   - capas.json            de dónde se baja cada capa (insumo)
   - mapas_oficiales.json  catálogo numerado de mapas, por eje
   - simbologia.json       color, trazo, grosor y relleno de cada capa (misma que usa el PDF)
   - escudos.json          escudo de cada municipalidad

   Las capas del SNIT/CNE/SINAC se piden por /geoproxy (mismo origen) porque esos servidores
   no habilitan CORS y algunos son solo http. Ver geoproxy.js. */
(async function () {
  'use strict';
  const $ = (id) => document.getElementById(id);

  // Servidores que hay que pedir por el proxy del Worker (los demás se piden directo).
  // OJO: geos.snitcr.go.cr se pide DIRECTO. Sí manda cabeceras CORS (verificado), y sus capas
  // 1:5mil (vías, hidrografía, curvas, límites DTA) pueden pesar varios MB por cantón —vias_5000
  // llega a ~16 MB—; pasarlas por el proxy del Worker reventaba la descarga y por eso la red
  // vial cantonal no se imprimía. Directo, el navegador las baja sin ese tope.
  const HOSTS_PROXY = new Set([
    'geos1.snitcr.go.cr', 'geos1pne.sirefor.go.cr',
    'mapas.cne.go.cr', 'geoserver.mag.go.cr', 'www.snitcr.go.cr', 'snitcr.go.cr',
    // Dirección de Agua (MINAE) y geoportal SARACC de la CNE.
    'visor.da.go.cr', 'mapas.da.go.cr', 'geoportal-saracc.cne.go.cr',
    // COSEVI, CICG geología, LANAMME puentes.
    'mapas.csv.go.cr', 'cicg.ucr.ac.cr', 'gis.lanamme.ucr.ac.cr',
    // SINIA (MINAE): GeoServer con el workspace FONAFIFO (PSA) y otras capas ambientales.
    'geodatos.sinia.go.cr',
    // Copernicus DEM GLO-30 (el bucket no manda cabeceras CORS).
    'copernicus-dem-30m.s3.amazonaws.com',
    // CTP: paradas de autobús (servicio JSON propio del visor, sin CORS).
    'visortp.ctp.go.cr',
    // MIVAH: ArcGIS Server propio (no es *.arcgis.com) — asentamientos informales.
    'sig.mivah.go.cr'
  ]);
  // Los servicios de ArcGIS (los de ArcGIS Hub y de varias instituciones) también van por
  // el proxy: son muchos subdominios (services1, services3, services7…), así que se
  // reconocen por el final del nombre en vez de listarlos uno por uno.
  const esArcGIS = (h) => /(^|\.)arcgis\.com$/.test(h) || /(^|\.)arcgisonline\.com$/.test(h);
  function viaProxy(url) {
    try {
      const h = new URL(url).hostname;
      if (HOSTS_PROXY.has(h) || esArcGIS(h)) return '/geoproxy?url=' + encodeURIComponent(url);
    } catch (e) { /* url relativa */ }
    return url;
  }

  // Capas que se piden por cantón (filtrar_canton en capas.json): en vez del proxy de una
  // hora, van por la copia guardada en R2 (ver /capas/snapshot en geoproxy.js), que dura
  // ~un mes y sigue respondiendo aunque el servidor del gobierno esté caído. "fuenteId" es
  // fuente_id de capas.json (slug estable, compartido entre capas que vienen del mismo
  // archivo); "codCanton" es el código DTA de 3 dígitos.
  function viaSnapshot(fuenteId, codCanton, url) {
    return '/capas/snapshot?capa=' + encodeURIComponent(fuenteId) +
      '&canton=' + encodeURIComponent(codCanton) +
      '&url=' + encodeURIComponent(url) +
      (forzarActualizarCapas ? '&forzar=1' : '');
  }
  // El botón "Actualizar capas de este cantón" lo prende por un instante: fuerza que la
  // próxima tanda de capas ignore la copia guardada, sin tener que tocar cada pedido.
  let forzarActualizarCapas = false;

  // Pinta, debajo de "Capas base", hace cuántos días se guardó la copia más vieja de las
  // capas del gobierno que se han pedido para este cantón, y el botón para forzar que se
  // vuelvan a pedir ya mismo. Se llama cada vez que /capas/snapshot contesta una capa.
  function pintarEstadoCapas() {
    const el = $('estadoCapas'), txt = $('estadoCapasTxt'), btn = $('btnActualizarCapas');
    if (!el || !txt || !btn) return;
    if (!estadoCapasPorFuente.size) { el.hidden = true; return; }
    let masVieja = null, hayVieja = false;
    for (const { estado, fecha } of estadoCapasPorFuente.values()) {
      if (estado === 'guardada-vieja') hayVieja = true;
      if (fecha) {
        const t = new Date(fecha).getTime();
        if (!Number.isNaN(t) && (masVieja == null || t < masVieja)) masVieja = t;
      }
    }
    const dias = masVieja != null ? Math.floor((Date.now() - masVieja) / 86400000) : null;
    let texto = dias == null ? 'Capas del gobierno: recién pedidas.'
      : dias <= 0 ? 'Capas del gobierno: actualizadas hoy.'
      : `Capas del gobierno: la más antigua tiene ${dias} día${dias === 1 ? '' : 's'}.`;
    if (hayVieja) texto += ' Un servidor del gobierno no respondió; se muestra la última copia guardada.';
    el.hidden = false;
    txt.textContent = texto;
    btn.hidden = false;
  }

  async function forzarYRecargarCapas() {
    const btn = $('btnActualizarCapas');
    if (btn) { btn.disabled = true; btn.textContent = 'Actualizando…'; }
    forzarActualizarCapas = true;
    datosCapa.clear(); crudoPorUrl.clear(); estadoCapasPorFuente.clear();
    const sel = $('selCanton');
    if (sel) sel.dispatchEvent(new Event('change'));
    // "change" vuelve a pedir las capas activas en segundo plano; no hay un único momento
    // en que "terminaron todas" (cada una tarda lo suyo), así que la bandera se suelta sola
    // a los 15 s en vez de esperar — para entonces ya salieron todos los pedidos de este cantón.
    setTimeout(() => {
      forzarActualizarCapas = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Actualizar capas de este cantón'; }
    }, 15000);
  }
  // app.js se carga al final de <body>, así que el botón ya existe en el DOM a esta altura
  // (no hace falta esperar a DOMContentLoaded).
  if ($('btnActualizarCapas')) $('btnActualizarCapas').addEventListener('click', forzarYRecargarCapas);

  // ---------- iconografía ----------
  const ICO = {
    ojo: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M1.5 12S5.5 5.5 12 5.5 22.5 12 22.5 12 18.5 18.5 12 18.5 1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    ojoNo: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M17.9 17.9A10.5 10.5 0 0 1 12 19.5C5.5 19.5 1.5 12 1.5 12a19 19 0 0 1 5-6M9.9 4.8A10.5 10.5 0 0 1 12 4.5c6.5 0 10.5 7.5 10.5 7.5a19 19 0 0 1-2.3 3.3M2 2l20 20"/></svg>',
    imp: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M6.5 9.5V2.5h11v7"/><rect x="2.5" y="9.5" width="19" height="8" rx="2"/><rect x="6.5" y="14" width="11" height="7.5"/></svg>'
  };

  // Paneles para controlar qué se dibuja encima de qué: datos < máscara < encima.
  function configurarPanes(m) {
    m.createPane('datos'); m.getPane('datos').style.zIndex = 400;
    m.createPane('mascara'); m.getPane('mascara').style.zIndex = 450;
    m.createPane('encima'); m.getPane('encima').style.zIndex = 500;
  }

  const map = L.map('map', { zoomControl: true }).setView([9.9, -84.1], 8);
  configurarPanes(map);
  // Mapas base elegibles (Esri), como en PlanoExactoCR.
  const esriBase = (s, o) => L.tileLayer(`https://server.arcgisonline.com/ArcGIS/rest/services/${s}/MapServer/tile/{z}/{y}/{x}`,
    Object.assign({ maxZoom: 21, maxNativeZoom: 19 }, o));
  const mapasBase = {
    'Satélite': esriBase('World_Imagery', { attribution: 'Imagen © Esri, Maxar' }),
    'Claro (B/N)': esriBase('Canvas/World_Light_Gray_Base', { maxNativeZoom: 16, attribution: '© Esri' }),
    'Calles': esriBase('World_Street_Map', { attribution: '© Esri' }),
    'Oscuro': esriBase('Canvas/World_Dark_Gray_Base', { maxNativeZoom: 16, attribution: '© Esri' })
  };
  mapasBase['Satélite'].addTo(map);
  L.control.layers(mapasBase, null, { position: 'topright', collapsed: false }).addTo(map);

  /* La estructura del Plan Regulador (etapas, entregables y el índice maestro de mapas con
     sus códigos M) vive una sola vez, en el mundo público, y la leen tanto el atlas como el
     calibrador. Así los códigos de mapa son los mismos en los dos sitios y en el expediente
     que llega al INVU. Ver scripts/construir_estructura_pr.py.
     Si no se puede leer, el atlas sigue funcionando con su propio catálogo. */
  const ESTRUCTURA_URL = 'https://planoexactocr.com/data/estructura_pr.json';

  const [cap, catalogo, escudosDoc, simbDoc, estructura, arbolesDoc, permeabilidadDoc, recargaSuelosDoc, basePropiaDoc] = await Promise.all([
    fetch('capas.json').then((r) => r.json()),
    fetch('mapas_oficiales.json').then((r) => r.json()),
    fetch('escudos.json').then((r) => r.json()).catch(() => ({ escudos: {} })),
    fetch('simbologia.json').then((r) => r.json()),
    fetch(ESTRUCTURA_URL).then((r) => { if (!r.ok) throw 0; return r.json(); }).catch(() => null),
    // Lista cerrada de 553 árboles endémicos de Costa Rica con categoría UICN, del Geovisor
    // de la Lista Roja de Árboles de Costa Rica (ver gbifEndemicosArbolesFC más abajo).
    fetch('arboles_endemicos.json').then((r) => r.json()).catch(() => null),
    // Tabla de permeabilidad relativa por unidad litológica (factor O del método GOD, M1.1.06).
    // Ver litologiaPermeabilidadFC más abajo.
    fetch('permeabilidad_litologica.json').then((r) => r.json()).catch(() => null),
    // Tabla de capacidad de infiltración (Kfc) por suborden de suelo, para el balance de
    // Schosinsky de recarga potencial de acuíferos (M1.1.07). Ver recargaPotencialFC más abajo.
    fetch('recarga_suelos.json').then((r) => r.json()).catch(() => null),
    // Catálogo de nuestra propia base de capas: qué capas ya tenemos guardadas completas y de
    // qué fecha es cada una (lo deja el robot mensual, scripts/recolectar_capas.py). Si no
    // contesta, el Atlas sigue pidiéndole todo a los geoservicios como hasta ahora.
    fetch('/capas/catalogo').then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  /* Capas que ya están en nuestra base propia: nombre en capas.json -> cómo pedirlas.
     Mientras una capa no esté acá, el Atlas la pide en vivo al geoservicio, igual que antes;
     apenas el robot la recolecta, esta misma tabla hace que se empiece a leer de la copia
     guardada sin tocar una línea más. */
  const BASE_PROPIA = new Map();
  for (const [slug, f] of Object.entries((basePropiaDoc && basePropiaDoc.capas) || {})) {
    if (f && f.vigente && f.capas_json) BASE_PROPIA.set(f.capas_json, { slug, fecha: f.vigente.fecha });
  }
  if (BASE_PROPIA.size) {
    console.info(`[capas] ${BASE_PROPIA.size} capa(s) se leen de la base propia: `
      + [...BASE_PROPIA.entries()].map(([n, v]) => `${n} (${v.fecha})`).join(', '));
  }
  const viaBasePropia = (slug, bbox) => '/capas/nacional?capa=' + encodeURIComponent(slug)
    + (bbox ? '&bbox=' + bbox.map((n) => n.toFixed(5)).join(',') : '');

  const arbolesEndemicos = (arbolesDoc && arbolesDoc.especies) || [];
  const permeabilidadLitologica = permeabilidadDoc || {};
  const recargaSuelos = recargaSuelosDoc || {};
  const escudosDB = (escudosDoc && escudosDoc.escudos) || {};
  const SIMB = simbDoc.capas || {};
  const BASE_UI = simbDoc.base_visible_siempre || [];

  const capaPorNombre = {};
  cap.grupos.forEach((g) => g.capas.forEach((c) => { capaPorNombre[c.nombre] = c; }));

  // A qué origen mandarle el postMessage del modo captura (ver más abajo): el que vino en
  // ?origen=... de quien abrió esta página (el calibrador), o '*' si no lo mandó.
  function destinoCaptura() {
    try { return new URLSearchParams(location.search).get('origen') || '*'; }
    catch (e) { return '*'; }
  }

  // ---------- estado ----------
  const seleccion = new Set();          // ids de mapas marcados para imprimir
  const baseVisibles = new Set();       // nombres de capas base prendidas
  let mapaVisto = null;                 // id del único mapa temático visible (o null)
  const layerLookup = {};               // nombre de capa -> leaflet layer en el mapa principal
  const datosCapa = new Map();          // nombre -> FeatureCollection recortada (cache por cantón)
  const crudoPorUrl = new Map();        // URL -> Promise<json crudo> (varias capas comparten descarga)
  const estadoCapasPorFuente = new Map(); // fuente_id -> {estado, fecha} de la última vez que respondió /capas/snapshot
  let cantonSel = null;
  let cantonLayer = null;
  let maskPreview = null;
  let muniLogo = null;
  let muniLogoListo = Promise.resolve();  // se resuelve cuando el escudo terminó de cargar (o falló del todo)
  let cantonesTodos = null;
  let paisTierra = null;   // contorno de tierra firme del país (para separar mar de tierra)
  let paisesVecinos = null; // Nicaragua + Panamá (para separar país vecino de mar, ver más abajo)
  // Contador para los id de los <filter> de desenfoque de las capas "nube" (capaSVG): cada
  // capa dibujada necesita su propio id —puede haber varias láminas y varias capas "nube" a
  // la vez en la misma página—, así que un id fijo no sirve.
  let _nubeIdSeq = 0;

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // Capas base prendidas al elegir cantón (las livianas; las densas quedan apagadas).
  const BASE_POR_DEFECTO = ['Límites distritales', 'Red vial cantonal', 'Red hídrica'];

  // Escala de fragilidad del IFA (decretos 32967 / 44710). Misma rampa que usan las láminas
  // en PDF; se define en scripts/integracion_ifa.py y se repite acá solo para la vista previa.
  const RAMPA_IFA = [
    ['Muy Alta', '#e41a1c'], ['Alta', '#ff7f00'], ['Moderada', '#ffff33'],
    ['Baja', '#94d180'], ['Muy Baja', '#3d983a']
  ];

  // ---------- simbología ----------
  const ESTILO_DEF = { color: '#4f8cff', trazo: 'solido', peso: 0.7, relleno: 0.1, geom: 'poligono' };
  const estiloDe = (n) => Object.assign({}, ESTILO_DEF, SIMB[n] || {});
  const colorDe = (n) => estiloDe(n).color;
  // Color de una categoría (simbología coloreada por el valor de un campo). Busca el valor en
  // el mapa `valores`, ignorando mayúsculas/espacios, y cae a `otro` si no está listado.
  function colorCategoria(cat, valor) {
    if (!cat || !cat.valores) return (cat && cat.otro) || '#d9d9d9';
    const v = valor == null ? '' : String(valor).trim();
    if (cat.valores[v] !== undefined) return cat.valores[v];
    const up = v.toUpperCase();
    for (const kk in cat.valores) if (kk.toUpperCase() === up) return cat.valores[kk];
    return cat.otro || '#d9d9d9';
  }
  // Color de un rango (simbología coroplética: mapas estadísticos como densidad de población,
  // crecimiento, NBI, déficit de vivienda). `r.breaks` son los N+1 cortes de los N colores de
  // `r.colores` (el tramo i va de breaks[i] a breaks[i+1], cerrado a la izquierda); el valor
  // igual al último corte cae en el último color. Sin dato numérico o fuera de rango: `r.otro`.
  function colorRango(r, valor) {
    if (!r || !Array.isArray(r.breaks) || !Array.isArray(r.colores)) return (r && r.otro) || '#d9d9d9';
    const v = Number(valor);
    if (!Number.isFinite(v)) return r.otro || '#d9d9d9';
    for (let i = 0; i < r.colores.length; i++) {
      if (v >= r.breaks[i] && v < r.breaks[i + 1]) return r.colores[i];
    }
    if (v === r.breaks[r.breaks.length - 1]) return r.colores[r.colores.length - 1];
    return r.otro || '#d9d9d9';
  }
  // Índice del tramo (0..N-1) al que cae un valor, para armar la leyenda en orden fijo
  // (no alfabético, como las categorías: acá el orden de los tramos importa).
  function indiceRango(r, valor) {
    const col = colorRango(r, valor);
    return (r.colores || []).indexOf(col);
  }
  // Etiqueta legible de una categoría (los campos oficiales suelen venir EN MAYÚSCULAS).
  function etiquetaCategoria(valor) {
    const v = valor == null ? '' : String(valor).trim();
    if (!v) return 'Sin dato';
    if (v === v.toUpperCase()) return v.charAt(0) + v.slice(1).toLowerCase();
    return v;
  }
  function dashDe(trazo, k) {
    if (trazo === 'guion') return `${(5 * k).toFixed(2)} ${(3 * k).toFixed(2)}`;
    if (trazo === 'punteado') return `${(1.4 * k).toFixed(2)} ${(2.4 * k).toFixed(2)}`;
    return null;
  }
  // Cuadrito de muestra, con la forma de la geometría (línea, polígono o punto).
  function muestraHTML(nombre, clase) {
    // `nombre` puede ser el nombre de una capa, o un objeto {__color, geom} para una
    // entrada de leyenda categórica (un color suelto, sin capa propia).
    const e = (nombre && typeof nombre === 'object' && nombre.__color)
      ? { color: nombre.__color, trazo: 'solido', geom: nombre.geom || 'poligono' }
      : estiloDe(nombre);
    const c = clase || 'sw';
    const tipo = e.trazo === 'guion' ? 'dashed' : e.trazo === 'punteado' ? 'dotted' : 'solid';
    if (e.geom === 'linea') return `<span class="${c} linea" style="border-top-color:${e.color};border-top-style:${tipo}"></span>`;
    if (e.geom === 'punto') return `<span class="${c} punto" style="background:${e.color}"></span>`;
    // Antes llevaba un "99" de transparencia en el relleno (pensado para que se pareciera al
    // relleno real del polígono en el mapa, que casi siempre es semitransparente) pero eso
    // hacía que el cuadrito se viera "solo de contorno": con el fondo oscuro del panel detrás,
    // un relleno al 60% se lee casi como un borde hueco. La leyenda es una referencia de color,
    // no una miniatura exacta del relleno del mapa: va sólida, como el punto y la línea.
    return `<span class="${c}" style="background:${e.color};border-color:${e.color}"></span>`;
  }

  // ---------- geometría ----------
  function bboxDe(feat) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    (function walk(co) {
      if (typeof co[0] === 'number') {
        if (co[0] < a) a = co[0]; if (co[1] < b) b = co[1];
        if (co[0] > c) c = co[0]; if (co[1] > d) d = co[1];
      } else co.forEach(walk);
    })(feat.geometry.coordinates);
    return [a, b, c, d];
  }
  // Overpass API (OpenStreetMap), 2026-12-05: en capas.json, "archivo" empieza con
  // "overpass:" seguido de una lista de selectores Overpass QL separados por ";", SIN el
  // recuadro — se le agrega acá, uno por selector, antes de mandar la consulta. Ej.:
  //   "overpass:node[\"shop\"];way[\"shop\"];node[\"office\"];"
  // Se pide "out center tags" para que una vía (p. ej. un mercado mapeado como polígono)
  // también salga como un único punto (su centroide) con sus etiquetas, igual que un nodo;
  // así la capa siempre se dibuja como símbolo puntual. Se consulta DIRECTO desde el
  // navegador (no por /geoproxy): Overpass limita cuántas consultas concurrentes acepta por
  // IP, y si todo el cantón pasara por la IP del Worker, un solo "atasco" de visitas
  // compartiría ese límite entre todos los usuarios del sitio.
  function urlOverpass(selectores, bbox) {
    const [s, w, n, e] = [bbox[1], bbox[0], bbox[3], bbox[2]];
    const cuerpo = selectores.split(';').map((s) => s.trim()).filter(Boolean)
      .map((sel) => `${sel}(${s},${w},${n},${e});`).join('');
    // timeout 60 (no 25): la capa de Turismo pasó a 24 selectores el 2026-12-05 y la de
    // Actividades económicas pide shop/office/craft completos, que en un cantón grande no
    // siempre resuelven en 25 s. Es el tope que acepta Overpass antes de cortar la consulta,
    // no una espera fija: si resuelve en 3 s, contesta en 3 s.
    const ql = `[out:json][timeout:60];(${cuerpo});out center tags;`;
    return 'https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(ql);
  }
  function urlConBbox(url, bbox) {
    if (url.startsWith('overpass:')) return urlOverpass(url.slice('overpass:'.length), bbox);
    /* Un servicio ArcGIS no se consulta como un WFS: en vez de `bbox` lleva una geometría
       de sobre, y hay que pedirle explícitamente la respuesta en GeoJSON. Se reconoce por
       terminar en /FeatureServer/<n> o /MapServer/<n>. */
    const limpia = url.split('?')[0].replace(/\/$/, '');
    if (/\/(Feature|Map)Server\/\d+$/i.test(limpia)) {
      const p = new URLSearchParams({
        where: '1=1', outFields: '*', f: 'geojson', outSR: '4326', inSR: '4326',
        geometryType: 'esriGeometryEnvelope', spatialRel: 'esriSpatialRelIntersects',
        geometry: bbox.join(','), returnGeometry: 'true', resultRecordCount: '20000'
      });
      return `${limpia}/query?${p}`;
    }
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}bbox=${bbox.join(',')},EPSG:4326&count=150000`;
  }
  function soloCanton(fc) {
    if (!cantonSel || !fc || !Array.isArray(fc.features)) return fc;
    const dentro = fc.features.filter((f) => {
      if (!f || !f.geometry) return false;
      try { return turf.booleanIntersects(f, cantonSel); } catch (e) { return true; }
    });
    return Object.assign({}, fc, { features: dentro });
  }

  // Máscara: polígono que cubre todo MENOS el cantón, para recortar visualmente las capas al
  // límite cantonal (lo de afuera queda tapado en gris). Se arma a mano (anillo del mundo con
  // el cantón como hueco) para no depender de turf.mask, que a veces no está en el bundle.
  function geoMascara(feat) {
    try {
      const mundo = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
      const g = feat.geometry;
      let huecos = [];
      if (g.type === 'Polygon') huecos = [g.coordinates[0]];
      else if (g.type === 'MultiPolygon') huecos = g.coordinates.map((p) => p[0]);
      else return null;
      return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [mundo, ...huecos] } };
    } catch (e) { return null; }
  }

  // Cantones vecinos: los que tocan el recuadro ampliado del cantón elegido (menos él mismo).
  function vecinosDe(feat) {
    if (!cantonesTodos || !feat) return [];
    const [a, b, c, d] = bboxDe(feat);
    const mx = (c - a) * 0.15, my = (d - b) * 0.15;
    const caja = turf.bboxPolygon([a - mx, b - my, c + mx, d + my]);
    const propio = feat.properties.k;
    return cantonesTodos.features.filter((f) => {
      if (!f.properties || f.properties.k === propio) return false;
      try { return turf.booleanIntersects(f, caja); } catch (e) { return false; }
    });
  }
  /* Rótulos de nombre sobre el mapa, como HTML (no se deforma al escalar el SVG). Pone un
     rótulo por feature en su centroide, usando el primer campo de `campos` que tenga valor;
     si el mismo nombre ya se puso (p.ej. un río partido en varios tramos), no se repite.
     `px`, `UV`, `H` son los del mapa que se está dibujando (cambian por lámina). */
  function rotulosDe(fc, campos, clase, px, UV, H) {
    if (!fc || !fc.features) return '';
    const vistos = new Set();
    let html = '';
    fc.features.forEach((f) => {
      const props = f.properties || {};
      let texto = null;
      for (const c of campos) { if (props[c]) { texto = String(props[c]).trim(); break; } }
      if (!texto) return;
      const clave = texto.toLowerCase();
      if (vistos.has(clave)) return;
      try {
        const ctr = turf.centroid(f).geometry.coordinates;
        const q = px(ctr);
        if (q[0] < 0 || q[0] > UV || q[1] < 0 || q[1] > H) return;
        vistos.add(clave);
        html += `<span class="${clase}" style="left:${(q[0] / UV * 100).toFixed(2)}%;` +
                `top:${(q[1] / H * 100).toFixed(2)}%">${esc(texto)}</span>`;
      } catch (e) { /* sin rótulo */ }
    });
    return html;
  }
  function avisar(mensaje) {
    const el = $('avisos');
    if (!el) return;
    const d = document.createElement('div');
    d.className = 'aviso'; d.textContent = mensaje;
    el.appendChild(d);
    setTimeout(() => d.remove(), 7000);
  }

  /* Algunas capas del mundo público de PlanoExactoCR no vienen como GeoJSON sino como una
     lista de registros con las coordenadas en la clave "ll" ([lon, lat]) — asadas.json,
     salud.json, aprovechamientos.json. Se convierten a FeatureCollection para poder
     dibujarlas igual que el resto. Es la misma conversión que hace a_geodataframe() en
     scripts/build_atlas.py, para que el navegador y el PDF vean exactamente lo mismo. */
  // CRTM05 (EPSG:5367, Costa Rica Transversa de Mercator) — la proyección oficial del país,
  // usada por el Registro Inmobiliario y por el servicio de paradas del CTP (ninguno de los
  // dos trae WFS en WGS84). Definición oficial del IGN; se registra una sola vez.
  if (typeof proj4 !== 'undefined' && !proj4.defs('EPSG:5367')) {
    proj4.defs('EPSG:5367',
      '+proj=tmerc +lat_0=0 +lon_0=-84 +k=0.9999 +x_0=500000 +y_0=0 +ellps=WGS84 +units=m +no_defs');
  }
  const deCRTM05aWGS84 = (x, y) => proj4('EPSG:5367', 'WGS84', [Number(x), Number(y)]);

  function aFeatureCollection(data) {
    if (!data) return null;
    if (data.type === 'FeatureCollection') return data;
    // Respuesta de Overpass API (OpenStreetMap), pedida con "out center tags": { version,
    // elements:[{type, id, lat, lon, tags:{...}}, ...] } para un nodo, o
    // {type, id, center:{lat,lon}, tags:{...}} para una vía/relación (su centroide, no la
    // geometría completa: para un ícono de punto no hace falta más). Ver urlOverpass().
    if (data && Array.isArray(data.elements)) {
      const features = [];
      for (const el of data.elements) {
        const lat = el.lat != null ? el.lat : (el.center && el.center.lat);
        const lon = el.lon != null ? el.lon : (el.center && el.center.lon);
        if (lat == null || lon == null) continue;
        features.push({
          type: 'Feature',
          properties: Object.assign({ osm_id: el.id, osm_tipo: el.type }, el.tags || {}),
          geometry: { type: 'Point', coordinates: [lon, lat] }
        });
      }
      return { type: 'FeatureCollection', features };
    }
    // Formato propio del visor del CTP (paradas de autobús): { result:true, data:[{id, nombre,
    // geometria:"POINT(x y)"}] }, con x/y en CRTM05 (metros), no en WGS84.
    if (data.result === true && Array.isArray(data.data)) {
      const features = [];
      for (const r of data.data) {
        const m = r && typeof r.geometria === 'string' && r.geometria.match(/POINT\(\s*([\-0-9.]+)\s+([\-0-9.]+)\s*\)/i);
        if (!m) continue;
        try {
          const [lon, lat] = deCRTM05aWGS84(m[1], m[2]);
          features.push({ type: 'Feature', properties: { id: r.id, nombre: r.nombre },
                          geometry: { type: 'Point', coordinates: [lon, lat] } });
        } catch (e) { /* punto con coordenadas inválidas: se omite */ }
      }
      return { type: 'FeatureCollection', features };
    }
    // Formato propio de postes.json: UN solo objeto con "ll": [[lon,lat], ...] —  son ~484 000
    // puntos sin ningún atributo por poste (guardar propiedades repetidas para cada uno saldría
    // carísimo en tamaño de archivo). Se distingue del caso de abajo (lista de REGISTROS, cada
    // uno con su propio .ll) en que acá "ll" es la lista completa de coordenadas, no un par.
    if (data && !Array.isArray(data) && Array.isArray(data.ll) && data.ll.length && Array.isArray(data.ll[0])) {
      return {
        type: 'FeatureCollection',
        features: data.ll.map((xy) => ({ type: 'Feature', properties: {},
                                          geometry: { type: 'Point', coordinates: [Number(xy[0]), Number(xy[1])] } }))
      };
    }
    let registros = Array.isArray(data) ? data : null;
    if (!registros && typeof data === 'object') {
      // Objetos tipo asadas.json: la lista vive bajo alguna clave ("asadas", "aprovech"...).
      for (const v of Object.values(data)) {
        if (Array.isArray(v) && v.length && v[0] && typeof v[0] === 'object' && 'll' in v[0]) {
          registros = v; break;
        }
      }
    }
    if (!registros) return null;
    const features = [];
    for (const r of registros) {
      if (!r || !Array.isArray(r.ll) || r.ll.length < 2) continue;
      const props = Object.assign({}, r);
      delete props.ll;
      features.push({ type: 'Feature', properties: props,
                      geometry: { type: 'Point', coordinates: [Number(r.ll[0]), Number(r.ll[1])] } });
    }
    return { type: 'FeatureCollection', features };
  }

  /* Resuelve de qué archivo sale una capa para el cantón elegido. Una capa puede traer
     "archivo_por_canton": { "Liberia": "datos/edaf/liberia.geojson", ... } para usar datos
     detallados municipales donde existan, y "archivo" como respaldo nacional (o nada, si
     todavía no hay dato nacional). Así el mismo mecanismo sirve a todo el país: cualquier
     cantón con su propio levantamiento usa ese archivo; los demás caen al nacional o
     quedan sin dato hasta que llegue el suyo. */
  function archivoDeCapa(c) {
    if (c && c.archivo_por_canton && cantonSel && cantonSel.properties) {
      const k = cantonSel.properties.k;
      if (c.archivo_por_canton[k]) return c.archivo_por_canton[k];
    }
    return c ? c.archivo : null;
  }

  // Si el archivo activo viene de un override por cantón (ya recortado de por sí al
  // levantamiento municipal de ese cantón), nunca se le arma bbox: se pide tal cual y,
  // por las dudas, se recorta igual con soloCanton() — aunque ya venga acotado.
  function esArchivoPorCanton(c, archivo) {
    return !!(c && c.archivo_por_canton && cantonSel && cantonSel.properties &&
      c.archivo_por_canton[cantonSel.properties.k] === archivo);
  }

  // Si una capa usa un archivo propio por cantón (archivo_por_canton: un levantamiento
  // municipal), ese archivo puede no cubrir el cantón completo. Es el caso de Liberia:
  // "datos/edaf/liberia_suelos.geojson" es el levantamiento 1:22.000 que hizo el equipo para
  // el Plan Regulador, y ese trabajo EXCLUYE a propósito las zonas ABRE (parques nacionales y
  // otras áreas bajo régimen especial), porque esos terrenos no son objeto de la zonificación
  // municipal — es una decisión correcta para los mapas que hace el equipo a mano. Pero en el
  // atlas (que sí necesita el cantón completo, sin huecos) esa exclusión se heredaba sin querer
  // y dejaba en blanco justo esas zonas en los mapas que se calculan a partir de "Suborden del
  // suelo" (M1.1.07, recarga potencial de acuíferos). Acá se completan esos huecos con la capa
  // nacional equivalente (c.archivo, la misma que se usa para cualquier otro cantón): por cada
  // polígono nacional cuyo centroide NO cae dentro de ningún polígono del levantamiento
  // municipal, se agrega tal cual. Donde el levantamiento municipal sí tiene dato, ese dato más
  // detallado manda y no se toca.
  async function completarConNacional(c, archivoUsado, fc) {
    if (!c || !c.archivo || c.archivo === archivoUsado) return fc;
    if (!(fc && Array.isArray(fc.features) && fc.features.length)) return fc;
    let nacional;
    try {
      const url = viaProxy(c.archivo);
      let data;
      if (crudoPorUrl.has(url)) {
        data = await crudoPorUrl.get(url);
      } else {
        const prom = (async () => {
          const r = await fetch(url);
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })();
        crudoPorUrl.set(url, prom);
        data = await prom;
      }
      nacional = soloCanton(aFeatureCollection(data));
    } catch (e) {
      console.warn('[capa] no se pudo completar los huecos del levantamiento municipal con la capa nacional', e);
      return fc;
    }
    if (!nacional || !nacional.features || !nacional.features.length) return fc;
    // Unión de todo lo que ya cubre el levantamiento municipal. Restando esta unión de cada
    // polígono nacional (en vez de solo mirar si su centroide cae adentro o afuera) se evita
    // tanto duplicar/tapar el dato municipal —más detallado— donde sí existe, como dejar sin
    // rellenar la parte de un polígono nacional grande que solo cruza el hueco a medias.
    let union = null;
    for (const fm of fc.features) {
      try {
        union = union ? turf.union(union, fm) : { type: 'Feature', properties: {}, geometry: fm.geometry };
      } catch (e) { /* geometría inválida: se deja fuera de la unión */ }
    }
    const relleno = [];
    nacional.features.forEach((f) => {
      if (!union) { relleno.push(f); return; }
      let resto;
      try { resto = turf.difference(f, union); } catch (e) { resto = f; }
      if (resto) relleno.push(Object.assign({}, resto, { properties: f.properties || {} }));
    });
    if (!relleno.length) return fc;
    return Object.assign({}, fc, { features: fc.features.concat(relleno) });
  }

  // ---------- datos de una capa, recortados al cantón (con cache) ----------
  async function obtenerDatos(nombre) {
    if (datosCapa.has(nombre)) return datosCapa.get(nombre);
    const c = capaPorNombre[nombre];
    // Capas ráster (WMS): son una imagen, no vectores, y no pasan por acá. Se piden con
    // wmsDe() y se dibujan sobre el relieve en la lámina. Se corta de una para que el camino
    // vectorial no intente leer la imagen como GeoJSON y deje un error que confunde.
    if (esCapaWMS(c)) { datosCapa.set(nombre, null); return null; }
    // Capas "distrital_inec": no tienen archivo propio. Su geometría es la de "Límites
    // distritales" (ya se baja para el mapa base) y su valor sale de datos/inec_2022.json
    // (atlas/datos/inec_2022.json), unido por cantón+distrito. Así se arman los mapas
    // estadísticos del Eje Social (densidad, crecimiento, NBI, déficit) sin inventar una fuente
    // geográfica nueva: la geometría oficial ya está, lo único que faltaba era el dato.
    if (c && c.calculada === 'distrital_inec') {
      const fc = await distritalInecFC(c);
      datosCapa.set(nombre, fc);
      return fc;
    }
    // Especies amenazadas (GBIF): se consulta en vivo, acotado al recuadro del cantón, no se
    // baja de un archivo fijo. Ver gbifAmenazadasFC() para el porqué.
    if (c && c.calculada === 'gbif_amenazadas') {
      const fc = await gbifAmenazadasFC();
      datosCapa.set(nombre, fc);
      return fc;
    }
    // Árboles endémicos de Costa Rica (Lista Roja UICN): misma idea que gbif_amenazadas, pero
    // en vez de filtrar por categoría se filtra por una lista cerrada de 553 especies (ver
    // gbifEndemicosArbolesFC). Esta sí resuelve "endémicas" de verdad (GBIF no lo distingue).
    if (c && c.calculada === 'gbif_endemicos_arboles') {
      const fc = await gbifEndemicosArbolesFC();
      datosCapa.set(nombre, fc);
      return fc;
    }
    // Fertilidad y capacidad de uso aproximadas (M1.3): si el cantón tiene su propio
    // levantamiento municipal (archivo_por_canton, hoy Montes de Oca y Liberia), se usa ese
    // dato real y el código sigue de largo por el camino normal más abajo; si no, se deriva
    // del orden de suelo (ver aproxPorOrden arriba) y se corta acá.
    if (c && (c.calculada === 'eda_fertilidad_aprox' || c.calculada === 'eda_capacidad_aprox')
        && !archivoDeCapa(c)) {
      const fc = c.calculada === 'eda_fertilidad_aprox' ? await fertilidadAproxFC() : await capacidadAproxFC();
      datosCapa.set(nombre, fc);
      return fc;
    }
    if (c && c.calculada === 'uso_actual_tierra') {
      const fc = await usoActualTierraFC();
      datosCapa.set(nombre, fc);
      return fc;
    }
    // Vulnerabilidad de acuíferos (M1.1.06, factor O del método GOD): toma la geología general
    // de la Dirección de Agua (ya recortada al cantón por el camino normal de arriba) y le
    // agrega, por cada polígono, la clase de permeabilidad relativa de su unidad litológica
    // (ver litologiaPermeabilidadFC). Esto es SOLO el factor O; los factores G (tipo de
    // acuífero) y D (profundidad del nivel freático) del GOD completo requieren criterio de
    // SENARA y no están disponibles en una fuente pública.
    if (c && c.calculada === 'litologia_permeabilidad') {
      const fc = await litologiaPermeabilidadFC();
      datosCapa.set(nombre, fc);
      return fc;
    }
    // Recarga potencial de acuíferos (M1.1.07): balance de Schosinsky simplificado, calculado
    // por polígono de suelo (ver recargaPotencialFC). Solo una aproximación anual de primer
    // orden; no sustituye pruebas de infiltración de campo.
    if (c && c.calculada === 'recarga_potencial') {
      const fc = await recargaPotencialFC();
      datosCapa.set(nombre, fc);
      return fc;
    }
    // Pozos y manantiales (M1.1.10): registro de concesiones de agua subterránea de la
    // Dirección de Agua, filtrado a captaciones tipo pozo y manantial (ver
    // pozosManantialesConcesionesFC).
    if (c && c.calculada === 'radios_pozos') {
      const fc = await pozosManantialesConcesionesFC();
      datosCapa.set(nombre, fc);
      return fc;
    }
    // Áreas de protección de la Ley Forestal art. 33 (M1.1.08 y M1.1.09): se derivan acá de
    // la red hídrica y del registro de nacientes, no existen como capa publicada.
    if (c && c.calculada === 'proteccion_nacientes') {
      const fc = await proteccionNacientesFC();
      datosCapa.set(nombre, fc);
      return fc;
    }
    if (c && c.calculada === 'proteccion_rios') {
      const fc = await proteccionRiosFC();
      datosCapa.set(nombre, fc);
      return fc;
    }
    // Densidad de drenaje por cuadrícula (M1.1.03), derivada de la red hídrica.
    if (c && c.calculada === 'densidad_drenaje') {
      const fc = await densidadDrenajeFC();
      datosCapa.set(nombre, fc);
      return fc;
    }
    const archivo = archivoDeCapa(c);
    let fc = null;
    if (c && archivo && !String(archivo).startsWith('api:')) {
      let url, recortar, porCanton;
      if (c.filtrar_canton && !esArchivoPorCanton(c, archivo)) {
        url = urlConBbox(archivo, bboxDe(cantonSel)); recortar = false; porCanton = true;
      } else { url = archivo; recortar = true; porCanton = false; }
      const codCanton = cantonSel && cantonSel.properties && cantonSel.properties.c != null
        ? String(cantonSel.properties.c).padStart(3, '0') : '';
      // fuente_id (no id): varias capas pueden salir del MISMO archivo del gobierno (p. ej.
      // vias_5000 alimenta red cantonal, nacional, puentes y vía férrea) — así comparten una
      // sola copia guardada en vez de 4, igual que ya comparten la descarga en vivo (ver abajo).
      /* De dónde se trae la capa, en orden de preferencia:
           1. Nuestra base propia, si el robot mensual ya la recolectó. Es una copia completa
              del país, revisada una vez al mes, que no depende de que el geoservicio esté
              levantado hoy. Para un cantón se pide solo su rectángulo, no el país entero.
           2. La copia por cantón guardada al vuelo (/capas/snapshot), como hasta ahora.
           3. El geoservicio en vivo, a través del proxy.
         `respaldo` guarda el camino viejo: si la base propia contesta 404 —porque esa capa
         todavía no se recolectó, o porque el catálogo quedó viejo— se cae a él sin que el
         usuario note nada. */
      const enBasePropia = BASE_PROPIA.get(nombre);
      const caminoViejo = (porCanton && c.fuente_id && codCanton)
        ? viaSnapshot(c.fuente_id, codCanton, url)
        : viaProxy(url);
      const final = enBasePropia
        ? viaBasePropia(enBasePropia.slug, porCanton ? bboxDe(cantonSel) : null)
        : caminoViejo;
      const respaldo = enBasePropia ? caminoViejo : null;
      try {
        // Caché por URL: varias capas distintas pueden salir del MISMO archivo (p. ej. vias_5000
        // alimenta red cantonal, nacional, puentes y vía férrea). Sin esto cada una bajaría los
        // ~16 MB por su lado; con esto se descarga una sola vez y cada capa filtra lo suyo.
        let data;
        if (crudoPorUrl.has(final)) {
          data = await crudoPorUrl.get(final);
        } else {
          const prom = (async () => {
            let r = await fetch(final);
            if (!r.ok && r.status === 404 && respaldo) {
              // La capa no está todavía en la base propia: se sigue por el camino de siempre.
              console.info(`[capa] ${nombre}: aún no está en la base propia, se pide en vivo`);
              r = await fetch(respaldo);
            }
            if (!r.ok) {
              const cuerpo = await r.text().catch(() => '');
              console.error(`[capa] ${nombre}: HTTP ${r.status} en ${final}`, cuerpo.slice(0, 300));
              throw new Error(`HTTP ${r.status}`);
            }
            if (porCanton && c.fuente_id) {
              const estado = r.headers.get('x-capas-estado');
              if (estado) {
                estadoCapasPorFuente.set(c.fuente_id, { estado, fecha: r.headers.get('x-capas-fecha') || null });
                pintarEstadoCapas();
              }
            }
            return r.json();
          })();
          crudoPorUrl.set(final, prom);
          data = await prom;
        }
        let bruto = aFeatureCollection(data);
        // Filtro por valor de un campo (p. ej. descripcio para separar red cantonal de nacional,
        // o quedarse solo con puentes / vía férrea; todo viene junto en vias_5000). Dos modos:
        //  - "valores": lista exacta (sin acentos conviene, comparación en minúsculas).
        //  - "patron": expresión regular, por si el dato trae acentos mal codificados en la
        //    fuente (el SNIT manda "Vía Férrea" doble-codificado); un patrón como "f.*rrea"
        //    calza igual sin depender de esos bytes.
        if (bruto && c.filtro && c.filtro.campo) {
          const campo = c.filtro.campo;
          let test = () => true;
          if (Array.isArray(c.filtro.valores)) {
            const permitidos = new Set(c.filtro.valores.map((v) => String(v).toLowerCase()));
            test = (val) => val != null && permitidos.has(String(val).toLowerCase());
          } else if (c.filtro.patron) {
            const re = new RegExp(c.filtro.patron, 'i');
            test = (val) => val != null && re.test(String(val));
          }
          bruto = Object.assign({}, bruto, {
            features: (bruto.features || []).filter((f) => test(f.properties ? f.properties[campo] : null))
          });
        }
        // Algunas capas se piden como línea/polígono pero se dibujan como PUNTO (p. ej. puentes:
        // en vias_5000 son tramitos de línea, pero en el mapa van con un símbolo de punto). Se
        // reemplaza cada geometría por su centroide.
        if (bruto && c.como_punto) {
          bruto = Object.assign({}, bruto, {
            features: (bruto.features || []).map((f) => {
              try {
                const ctr = turf.centroid(f).geometry.coordinates;
                return { type: 'Feature', properties: f.properties || {},
                         geometry: { type: 'Point', coordinates: ctr } };
              } catch (e) { return null; }
            }).filter(Boolean)
          });
        }
        fc = recortar ? soloCanton(bruto) : bruto;
        if (esArchivoPorCanton(c, archivo)) {
          fc = await completarConNacional(c, archivo, fc);
        }
        // Simplificación de geometría (p. ej. curvas de nivel cada 10 m: cubren TODO el
        // relieve del cantón, con tramos de miles de vértices). Sin esto el <path> que arma
        // cada lámina puede quedar tan pesado que el navegador tarda muchísimo en pintarlo o,
        // en cantones grandes y montañosos, directamente no lo termina a tiempo para la
        // exportación — se ve el resto del mapa pero esa capa sale en blanco. "simplificar" en
        // capas.json es una tolerancia en grados (°), no en metros: ~0.00008° ≈ 9 m, que para
        // un trazo con 10 m de equidistancia no se nota a escala de lámina impresa.
        if (fc && c.simplificar && fc.features && fc.features.length) {
          fc = Object.assign({}, fc, {
            features: fc.features.map((f) => {
              try { return turf.simplify(f, { tolerance: c.simplificar, highQuality: false, mutate: false }); }
              catch (e) { return f; }
            })
          });
        }
        // Buffer (área de influencia) alrededor de cada feature, en metros. P. ej. los sitios
        // arqueológicos (punto) se dibujan con un área de 500 m para el mapa de patrimonio. Se
        // hace después de recortar al cantón, sobre los pocos features que quedan.
        if (fc && c.buffer_m) {
          fc = Object.assign({}, fc, {
            features: (fc.features || []).map((f) => {
              try { const b = turf.buffer(f, c.buffer_m / 1000, { units: 'kilometers' });
                    if (b) b.properties = f.properties || {}; return b; }
              catch (e) { return null; }
            }).filter(Boolean)
          });
        }
        if (!fc || !fc.features || !fc.features.length) {
          console.warn(`[capa] ${nombre}: la respuesta no trajo features (bbox sin datos o capa vacía)`, final);
        }
      } catch (e) {
        console.error(`[capa] ${nombre}: fallo al traer datos —`, e, final);
        fc = null;
      }
    } else {
      console.warn(`[capa] ${nombre}: sin "archivo" utilizable en capas.json (¿capa calculada o fuente retirada?)`);
    }
    datosCapa.set(nombre, fc);
    return fc;
  }

  /* Geometría PRECISA del cantón para las láminas (límite cantonal DTA 1:5mil, cientos a miles
     de vértices), en lugar del data/cantones.geojson liviano (cuantizado a ~100 m) que usa el
     visor. Importa porque los distritos ahora se dibujan precisos: si el borde del cantón
     siguiera grueso, el límite exterior de los distritos y la línea del cantón no calzarían.
     Se busca por nombre de cantón; si el servicio falla o no calza, se cae a la geometría
     liviana de cantonSel y la lámina sale igual (solo con el borde menos fino). Cacheado. */
  const geomCantonCache = new Map();
  function normNom(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  }
  async function geomCantonPrecisa() {
    if (!cantonSel || !cantonSel.properties) return null;
    const clave = cantonSel.properties.k;
    if (geomCantonCache.has(clave)) return geomCantonCache.get(clave);
    let geom = null;
    try {
      const wfs = 'https://geos.snitcr.go.cr/be/IGN_5_CO/wfs?service=WFS&version=2.0.0' +
        '&request=GetFeature&typeName=limitecantonal_5k&outputFormat=application/json&srsName=EPSG:4326';
      const r = await fetch(viaProxy(urlConBbox(wfs, bboxDe(cantonSel))));
      if (r.ok) {
        const j = await r.json();
        const meta = normNom(clave);
        const f = (j.features || []).find((x) => normNom((x.properties || {})['CANTÓN']) === meta);
        if (f && f.geometry) geom = f.geometry;
      }
    } catch (e) { geom = null; }
    geomCantonCache.set(clave, geom);
    return geom;
  }

  /* Capa dibujada con la simbología del archivo. `escala` (k) multiplica grosores y guiones:
     en una lámina A2 el papel es ~1.95 veces más ancho que Carta, así que las líneas se
     engrosan igual para que se vean del mismo grueso físico, y el mapa se dibuja con mucho
     más detalle (de ahí la mejora de nitidez). */
  function capaGeoJSON(nombre, fc, opts) {
    const e = estiloDe(nombre);
    const o = opts || {};
    const k = o.escala || 1;
    const pane = o.pane || 'datos';
    const dash = dashDe(e.trazo, k);
    return L.geoJSON(fc, Object.assign({
      pane,
      style: () => ({
        color: e.color, weight: Math.max(e.peso * k, 0.08), dashArray: dash,
        fill: e.relleno > 0, fillColor: e.color, fillOpacity: e.relleno, lineJoin: 'round'
      }),
      // Las capas "nube" (especies amenazadas, árboles endémicos) van un poco más grandes
      // acá también; el degradado/mancha difusa de la lámina impresa (ver capaSVG) es solo
      // para la exportación, el Visor en pantalla sigue con un círculo simple por punto.
      pointToLayer: (f, ll) => L.circleMarker(ll, {
        pane, radius: Math.max((e.nube ? 2.6 : 1.8) * k, 1.5), color: e.color, weight: 0.6 * k,
        fillColor: e.color, fillOpacity: e.relleno || 0.85
      })
    }, o.leaflet || {}));
  }

  // Dibuja la máscara gris (todo menos el cantón) en el panel 'mascara' del mapa dado.
  function ponerMascara(m, feat, relleno) {
    const g = geoMascara(feat);
    if (!g) return null;
    return L.geoJSON(g, { pane: 'mascara', interactive: false,
      style: { stroke: false, fillColor: relleno, fillOpacity: 1 } }).addTo(m);
  }

  // ---------- identidad municipal (se deriva del cantón) ----------
  let muniNombreVal = '';

  function slug(txt) {
    return txt.normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().trim().replace(/\s+/g, '-');
  }

  function aplicarIdentidadCanton(canton) {
    muniNombreVal = 'Municipalidad de ' + canton;
    // Primero un archivo local escudos/<cantón>.png (para poder actualizar un escudo viejo),
    // y si no existe, la base de datos de munis.cr. Se prueban en orden.
    const fuentes = [`escudos/${slug(canton)}.png`, escudosDB[canton]].filter(Boolean);
    cargarEscudo(fuentes);
    actualizarCajetinPreview();
  }

  function cargarEscudo(fuentes) {
    // muniLogoListo se resuelve solo cuando ya se sabe el resultado final (cargó o se agotaron
    // las fuentes). construirLaminas() espera esta promesa antes de armar cualquier lámina, para
    // no imprimir sin escudo solo porque el usuario le dio clic a imprimir muy rápido.
    muniLogoListo = new Promise((resolve) => {
      (function intentar(lista) {
        if (!lista.length) { muniLogo = null; actualizarCajetinPreview(); resolve(); return; }
        const raw = lista[0];
        // Los escudos del CDN se piden por el proxy (evita bloqueo por hotlink/CORS y entran al PDF).
        const url = /^https?:/.test(raw) ? '/geoproxy?url=' + encodeURIComponent(raw) : raw;
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          try {
            const c = document.createElement('canvas');
            c.width = img.naturalWidth; c.height = img.naturalHeight;
            c.getContext('2d').drawImage(img, 0, 0);
            muniLogo = c.toDataURL('image/png');
          } catch (e) { muniLogo = url; }
          actualizarCajetinPreview();
          resolve();
        };
        img.onerror = () => intentar(lista.slice(1));
        img.src = url;
      })(fuentes);
    });
  }

  function actualizarCajetinPreview() {
    const canton = $('selCanton').value;
    const cp = $('cajetinPreview');
    if (!canton) { cp.hidden = true; return; }
    cp.hidden = false;
    $('cpEscudo').innerHTML = muniLogo ? `<img src="${muniLogo}">` : '<div class="ph">escudo</div>';
    $('cpMuni').textContent = muniNombreVal || ('Municipalidad de ' + canton);
    $('cpCanton').textContent = 'Cantón de ' + canton;
  }

  // ---------- helpers del catálogo ----------
  function defMapa(id) {
    for (const inst of catalogo.instituciones) {
      const m = inst.mapas.find((x) => x.id === id);
      if (m) return Object.assign({ institucion: inst.nombre, solo_pdf: !!inst.solo_pdf }, m);
    }
    return null;
  }

  /* Código oficial de cada lámina. El índice maestro manda: la guía pide citar los mapas
     por su código (M1.1.90) y que ese código sea el mismo en el EsIVA, el Diagnóstico, la
     Propuesta y el expediente del INVU. Cuando varios códigos apuntan al mismo mapa del
     atlas —porque el atlas resuelve con una sola lámina lo que el índice separa— se rotula
     con el primero. Sin estructura compartida se cae a la numeración propia del atlas. */
  const CODIGO_DE = {};
  const NOMBRE_OFICIAL = {};
  if (estructura && Array.isArray(estructura.mapas)) {
    estructura.mapas.forEach((mp) => {
      // Un mapa es OFICIAL cuando el índice maestro lo marca así (mp.apoyo === false), no
      // por si su código "parece" un M exacto: los mapas de apoyo TAMBIÉN llevan "M"
      // (su correlativo empieza con "A": M1.1.A1, M2.2.A3...), así que mirar solo el
      // prefijo "M" no alcanza para distinguirlos. mp.apoyo es el dato bueno (ver
      // construir() en scripts/construir_estructura_pr.py). Si un mapa de apoyo se registrara aquí,
      // codigoOficial()/el encabezado de la lámina/el nombre del PNG exportado lo
      // mostrarían como si tuviera un código oficial exacto que no tiene.
      if (mp.atlas && !mp.apoyo && !CODIGO_DE[mp.atlas]) {
        CODIGO_DE[mp.atlas] = mp.codigo;
        // El nombre oficial del mapa lo fija el índice maestro (manual INVU/SETENA), no el
        // nombre interno del atlas: M1.4.03 es "Infraestructura y servicios", no
        // "IFA Accesibilidad vial". La lámina debe rotularse con el nombre oficial.
        if (mp.nombre) NOMBRE_OFICIAL[mp.atlas] = mp.nombre;
      }
    });
  }
  function codigoDe(m) {
    if (!m) return '';
    return CODIGO_DE[m.id] || m.numero || '';
  }
  // Código OFICIAL del índice maestro, sin caer al número interno del catálogo (a
  // diferencia de codigoDe): mostrar un "2.1" o "6.13" propio del catálogo como si fuera
  // un código M (formato MX.X.XX) en el encabezado o el índice del atlas confunde al
  // profesional que lo cita en el EsIVA/Diagnóstico/Propuesta o el expediente del INVU.
  // Cuando un mapa no tiene código oficial es un mapa "de apoyo": el encabezado y el
  // índice deben decirlo, no disimularlo con un número que parece oficial y no lo es.
  function codigoOficial(m) {
    return (m && CODIGO_DE[m.id]) || '';
  }
  // Código de las láminas de APOYO: capas de detalle o síntesis interna que alimentan a un
  // mapa oficial pero no son ellas mismas el entregable. No se citan en el INVU, pero sí
  // identifican la lámina para organizar los exports. Desde el 2027-01-01 todas siguen una
  // sola forma: el correlativo empieza con "A" (M1.1.A1, M2.2.A3...), es único por lámina
  // —antes cinco láminas distintas compartían "M2.2.00"— y la letra avisa a simple vista
  // que no es un código oficial. mp.apoyo === true las marca; los oficiales se resuelven
  // por codigoOficial.
  const CODIGO_APOYO_DE = {};
  if (estructura && Array.isArray(estructura.mapas)) {
    estructura.mapas.forEach((mp) => {
      if (mp.atlas && mp.apoyo && !CODIGO_APOYO_DE[mp.atlas]) {
        CODIGO_APOYO_DE[mp.atlas] = mp.codigo;
      }
    });
  }
  function codigoApoyo(m) {
    return (m && CODIGO_APOYO_DE[m.id]) || '';
  }

  /* ---------- nombre de archivo de una lámina ----------
     La regla de codificación del índice maestro (data/estructura_pr.json → codificacion) pide
     "M1.1.04_SusceptibilidadDeslizamientos_v01.pdf": código, nombre sin tildes ni espacios y
     versión. Antes el archivo salía con el nombre tal cual ("M0.0.02 División
     político-administrativa y localidades.png") y, al descargarlo, el navegador y el sistema
     operativo cambiaban cada letra acentuada por "_": llegaban archivos llamados
     "M0.0.02_Divisi_n_pol_tico-administrativa_y_localidades.png", imposibles de ordenar y de
     citar en el expediente. Se normaliza acá, antes de bajarlo. */
  function enCamello(texto) {
    return String(texto || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')   // quita tildes, diéresis y la ~ de la ñ
      .replace(/[^A-Za-z0-9]+/g, ' ')                      // todo lo demás separa palabras
      .trim().split(/\s+/).filter(Boolean)
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join('');
  }
  // Versión que escribió el usuario ("v02", "2", "V2"...) normalizada a "v02". Por defecto v01.
  function versionLamina() {
    const crudo = firmaDe('version');
    const n = String(crudo || '').replace(/[^0-9]/g, '');
    if (!n) return 'v01';
    return 'v' + String(parseInt(n, 10)).padStart(2, '0');
  }
  /* Arma el nombre final. `codigo` conserva sus puntos (M0.0.02 es el identificador que se
     cita en el INVU y sin puntos deja de serlo); el resto va en CamelCase. */
  function nombreArchivoLamina(codigo, nombre, ...extras) {
    const cod = String(codigo || '').replace(/[^A-Za-z0-9.]/g, '');
    return [cod, enCamello(nombre), ...extras.map(enCamello), versionLamina()]
      .filter(Boolean).join('_');
  }
  // Bloque del índice maestro (0 Mapa Base, 1 EsIVA, 2 Diagnóstico...) de cada mapa, para
  // agrupar el índice del atlas igual que el índice maestro y no por institución del
  // catálogo interno: un mismo bloque (p. ej. "0 · Mapa Base") reúne mapas que en
  // mapas_oficiales.json quedan repartidos entre Antropoaptitud y Diagnóstico, y agruparlos
  // por institución ahí se veía como si el bloque cambiara mapa a mapa.
  const BLOQUE_DE = {};
  const BLOQUE_INFO = {};
  if (estructura && Array.isArray(estructura.mapas)) {
    estructura.mapas.forEach((mp) => {
      if (mp.atlas && mp.bloque && !BLOQUE_DE[mp.atlas]) BLOQUE_DE[mp.atlas] = mp.bloque;
    });
  }
  if (estructura && Array.isArray(estructura.bloques)) {
    estructura.bloques.forEach((b) => { BLOQUE_INFO[b.codigo] = b; });
  }
  // Componente del índice maestro (0.0 Mapa Base, 1.1 Geoaptitud, 1.2 Bioaptitud...) de
  // cada mapa: es el mismo agrupado, más fino que el bloque, que ya usa "el generador de
  // mapas" (la vista de índice maestro de la pestaña Mapas, construirIndiceMaestro). El
  // encabezado de cada lámina exportada debe decir lo mismo que esa vista — antes decía la
  // institución cruda del catálogo interno (p. ej. "6. Diagnóstico físico-espacial" para
  // M0.0.01, que en el índice maestro es "0.0 · Mapa Base") y no coincidía.
  const COMPONENTE_DE = {};
  const COMPONENTE_INFO = {};
  if (estructura && Array.isArray(estructura.mapas)) {
    estructura.mapas.forEach((mp) => {
      if (mp.atlas && mp.componente && !COMPONENTE_DE[mp.atlas]) COMPONENTE_DE[mp.atlas] = mp.componente;
    });
  }
  if (estructura && Array.isArray(estructura.componentes)) {
    estructura.componentes.forEach((c) => { COMPONENTE_INFO[c.codigo] = c; });
  }
  // Rótulo del encabezado de la lámina: "0.0 · Mapa Base" si el mapa tiene componente del
  // índice maestro (igual que en "el generador de mapas"); si no (mapa de apoyo, sin
  // código oficial), se cae a la institución del catálogo interno, que es lo único que hay.
  function grupoLamina(m) {
    const comp = m && COMPONENTE_DE[m.id];
    if (comp && COMPONENTE_INFO[comp]) return `${comp} · ${COMPONENTE_INFO[comp].nombre}`;
    return (m && m.institucion) || '';
  }
  // Grupo bajo el que cae un mapa en el índice del atlas: el bloque del índice maestro
  // (rotulado "0 · Mapa Base", etc.) para los que tienen código oficial; todos los que NO
  // tienen código oficial —sin importar su institución del catálogo interno— caen juntos en
  // un único grupo "Mapas de apoyo" al final del índice, para que quede clara la distinción
  // que pidió el usuario entre los mapas oficiales del índice maestro y los de apoyo.
  function grupoIndice(m) {
    const bloque = m && BLOQUE_DE[m.id];
    if (bloque && BLOQUE_INFO[bloque]) {
      const b = BLOQUE_INFO[bloque];
      return { clave: 'b' + bloque, etiqueta: `${bloque} · ${b.nombre}`, icono: b.icono || '🗺' };
    }
    return { clave: 'apoyo', etiqueta: 'Mapas de apoyo (sin código oficial del índice maestro)', icono: '🧭' };
  }
  // Nombre con el que se rotula la lámina: el oficial del índice maestro si el mapa tiene
  // código asignado; si no, el nombre propio del atlas.
  function nombreMapa(m) {
    if (!m) return '';
    return NOMBRE_OFICIAL[m.id] || m.nombre || '';
  }
  // Siglas cortas del cantón, para nombres de archivo: iniciales de cada palabra del nombre
  // (sin contar artículos/preposiciones), p. ej. "San José" → "SJ", "Pérez Zeledón" → "PZ",
  // "Vázquez de Coronado" → "VC". Un nombre de una sola palabra usa sus 3 primeras letras
  // ("Puntarenas" → "PUN"). No hay una tabla oficial de siglas por cantón en Costa Rica: esto
  // es una abreviatura que se genera, pensada para que el archivo quede corto y legible.
  function siglasCanton(nombre) {
    if (!nombre) return '';
    const sinTildes = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '');
    const PREPOSICIONES = new Set(['de', 'del', 'la', 'las', 'los', 'el']);
    const palabras = sinTildes.split(/\s+/).filter((p) => p && !PREPOSICIONES.has(p.toLowerCase()));
    if (palabras.length >= 2) return palabras.map((p) => p[0].toUpperCase()).join('');
    return sinTildes.slice(0, 3).toUpperCase();
  }
  // Número de cantón oficial (código político-administrativo del IGN/INEC: provincia×100 +
  // cantón, p. ej. 101 = San José/San José, 601 = Puntarenas/Puntarenas): se usa solo la
  // parte de cantón, en dos dígitos ("01"), que es el número con que ese cantón se cita en
  // trámites oficiales (EsIVA, expediente INVU, etc.).
  function numeroCantonOficial() {
    const c = cantonSel && cantonSel.properties && cantonSel.properties.c;
    if (!c && c !== 0) return '';
    return String(c % 100).padStart(2, '0');
  }
  // Identificador compacto del cantón para nombres de archivo y de carpeta: "SJ-01".
  function identificadorCanton() {
    const nombre = $('selCanton') ? $('selCanton').value : '';
    const siglas = siglasCanton(nombre);
    const numero = numeroCantonOficial();
    return siglas && numero ? `${siglas}-${numero}` : (siglas || numero || '');
  }
  // Capas de insumo de un mapa (ya resuelto) que existen de verdad en capas.json y se pueden dibujar.
  /* Capas ráster servidas por WMS. Algunas fuentes oficiales no publican vectores, solo
     imágenes: el Mapa de Cobertura y usos de la tierra (REDD:MC13…MC21) y el Atlas Climático
     del IMN (normales 1991-2020) son así. Se declaran en capas.json con "formato": "wms",
     "archivo" (la base del servicio) y "wms_capa" (el nombre de la capa en ese servidor).
     No pasan por el camino vectorial: se dibujan como imagen (ver wmsDe). */
  function esCapaWMS(c) {
    return !!(c && c.formato === 'wms' && c.archivo && c.wms_capa);
  }
  function insumosRealesDe(m) {
    return (m?.insumos || []).filter((n) => {
      const c = capaPorNombre[n];
      // Las ráster salen por insumosWMSDe; acá solo lo que se dibuja como vectores.
      if (esCapaWMS(c)) return false;
      // Una capa calculada (pendientes) no tiene archivo, pero sí se puede dibujar.
      const a = c && archivoDeCapa(c);
      return c && (c.calculada || (a && !String(a).startsWith('api:')));
    });
  }
  // Insumos del mapa que son capas ráster WMS (imagen, no vectores).
  function insumosWMSDe(m) {
    return (m?.insumos || []).filter((n) => esCapaWMS(capaPorNombre[n]));
  }
  // Igual, pero a partir del id de un mapa del catálogo oficial.
  function insumosReales(id) { return insumosRealesDe(defMapa(id)); }
  const sePuedeVer = (m) => !m.solo_pdf && m.estado !== 'pendiente'
    && (insumosReales(m.id).length > 0 || insumosWMSDe(m).length > 0);
  const sePuedeImprimir = (m) => m.estado !== 'pendiente';

  // ---------- panel: capas base ----------
  const refFilasBase = {};
  function construirCapasBase() {
    const cont = $('capasBase');
    const disponibles = BASE_UI.filter((n) => capaPorNombre[n]);
    const g = document.createElement('div');
    g.className = 'grupo abierto';
    g.innerHTML = `
      <div class="grupo-cab">
        <span class="chev">▶</span><span class="emoji">🧱</span>
        <span class="nom">Cartografía base</span>
        <span class="cuenta" id="cuentaBase"></span>
      </div>
      <div class="grupo-cuerpo">
        <div class="grupo-desc">Se dibujan siempre debajo del mapa temático. Las densas (curvas, edificaciones) tardan más en cargar.</div>
      </div>`;
    g.querySelector('.grupo-cab').addEventListener('click', () => g.classList.toggle('abierto'));
    const cuerpo = g.querySelector('.grupo-cuerpo');
    disponibles.forEach((nombre) => {
      const fila = document.createElement('div');
      fila.className = 'fila';
      fila.innerHTML = `
        <button class="ctrl ojo" title="Ver / ocultar en el mapa">${ICO.ojoNo}</button>
        ${muestraHTML(nombre, 'swatch')}
        <div class="cuerpo"><div class="titulo">${nombre}</div></div>`;
      const btn = fila.querySelector('.ojo');
      btn.addEventListener('click', () => {
        const on = !baseVisibles.has(nombre);
        if (on) baseVisibles.add(nombre); else baseVisibles.delete(nombre);
        pintarBtnOjo(btn, on);
        fila.classList.toggle('viendo', on);
        refrescarVista();
      });
      refFilasBase[nombre] = { fila, btn };
      cuerpo.appendChild(fila);
    });
    cont.appendChild(g);
  }
  function pintarBtnOjo(btn, on) {
    btn.classList.toggle('on', on);
    btn.innerHTML = on ? ICO.ojo : ICO.ojoNo;
  }

  // ---------- panel: catálogo de mapas ----------
  const refFilasMapa = {};     // id -> {fila, btnOjo, btnImp}
  const refGrupos = [];        // {inst, el, cuenta}
  function construirCatalogo() {
    const catEl = $('catalogo');
    catalogo.instituciones.forEach((inst) => {
      const g = document.createElement('div');
      g.className = 'grupo' + (inst.id === 'fisico_espacial' ? ' abierto' : '');
      g.innerHTML = `
        <div class="grupo-cab">
          <span class="chev">▶</span><span class="emoji">${inst.icono || '🗺'}</span>
          <span class="nom">${inst.nombre}</span>
          <span class="cuenta"></span>
        </div>
        <div class="grupo-cuerpo">
          <div class="grupo-desc">${inst.descripcion}${inst.solo_pdf ? ' <b>Son resultados calculados: salen solo en el PDF.</b>' : ''}</div>
        </div>`;
      const cab = g.querySelector('.grupo-cab');
      cab.addEventListener('click', () => g.classList.toggle('abierto'));
      const cuerpo = g.querySelector('.grupo-cuerpo');

      // Subtítulo opcional dentro de una institución (p. ej. "Geodinámico externo",
      // "Recurso hídrico", "Amenazas naturales" en Geoaptitud): cada mapa puede traer
      // "grupo"; cuando cambia respecto al anterior se inserta un encabezado antes.
      let subgrupoAnterior = null;
      inst.mapas.forEach((raw) => {
        if (raw.grupo !== subgrupoAnterior) {
          subgrupoAnterior = raw.grupo;
          if (raw.grupo) {
            const sub = document.createElement('div');
            sub.className = 'subgrupo-tit';
            sub.textContent = raw.grupo;
            cuerpo.appendChild(sub);
          }
        }
        const m = Object.assign({ institucion: inst.nombre, solo_pdf: !!inst.solo_pdf }, raw);
        const verOk = sePuedeVer(m);
        const impOk = sePuedeImprimir(m);
        const fila = document.createElement('div');
        fila.className = 'fila';
        // Antes, el único modo de bajar UN mapa suelto era la tabla de índice maestro; en
        // este catálogo solo se podía "ver" (si no era solo_pdf) o esperar al botón de
        // "Atlas completo". Con eso, un mapa marcado solo_pdf (como venía Patrimonio
        // arqueológico, heredado del grupo IFA) no se podía ni ver ni bajar suelto. Ahora
        // cada fila trae sus propios botones 📄/🖼️, iguales a los de esa tabla.
        fila.innerHTML = `
          <button class="ctrl ojo" ${verOk ? '' : 'disabled'} title="${verOk ? 'Ver este mapa en pantalla (apaga el anterior)' : m.solo_pdf ? 'Se calcula al exportar; no se dibuja en pantalla' : 'Sin datos para dibujar'}">${ICO.ojoNo}</button>
          <div class="cuerpo">
            <div class="titulo"><b>${codigoDe(m)}</b> ${esc(nombreMapa(m))}
              <span class="badge ${m.estado}">${m.estado}</span>
              ${m.solo_pdf ? '<span class="badge pdf">solo PDF</span>' : ''}</div>
            <div class="desc">${m.descripcion}</div>
            ${m.faltante ? `<div class="falta">Falta: ${m.faltante}</div>` : ''}
            ${impOk ? accionesHTML(m.id, m.estado) : ''}
          </div>`;
        const btnOjo = fila.querySelector('.ojo');
        if (verOk) btnOjo.addEventListener('click', () => verMapa(m.id));
        fila.querySelectorAll('[data-descargar]').forEach((b) => {
          b.addEventListener('click', () => descargarMapa(b.dataset.descargar));
        });
        fila.querySelectorAll('[data-descargar-png]').forEach((b) => {
          b.addEventListener('click', () => descargarMapaPNG(b.dataset.descargarPng));
        });
        refFilasMapa[m.id] = { fila, btnOjo };
        cuerpo.appendChild(fila);
      });

      refGrupos.push({ inst, el: g, cuenta: g.querySelector('.cuenta') });
      catEl.appendChild(g);
    });
  }

  // ---------- ver ----------
  function verMapa(id) {
    mapaVisto = (mapaVisto === id) ? null : id;
    Object.entries(refFilasMapa).forEach(([k, r]) => {
      const on = k === mapaVisto;
      if (!r.btnOjo.disabled) pintarBtnOjo(r.btnOjo, on);
      r.fila.classList.toggle('viendo', on);
    });
    refrescarVista();
  }
  function marcarImprimir(id) {
    const on = !seleccion.has(id);
    if (on) seleccion.add(id); else seleccion.delete(id);
    actualizarResumen();
    actualizarExport();
    actualizarLeyenda();
  }
  function habilitarCatalogo(on) {
    $('catalogo').classList.toggle('bloqueado', !on);
    $('capasBase').classList.toggle('bloqueado', !on);
    $('hintCanton').style.display = on ? 'none' : '';
  }
  function actualizarResumen() {
    const cb = $('cuentaBase');
    if (cb) cb.textContent = baseVisibles.size ? `${baseVisibles.size} visibles` : '';
  }
  function actualizarExport() {
    $('btnAtlas').disabled = !cantonSel;
    if ($('btnAtlasPNG')) $('btnAtlasPNG').disabled = !cantonSel;
    if ($('btnImprimirVisor')) $('btnImprimirVisor').disabled = !cantonSel;
    if ($('btnVisorPNG')) $('btnVisorPNG').disabled = !cantonSel;
  }

  // ---------- vista del mapa principal ----------
  function capasVisibles() {
    const n = new Set();
    baseVisibles.forEach((x) => { if (capaPorNombre[x]) n.add(x); });
    if (mapaVisto) insumosReales(mapaVisto).forEach((x) => n.add(x));
    return n;
  }
  let cargando = false;
  let repetir = false;
  // Reparto por clase de pendiente del último cálculo; lo usa la leyenda.
  let repartoPendiente = null;
  async function refrescarVista() {
    if (!cantonSel) return;
    actualizarResumen();
    actualizarLeyenda();
    // Quita lo que ya no se ve (esto es inmediato, no espera descargas).
    const necesarias = capasVisibles();
    Object.keys(layerLookup).forEach((n) => {
      if (!necesarias.has(n)) { map.removeLayer(layerLookup[n]); delete layerLookup[n]; }
    });
    // Si ya hay una carga en curso, se marca para repetir al terminar (clics rápidos).
    if (cargando) { repetir = true; return; }
    cargando = true;
    const fallidas = [];
    // Aviso en pantalla: varias capas del SNIT/CNE tardan decenas de segundos y, sin esto,
    // el visor se queda quieto y parece trabado. Se dice qué capa se está bajando y cuántas
    // faltan; se apaga solo al terminar.
    const porBajar = Array.from(necesarias).filter((n) => !layerLookup[n]);
    let hechas = 0;
    for (const nombre of necesarias) {
      if (layerLookup[nombre]) continue;
      estadoCarga(`Bajando "${nombre}"…`,
        porBajar.length > 1 ? `capa ${hechas + 1} de ${porBajar.length}` : '');
      hechas++;
      const c = capaPorNombre[nombre];
      // Capas que no se descargan sino que se calculan acá mismo (pendientes desde el
      // modelo de elevación). Se dibujan como imagen, no como geometría.
      if (c && c.calculada === 'pendientes') {
        const elev = await elevacionDe(bboxDe(cantonSel), 64);
        if (!capasVisibles().has(nombre)) continue;
        const r = elev && pendientesDesdeElevacion(elev);
        if (!r) { fallidas.push(nombre); continue; }
        repartoPendiente = r.reparto;
        layerLookup[nombre] = L.imageOverlay(r.url,
          [[r.caja[1], r.caja[0]], [r.caja[3], r.caja[2]]], { opacity: 0.75, interactive: false }).addTo(map);
        continue;
      }
      const fc = await obtenerDatos(nombre);
      if (!capasVisibles().has(nombre)) continue;     // se apagó mientras cargaba
      if (!fc || !fc.features || !fc.features.length) { fallidas.push(nombre); continue; }
      layerLookup[nombre] = capaGeoJSON(nombre, fc).addTo(map);
    }
    cargando = false;
    estadoCarga(null);
    if (fallidas.length) avisar('No se pudo cargar: ' + fallidas.join(', '));
    actualizarLeyenda();
    if (repetir) { repetir = false; refrescarVista(); }
  }

  /* Cartelito fijo arriba del mapa mientras se baja algo. Con texto null se esconde.
     Existe porque varias capas oficiales tardan bastante y el visor, sin avisar nada, da la
     impresión de haberse trabado. */
  function estadoCarga(texto, detalle) {
    let caja = $('estadoCarga');
    if (!caja) {
      caja = document.createElement('div');
      caja.id = 'estadoCarga';
      caja.hidden = true;
      document.body.appendChild(caja);
    }
    if (!texto) { caja.hidden = true; return; }
    caja.innerHTML = `<span class="ec-giro">◴</span> <b>${texto}</b>` +
      (detalle ? ` <span class="ec-det">${detalle}</span>` : '');
    caja.hidden = false;
  }

  // Leyenda de lo que se está viendo ahora mismo (y de la rampa IFA si hay mapas IFA marcados).
  function actualizarLeyenda() {
    const el = $('leyenda');
    if (!cantonSel) { el.innerHTML = '<h3>Simbología</h3><div class="vacia">Elegí un cantón para empezar.</div>'; return; }
    let h = '<h3>Simbología</h3>';
    h += `<div class="lg"><span class="sw linea" style="border-top-color:#d11a1a;border-top-style:dashed"></span>Límite cantonal</div>`;
    [...baseVisibles].forEach((n) => {
      const cargada = !!layerLookup[n];
      h += `<div class="lg">${muestraHTML(n)}<span${cargada ? '' : ' class="vacia"'}>${n}${cargada ? '' : ' (cargando…)'}</span></div>`;
      // La pendiente no se explica con un cuadrito de color: lo que sirve es saber cuánto
      // del cantón cae en cada clase, porque eso es lo que condiciona dónde se puede urbanizar.
      const c = capaPorNombre[n];
      if (cargada && c && c.calculada === 'pendientes' && repartoPendiente) {
        repartoPendiente.forEach((r) => {
          h += `<div class="lg" style="padding-left:14px">` +
               `<span class="sw" style="background:${r.color};border-color:#0004"></span>` +
               `${r.clase} · ${r.etiqueta} <b>${r.pct.toFixed(1)} %</b></div>`;
        });
      }
    });
    if (mapaVisto) {
      const m = defMapa(mapaVisto);
      h += `<div class="tit-mapa">${codigoDe(m)} ${esc(nombreMapa(m))}</div>`;
      insumosReales(mapaVisto).forEach((n) => {
        const cargada = !!layerLookup[n];
        h += `<div class="lg">${muestraHTML(n)}<span${cargada ? '' : ' class="vacia"'}>${n}${cargada ? '' : ' (cargando…)'}</span></div>`;
      });
    }
    const hayIFA = [...seleccion].some((id) => (defMapa(id) || {}).solo_pdf);
    if (hayIFA) {
      h += '<div class="tit-mapa">Índice de Fragilidad Ambiental (sale en el PDF)</div>';
      RAMPA_IFA.forEach(([t, c]) => { h += `<div class="lg"><span class="sw" style="background:${c};border-color:#0004"></span>${t}</div>`; });
    }
    el.innerHTML = h;
  }

  // Subtítulos dentro de un componente del índice maestro (hoy solo Geológico: sus 15
  // factores se leen en 3 grupos, aunque todos comparten el código de componente "1.1").
  // 2026-12-02: desde que los 15 factores llevan código M propio (M1.1.01 a M1.1.15; ver
  // el comentario en scripts/construir_estructura_pr.py, Bloque 1 · Geológico), las claves
  // de este objeto llevan la "M" también. Pendientes (1.1.16) y Deslizamientos (1.1.17) sí
  // siguen sin "M" — son capas de apoyo puras, no factores propios.
  // 2027-01-01: se movió esta constante para acá arriba (antes vivía junto a
  // construirIndiceMaestro, mucho más abajo en el script). El setTimeout de la línea
  // siguiente solo difiere su callback al próximo tick, no espera a que el script entero
  // termine de ejecutarse: si para ese momento la ejecución seguía detenida en un `await`
  // anterior a donde SUBGRUPOS_MAPA se declaraba, construirIndiceMaestro() reventaba con
  // "Cannot access 'SUBGRUPOS_MAPA' before initialization" a medio camino, y el índice
  // maestro (con él, varias filas de mapas, no solo una) quedaba a medio construir. Al
  // declararla antes de este punto deja de depender de esa carrera.
  const SUBGRUPOS_MAPA = {
    'M1.1.01': 'Geodinámico externo', 'M1.1.02': 'Geodinámico externo',
    'M1.1.03': 'Geodinámico externo', 'M1.1.04': 'Geodinámico externo',
    'M1.1.05': 'Geodinámico externo',
    'M1.1.06': 'Recurso hídrico', 'M1.1.07': 'Recurso hídrico',
    'M1.1.08': 'Recurso hídrico', 'M1.1.09': 'Recurso hídrico',
    'M1.1.10': 'Recurso hídrico',
    'M1.1.11': 'Amenazas naturales', 'M1.1.12': 'Amenazas naturales',
    'M1.1.13': 'Amenazas naturales', 'M1.1.14': 'Amenazas naturales',
    'M1.1.15': 'Amenazas naturales',
    // Pendientes y Deslizamientos son capas de apoyo adicionales (no son parte de los 15
    // factores del Excel): comparten un subtítulo propio al final, para no mezclarlas con
    // "Amenazas naturales" ni duplicar ese encabezado.
    'M1.1.A1': 'Capas de apoyo adicionales',
    'M1.1.A2': 'Capas de apoyo adicionales',
  };

  // ---------- selector de cantón ----------
  construirCapasBase();
  construirCatalogo();
  /* La pestaña de arranque es "Mapas" (índice maestro), no el Visor: es donde se generan
     las láminas oficiales, que es lo que se usa la mayor parte del tiempo.

     Por qué esto espera en vez de arrancar de una: todo este archivo es una sola función
     async, y acá abajo hay `await` (el de baseCantones, sin ir más lejos). Un
     `setTimeout(..., 0)` se dispara DURANTE esa espera, o sea antes de que la ejecución
     llegue a las constantes declaradas más abajo. Y construirEstructura() las usa: cada vez
     que una lámina nueva toca otra de esas constantes, reventaba con
     "Cannot access 'X' before initialization" y el índice se cortaba a la mitad. Ya pasó con
     SUBGRUPOS_MAPA y volvió a pasar con ICONO_CAPA.

     Mover la constante de turno hacia arriba tapa el caso, no la causa. Acá se espera a que
     el script termine de declararse: la promesa se resuelve en la última línea del archivo.
     El respaldo de 4 segundos existe para que, si algo truena a mitad de camino, el índice
     igual aparezca con lo que haya en vez de dejar la pantalla en blanco. */
  let marcarScriptListo;
  const scriptListo = new Promise((resolver) => { marcarScriptListo = resolver; });
  scriptListo.then(() => mostrarVista('estructura'));
  setTimeout(() => marcarScriptListo(), 4000);

  const baseCantones = await fetch('https://planoexactocr.com/data/cantones.geojson').then((r) => r.json()).catch(() => null);
  cantonesTodos = baseCantones;
  /* Contorno del país (tierra firme): la unión de todos los cantones, sin los agujeros
     interiores. Hace falta porque el dataset de cantones del IGN viene muy simplificado y
     cada cantón se simplificó por su cuenta: entre dos vecinos quedan huecos de hasta ~1 km
     que no son de ninguno. Si el mar se deduce como "lo que no es ningún cantón", esos
     huecos salen pintados de azul en plena montaña. Con el contorno del país el mar lo
     define la costa de verdad. Si el archivo no carga, más abajo se cae al método viejo. */
  paisTierra = await fetch('https://planoexactocr.com/data/pais.geojson')
    .then((r) => r.json())
    .then((fc) => (fc && fc.features && fc.features[0] ? fc.features[0] : null))
    .catch(() => null);
  // Panamá y Nicaragua, solo para que en los cantones fronterizos ese territorio salga gris
  // oscuro (país vecino) y no azul (mar): sin esto, "tierra" era nada más Costa Rica, y
  // cualquier terreno fuera del contorno del país —aunque fuera tierra firme real al otro
  // lado de la frontera— se leía como mar. Dato bajo de world-countries (npm), liviano,
  // no hace falta más detalle porque es solo contexto de fondo, no una capa que se analiza.
  paisesVecinos = await fetch('https://planoexactocr.com/data/paises_vecinos.geojson')
    .then((r) => r.json())
    .catch(() => null);
  if (baseCantones) {
    const sel = $('selCanton');
    // Agrupar cantones por provincia según código político-administrativo (c: 1xx=SJ, 2xx=Alajuela, …)
    const PROVINCIAS = { 1:'San José', 2:'Alajuela', 3:'Cartago', 4:'Heredia', 5:'Guanacaste', 6:'Puntarenas', 7:'Limón' };
    const porProvincia = {};
    baseCantones.features.forEach((f) => {
      const prov = Math.floor(f.properties.c / 100);
      if (!porProvincia[prov]) porProvincia[prov] = [];
      porProvincia[prov].push({ c: f.properties.c, k: f.properties.k });
    });
    Object.keys(porProvincia).sort((a, b) => a - b).forEach((prov) => {
      const grupo = document.createElement('optgroup');
      grupo.label = PROVINCIAS[prov] || `Provincia ${prov}`;
      porProvincia[prov].sort((a, b) => a.c - b.c).forEach(({ k }) => {
        const opt = document.createElement('option');
        opt.value = k; opt.textContent = k;
        grupo.appendChild(opt);
      });
      sel.appendChild(grupo);
    });
    sel.addEventListener('change', () => {
      if (!sel.value) { cantonSel = null; habilitarCatalogo(false); actualizarExport(); actualizarLeyenda(); return; }
      cantonSel = baseCantones.features.find((f) => f.properties.k === sel.value) || null;
      if (!cantonSel) return;
      aplicarPapel();                          // la hoja se acuesta o se para según el cantón
      aplicarIdentidadCanton(sel.value);
      datosCapa.clear();                       // el cache es por cantón
      crudoPorUrl.clear();                     // y la caché cruda por URL (las URL llevan el bbox del cantón)
      estadoCapasPorFuente.clear(); pintarEstadoCapas(); // la fecha de las capas guardadas también es por cantón
      geomCantonCache.clear();                 // geometría precisa del cantón
      Object.keys(layerLookup).forEach((n) => { map.removeLayer(layerLookup[n]); delete layerLookup[n]; });
      // Capas base por defecto, la primera vez.
      if (!baseVisibles.size) {
        BASE_POR_DEFECTO.forEach((n) => {
          if (!capaPorNombre[n] || !refFilasBase[n]) return;
          baseVisibles.add(n);
          pintarBtnOjo(refFilasBase[n].btn, true);
          refFilasBase[n].fila.classList.add('viendo');
        });
      }
      habilitarCatalogo(true);
      if (cantonLayer) map.removeLayer(cantonLayer);
      if (maskPreview) { map.removeLayer(maskPreview); maskPreview = null; }
      // Máscara: tapa en gris claro todo lo que esté fuera del cantón.
      maskPreview = ponerMascara(map, cantonSel, '#dfe3e8');
      cantonLayer = L.geoJSON(cantonSel, { pane: 'encima', interactive: false,
        style: { color: '#d11a1a', weight: 2, dashArray: '6 3', fill: false } }).addTo(map);
      map.fitBounds(L.geoJSON(cantonSel).getBounds(), { padding: [20, 20] });
      actualizarExport();
      refrescarVista();
      if (!$('estructura').hidden) construirEstructura();   // quita el aviso de "elegí cantón"
      if (!$('datosInec').hidden) construirDatosInec();     // refresca datos INEC si esa pestaña está visible
    });

    /* ---------- llegar desde el calibrador a un mapa concreto ----------
       El calibrador enlaza cada mapa del índice maestro con
       atlas.planoexactocr.com/?canton=<cantón>&mapa=<id>. Acá se lee ese enlace: se elige el
       cantón, y si el mapa se puede dibujar se prende solo; si todavía no se puede, se abre
       la pestaña de estructura en ese mapa, que es donde se ve qué le falta.

       Con &captura=1 además, en vez de abrir la pestaña del mapa para que la persona lo vea,
       arma la lámina en silencio y se la manda por postMessage a quien abrió esta página —
       es como abre el calibrador esta misma página, en un iframe invisible, para traerse el
       PNG del mapa y meterlo en su PDF (ver capturarMapa en diagnostico.js). Necesita sesión
       de Cloudflare Access igual que cualquier otra visita al atlas: si no hay sesión, esta
       página ni carga y el calibrador avisa que no hubo respuesta. */
    const entrada = new URLSearchParams(location.search);
    const cantonPedido = (entrada.get('canton') || '').trim();
    const mapaPedido = (entrada.get('mapa') || '').trim();
    const capturaPedida = entrada.get('captura') === '1';
    if (cantonPedido) {
      // Se busca sin tildes ni mayúsculas, porque el nombre viaja escrito a mano.
      const plano = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
      const calce = nombres.find((n) => plano(n) === plano(cantonPedido));
      if (calce) {
        sel.value = calce;
        sel.dispatchEvent(new Event('change'));
        if (capturaPedida && mapaPedido) {
          capturarParaCalibrador(mapaPedido);
        } else if (mapaPedido) {
          // El cambio de cantón carga capas; se espera un respiro antes de ir al mapa.
          setTimeout(() => irAlMapa(mapaPedido), 400);
        }
      } else if (capturaPedida && mapaPedido) {
        window.parent.postMessage({ tipo: 'pe-mapa-png', ok: false, mapa: mapaPedido, error: `no encontré el cantón "${cantonPedido}"` }, destinoCaptura());
      } else {
        avisar(`No encontré el cantón "${cantonPedido}" en la lista.`);
      }
    } else if (mapaPedido) {
      if (capturaPedida) {
        window.parent.postMessage({ tipo: 'pe-mapa-png', ok: false, mapa: mapaPedido, error: 'no venía el cantón' }, destinoCaptura());
      } else {
        irAlMapa(mapaPedido);
      }
    }
  }

  // Lleva la vista al mapa pedido: lo prende si se puede ver, y si no lo muestra en la
  // estructura, resaltado, que es donde se explica qué insumo le falta.
  function irAlMapa(id) {
    const m = defMapa(id);
    if (!m) { avisar(`No encontré el mapa "${id}" en el catálogo del atlas.`); return; }
    const ref = refFilasMapa[id];
    if (ref && ref.btnOjo && !ref.btnOjo.disabled) {
      const grupo = ref.fila.closest('.grupo');
      if (grupo) grupo.classList.add('abierto');     // si venía plegado, se abre
      verMapa(id);
      mostrarVista('visor');
      ref.fila.scrollIntoView({ block: 'center' });
      resaltar(ref.fila);
      avisar(`Mostrando «${m.nombre}».`);
      return;
    }
    // Todavía no se puede dibujar: se abre la estructura, que es donde se dice qué le falta.
    mostrarVista('estructura');
    const caja = document.querySelector(`#estCuerpo [data-mapa="${CSS.escape(id)}"]`);
    if (caja) {
      const eje = caja.closest('.est-eje');
      if (eje) eje.classList.add('abierto');    // si venía plegado, se abre
      caja.scrollIntoView({ block: 'center' }); resaltar(caja);
    }
    avisar(`«${m.nombre}» todavía no se puede dibujar; acá se ve qué le falta.`);
  }

  function resaltar(el) {
    el.classList.add('resaltado');
    setTimeout(() => el.classList.remove('resaltado'), 6000);
  }

  // ---------- tamaño de papel ----------
  // Las medidas van en milímetros y en apaisado (ancho × alto), que es como se arma una
  // lámina de Plan Regulador.
  //
  // OJO, acá estaba el error que recortaba el PDF: la regla @page de CSS solo entiende los
  // nombres de papel hasta A3. "size: A2" no existe en el estándar, el navegador la ignora,
  // se va al tamaño por omisión (Carta) y la lámina sale cortada —o encogida, si el diálogo
  // trae puesto "ajustar a la página", que es lo que se veía como mala resolución—. Por eso
  // ahora se escribe la medida exacta ("size: 594mm 420mm"), que sí respeta en cualquier
  // tamaño, A1 incluido.
  /* Tamaños de hoja. El MAPRIOT (INVU, 2.9.4 "Atlas Cartográfico del Diagnóstico
     Territorial") exige para los mapas del atlas "como mínimo el tamaño de hoja Tabloide,
     correspondiente a medidas de 432 mm de largo por 279 mm de ancho". Por eso:
     - Tabloide (431,8 × 279,4 = 17 × 11 pulgadas) es el mínimo oficial y el que viene por
       defecto: es la hoja que el INVU espera recibir.
     - A3, A2 y A1 están por encima del mínimo y sirven igual (A3 es 12 mm más angosto que
       Tabloide en el lado largo, pero más alto y de mayor área, así que se acepta).
     - Carta queda MUY por debajo del mínimo: se mantiene solo para borradores internos y
       está rotulada como fuera de norma en el selector. No entregar un atlas en Carta.
     `minimo_invu` marca cuáles cumplen, para poder avisarlo sin volver a hardcodear medidas. */
  const PAPELES = {
    'A1': { w: 841, h: 594, minimo_invu: true },
    'A2': { w: 594, h: 420, minimo_invu: true },
    'A3': { w: 420, h: 297, minimo_invu: true },
    'Tabloide': { w: 431.8, h: 279.4, minimo_invu: true },
    'Carta': { w: 279.4, h: 215.9, minimo_invu: false }
  };
  // Escalas que recomienda el MAPRIOT para el Mapa Base (2.7.2): 1:10.000 en zonas urbanas o
  // de alta densidad de información y 1:25.000 para cantones completos o zonas rurales. El
  // Anexo 1 del DE 44710 admite 1:50.000, pero solo en sectores rurales extensos y
  // justificándolo. Si la lámina sale más gruesa que 1:25.000 se avisa en pantalla (no en la
  // lámina: el aviso es para quien la arma, no parte del entregable).
  const ESCALA_MAX_INVU = 25000;
  const ANCHO_BASE = 279.4;   // ancho de una Carta apaisada; es la referencia de --k

  // Proporción ancho/alto del cantón elegido. Sirve para acostar o parar la hoja sola.
  function formaCanton() {
    if (!cantonSel) return 1.3;
    try {
      const b = cajaMerc([cantonSel]);
      const alto = b[3] - b[1];
      return alto > 0 ? (b[2] - b[0]) / alto : 1.3;
    } catch (e) { return 1.3; }
  }

  function papelActual() {
    const nombre = $('selPapel').value;
    const p = PAPELES[nombre] || PAPELES['A2'];
    const modo = ($('selOrient') && $('selOrient').value) || 'auto';
    // El mapa ocupa ~78 % del ancho de la hoja (el resto es el cajetín), así que la hoja
    // acostada le queda bien a un cantón ancho y la parada a uno alargado.
    const aspecto = formaCanton();
    const vertical = modo === 'vertical' || (modo === 'auto' && aspecto < 0.82);
    const w = vertical ? p.h : p.w;
    const hNom = vertical ? p.w : p.h;
    /* El recuadro del mapa ocupa ~72 % del ancho de hoja (el resto es el cajetín) y, al
       tamaño nominal, ~78 % del alto (el resto es cabecera y márgenes). Esas dos fracciones
       vienen de la maqueta (CSS) y no cambian si acortamos el alto, porque todo lo demás
       escala con el ANCHO (--k), que queda fijo. Así se puede despejar el alto que el
       cantón de verdad necesita, para no imprimir una hoja más larga de lo que da el
       contenido (p.ej. Liberia, muy alargado de norte a sur, quedaba con medio metro de
       hoja vacío abajo). */
    let h = hNom;
    if (cantonSel) {
      const mapaAncho = w * 0.72;
      const holgura = hNom * (1 - 0.78);
      const altoIdeal = mapaAncho / aspecto + holgura;
      // Nunca más larga que el tamaño nominal, ni más corta que ~55 % (para que el
      // cajetín y la cabecera no se aprieten demasiado).
      h = Math.min(hNom, Math.max(hNom * 0.55, altoIdeal));
    }
    // hNom (alto nominal, SIN el recorte por forma del cantón) se expone aparte porque la
    // portada/índice del atlas no es un mapa: no debe heredar el recorte pensado para que el
    // mapa no deje aire de sobra, o el índice se queda sin espacio y las últimas filas se
    // cortan (justo lo que se veía al exportar en horizontal con un cantón alargado).
    return { nombre, w, h, hNom, vertical, k: w / ANCHO_BASE };
  }

  function aplicarPapel() {
    const p = papelActual();
    const l = $('laminas');
    l.style.setProperty('--pw', p.w + 'mm');
    l.style.setProperty('--ph', p.h + 'mm');
    l.style.setProperty('--k', p.k.toFixed(4));
    $('estiloPapel').textContent = `@page { size: ${p.w}mm ${p.h}mm; margin: 0; }`;
  }
  $('selPapel').addEventListener('change', aplicarPapel);
  $('selOrient').addEventListener('change', aplicarPapel);
  aplicarPapel();

  // ---------- firma de la lámina (quién la elaboró y quién la firma) ----------
  // Se guardan en el navegador para no volver a escribirlas en cada sesión.
  // `version` es la versión de la lámina (v01, v02...) que pide la regla de codificación del
  // índice maestro: "Versiones: sufijo _v01, _v02 en el archivo; versión y fecha en el
  // cajetín". Antes no existía, así que los archivos salían sin versión y dos entregas al
  // INVU se distinguían solo por la fecha del sistema operativo.
  const FIRMA = { elabora: 'inpElabora', profesional: 'inpProfesional', version: 'inpVersion' };
  Object.entries(FIRMA).forEach(([clave, id]) => {
    const campo = $(id);
    if (!campo) return;
    try { campo.value = localStorage.getItem('px_' + clave) || ''; } catch (e) { /* sin memoria */ }
    campo.addEventListener('input', () => {
      try { localStorage.setItem('px_' + clave, campo.value); } catch (e) { /* sin memoria */ }
    });
  });
  const firmaDe = (clave) => (($(FIRMA[clave]) || {}).value || '').trim();

  // ---------- exportar configuración ----------
  function configActual() {
    return {
      municipalidad: muniNombreVal || null,
      logo: muniLogo,
      canton: $('selCanton').value || null,
      proyeccion: catalogo.proyeccion,
      papel: papelActual().nombre,
      orientacion: papelActual().vertical ? 'vertical' : 'apaisado',
      elaborado_por: firmaDe('elabora') || null,
      profesional_responsable: firmaDe('profesional') || null,
      capas_base: [...baseVisibles],
      mapas: [...seleccion],
      generado: new Date().toISOString().slice(0, 10)
    };
  }
  $('btnReset').addEventListener('click', () => location.reload());

  // ---------- gaveta del panel en celular (ver CSS "@media (max-width: 780px)") ----------
  // En pantalla ancha el panel va fijo al lado del mapa; en celular no cabe, así que se
  // desliza encima como una gaveta que este botón abre y cierra. Tocar el telón de fondo
  // u ✕ también la cierra. En pantalla ancha estos tres controles no hacen nada visible
  // (el panel ya está siempre donde debe, y btnPanelMovil queda oculto por mostrarVista()).
  $('btnPanelMovil').addEventListener('click', () => $('app').classList.toggle('panel-movil-abierto'));
  $('panelFondo').addEventListener('click', () => $('app').classList.remove('panel-movil-abierto'));
  $('btnCerrarPanelMovil').addEventListener('click', () => $('app').classList.remove('panel-movil-abierto'));

  /* ---------- dibujo vectorial de las láminas ----------
     Antes las láminas eran mapas de Leaflet. El problema: Leaflet redondea cada coordenada
     al píxel entero del contenedor (latLngToLayerPoint hace _round), así que al acercarse en
     el PDF las edificaciones se veían como triángulos y manchas, y las vías como churros.
     Acá se dibuja un SVG propio con las coordenadas completas: el PDF queda vectorial de
     verdad y aguanta cualquier zoom. Los grosores van con vector-effect="non-scaling-stroke",
     o sea que se miden en el papel y no se deforman con el tamaño del dibujo. */

  const UV = 10000;                       // ancho del viewBox, en unidades internas
  const R2D = 180 / Math.PI;

  function mercator(lon, lat) {
    const l = Math.max(-85, Math.min(85, lat));
    return [lon, Math.log(Math.tan((90 + l) * Math.PI / 360)) * R2D];
  }

  // Separa una geometría GeoJSON en anillos (polígonos), líneas y puntos.
  function partesDe(geom, acum) {
    const r = acum || { anillos: [], lineas: [], puntos: [] };
    if (!geom) return r;
    const c = geom.coordinates;
    switch (geom.type) {
      case 'Point': r.puntos.push(c); break;
      case 'MultiPoint': c.forEach((p) => r.puntos.push(p)); break;
      case 'LineString': r.lineas.push(c); break;
      case 'MultiLineString': c.forEach((l) => r.lineas.push(l)); break;
      case 'Polygon': c.forEach((a) => r.anillos.push(a)); break;
      case 'MultiPolygon': c.forEach((p) => p.forEach((a) => r.anillos.push(a))); break;
      case 'GeometryCollection': (geom.geometries || []).forEach((g) => partesDe(g, r)); break;
    }
    return r;
  }

  // Recuadro [x0,y0,x1,y1] en coordenadas Mercator de una lista de features.
  function cajaMerc(features) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    const ver = (pt) => {
      const m = mercator(pt[0], pt[1]);
      if (m[0] < a) a = m[0]; if (m[1] < b) b = m[1];
      if (m[0] > c) c = m[0]; if (m[1] > d) d = m[1];
    };
    features.forEach((f) => {
      const p = partesDe(f.geometry);
      p.anillos.forEach((l) => l.forEach(ver));
      p.lineas.forEach((l) => l.forEach(ver));
      p.puntos.forEach(ver);
    });
    return [a, b, c, d];
  }

  // Estira el recuadro para que calce con la proporción del contenedor (sin deformar).
  function ajustarCaja(bb, aspecto) {
    let [x0, y0, x1, y1] = bb;
    const w = x1 - x0, h = y1 - y0;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    let nw = w, nh = h;
    if (w / h > aspecto) nh = w / aspecto; else nw = h * aspecto;
    return [cx - nw / 2, cy - nh / 2, cx + nw / 2, cy + nh / 2];
  }

  // Función que convierte [lon,lat] a coordenadas del viewBox.
  function proyector(bb, W, H) {
    const sx = W / (bb[2] - bb[0]), sy = H / (bb[3] - bb[1]);
    return (pt) => {
      const m = mercator(pt[0], pt[1]);
      return [(m[0] - bb[0]) * sx, (bb[3] - m[1]) * sy];
    };
  }

  function dDe(listas, px, cerrar) {
    let d = '';
    for (const pts of listas) {
      if (!pts || pts.length < 2) continue;
      for (let i = 0; i < pts.length; i++) {
        const q = px(pts[i]);
        d += (i ? 'L' : 'M') + q[0].toFixed(2) + ' ' + q[1].toFixed(2);
      }
      if (cerrar) d += 'Z';
    }
    return d;
  }

  /* Suaviza un anillo YA PROYECTADO (en píxeles), cortando esquinas (Chaikin). El límite
     cantonal del IGN que se usa acá (data/cantones.geojson, liviano a propósito para que
     cargue rápido en el navegador) trae muy pocos vértices por cantón —apenas 15-30 en
     total—, así que a la escala de una lámina (1:10 000 a 1:40 000) se ve como un polígono
     de pocos lados, no como un límite real. Esto no agrega precisión que no exista: solo
     ablanda el trazo para que no se note tanto la baja resolución del dato. Una pasada
     (o dos) alcanza; no se usa en las capas temáticas (suelos, etc.), que si tienen el
     detalle real y no hay que disimular nada ahí. */
  function suavizarAnillo(pts, pasadas) {
    let r = pts;
    for (let it = 0; it < pasadas; it++) {
      const n = r.length;
      if (n < 3) return r;
      const out = new Array(n * 2);
      for (let i = 0; i < n; i++) {
        const a = r[i], b = r[(i + 1) % n];
        out[i * 2] = [a[0] + (b[0] - a[0]) * 0.25, a[1] + (b[1] - a[1]) * 0.25];
        out[i * 2 + 1] = [a[0] + (b[0] - a[0]) * 0.75, a[1] + (b[1] - a[1]) * 0.75];
      }
      r = out;
    }
    return r;
  }

  // Como dDe, pero suaviza cada anillo antes de armar el trazo (ver suavizarAnillo arriba).
  function dSuaveDe(listas, px, cerrar, pasadas) {
    let d = '';
    for (const pts of listas) {
      if (!pts || pts.length < 2) continue;
      // GeoJSON repite el primer punto al final de un anillo cerrado; hay que quitarlo antes
      // de suavizar en ciclo (si no, la "costura" queda con un vértice duplicado y raro).
      const cerrado = pts.length > 2 &&
        Math.abs(pts[0][0] - pts[pts.length - 1][0]) < 1e-9 &&
        Math.abs(pts[0][1] - pts[pts.length - 1][1]) < 1e-9;
      let proy = pts.map((pt) => px(pt));
      if (cerrado) proy = proy.slice(0, -1);
      const suave = pasadas > 0 ? suavizarAnillo(proy, pasadas) : proy;
      suave.forEach((q, j) => { d += (j ? 'L' : 'M') + q[0].toFixed(2) + ' ' + q[1].toFixed(2); });
      if (cerrado || cerrar) d += 'Z';
    }
    return d;
  }

  // Dibuja una capa completa (polígonos + líneas + puntos) con su simbología.
  // `anchoVB` es el ancho del viewBox donde se dibuja (para el radio de los puntos): el mapa
  // usa UV (10000); el recuadro de detalle usa su propio ancho (1000), si no los puntos saldrían
  // 10 veces más grandes ahí.
  function capaSVG(nombre, fc, px, k, anchoVB) {
    const vb = anchoVB || UV;
    const e = estiloDe(nombre);
    const peso = Math.max(e.peso * k, 0.05);
    // Tamaño de punto: por defecto 1 (el radio de siempre); una capa puede pedir un radio
    // más grande en simbologia.json ("escala_punto": 1.6, por ejemplo) cuando sus puntos
    // quedan ilegibles — señas de servicio (postes, radiobases, ASADAS, salud, educación)
    // suelen necesitar esto más que otras capas más densas.
    const escP = e.escala_punto || 1;
    const dash = dashDe(e.trazo, k);
    const atrDash = dash ? ` stroke-dasharray="${dash}"` : '';
    // Simbología categórica: polígonos coloreados por el valor de un campo (órdenes de suelo,
    // clases de capacidad de uso, zonas de vida, etc.). Se agrupan por color y se dibuja un
    // path por grupo; la leyenda la arma el bucle de láminas con las categorías presentes.
    if (e.categorias && e.categorias.campo) {
      const campo = e.categorias.campo;
      const grupos = new Map();
      const gruposPuntos = new Map();
      (fc.features || []).forEach((f) => {
        const p = partesDe(f.geometry);
        const col = colorCategoria(e.categorias, f.properties ? f.properties[campo] : null);
        if (p.anillos.length) {
          if (!grupos.has(col)) grupos.set(col, []);
          grupos.get(col).push(...p.anillos);
        }
        if (p.puntos.length) {
          if (!gruposPuntos.has(col)) gruposPuntos.set(col, []);
          // Se guarda el punto junto con su "reino" (animal/vegetal/otro, ver gbifAmenazadasFC
          // y gbifEndemicosArbolesFC), no el punto suelto: la capa "nube" de más abajo lo
          // necesita para diferenciar fauna de flora en el marcador de encima.
          p.puntos.forEach((pt) => gruposPuntos.get(col).push(
            { punto: pt, reino: f.properties ? f.properties.reino : null }));
        }
      });
      const borde = Math.max(peso * 0.5, 0.04);
      let sc = '';
      // fill-rule "nonzero" (no "evenodd"): los datos de fuentes externas (CNE/SNIT, IGN,
      // etc.) traen a veces anillos que se autocruzan o vienen mal cerrados. Con evenodd
      // ese defecto se lee como un hueco o, peor, infla una cuña triangular gigante que no
      // tiene nada que ver con el dato real (el mismo bug que se corrigió para el límite
      // cantonal). Con nonzero el relleno queda sólido pase lo que pase con el autocruce.
      for (const [col, anillos] of grupos) {
        sc += `<path d="${dDe(anillos, px, true)}" fill="${col}" fill-opacity="${e.relleno || 0.7}"` +
              ` fill-rule="nonzero" stroke="${col}" stroke-width="${borde}"` +
              ` vector-effect="non-scaling-stroke" stroke-linejoin="miter"/>`;
      }
      // Puntos categorizados (p. ej. especies amenazadas por categoría UICN o árboles
      // endémicos): si la capa pide "nube" en simbologia.json, cada registro se dibuja dos
      // veces —una mancha difusa grande (semitransparente, con desenfoque) y encima un
      // marcador chico y nítido— en vez de un único círculo suelto. Donde los registros se
      // apelotonan, las manchas se superponen y se intensifican solas (misma opacidad sobre
      // sí misma), sin tener que calcular aparte una grilla de densidad: se leen como una
      // nube, más oscura donde hay más incidencia/vulnerabilidad. El marcador de encima además
      // distingue fauna (círculo) de flora (triángulo) por el "reino" de cada registro.
      if (e.nube) {
        const rNube = (vb / 230) * k;
        const rMarca = (vb / 620) * k;
        for (const [col, puntos] of gruposPuntos) {
          const idF = `nube${_nubeIdSeq++}`;
          sc += `<filter id="${idF}" x="-150%" y="-150%" width="400%" height="400%">` +
                `<feGaussianBlur stdDeviation="${(rNube * 0.55).toFixed(2)}"/></filter>`;
          puntos.forEach(({ punto: p, reino }) => {
            const q = px(p);
            sc += `<circle cx="${q[0].toFixed(2)}" cy="${q[1].toFixed(2)}" r="${rNube.toFixed(2)}" ` +
                  `fill="${col}" fill-opacity="0.24" filter="url(#${idF})"/>`;
            if (reino === 'vegetal') {
              // Triángulo (flora): mismo color, mismo "peso" visual que el círculo de fauna.
              const s = rMarca * 1.7;
              const d = `M ${q[0].toFixed(2)} ${(q[1] - s).toFixed(2)} ` +
                        `L ${(q[0] + s * 0.87).toFixed(2)} ${(q[1] + s * 0.5).toFixed(2)} ` +
                        `L ${(q[0] - s * 0.87).toFixed(2)} ${(q[1] + s * 0.5).toFixed(2)} Z`;
              sc += `<path d="${d}" fill="${col}" stroke="#fff" ` +
                    `stroke-width="${0.3 * k}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
            } else {
              // Círculo (fauna, o si no se sabe el reino: por defecto redondo).
              sc += `<circle cx="${q[0].toFixed(2)}" cy="${q[1].toFixed(2)}" r="${rMarca.toFixed(2)}" ` +
                    `fill="${col}" stroke="#fff" stroke-width="${0.3 * k}" vector-effect="non-scaling-stroke"/>`;
            }
          });
        }
        return sc;
      }
      // Puntos categorizados normales (el resto de las capas): un círculo por punto,
      // coloreado igual que su grupo, mismo tamaño que un punto normal.
      for (const [col, puntos] of gruposPuntos) {
        puntos.forEach(({ punto: p }) => {
          const q = px(p);
          sc += `<circle cx="${q[0].toFixed(2)}" cy="${q[1].toFixed(2)}" r="${(vb / 900) * k * escP}" fill="${col}"` +
                ` stroke="#fff" stroke-width="${0.3 * k * Math.sqrt(escP)}" vector-effect="non-scaling-stroke"/>`;
        });
      }
      return sc;
    }
    // Simbología de rangos (coroplético): mapas estadísticos por distrito (densidad, crecimiento,
    // NBI, déficit de vivienda). Igual mecánica que categorías —agrupar por color y un path por
    // grupo— pero el color sale de un valor numérico binado en tramos, no de un valor exacto.
    if (e.rangos && e.rangos.campo) {
      const campo = e.rangos.campo;
      const grupos = new Map();
      const gruposPuntos = new Map();
      const gruposLineas = new Map();
      (fc.features || []).forEach((f) => {
        const p = partesDe(f.geometry);
        const col = colorRango(e.rangos, f.properties ? f.properties[campo] : null);
        if (p.anillos.length) {
          if (!grupos.has(col)) grupos.set(col, []);
          grupos.get(col).push(...p.anillos);
        }
        if (p.puntos.length) {
          if (!gruposPuntos.has(col)) gruposPuntos.set(col, []);
          gruposPuntos.get(col).push(...p.puntos);
        }
        if (p.lineas.length) {
          if (!gruposLineas.has(col)) gruposLineas.set(col, []);
          gruposLineas.get(col).push(...p.lineas);
        }
      });
      const borde = Math.max(peso * 0.5, 0.04);
      let sc = '';
      // Borde blanco (no del color del relleno): en un coroplético el borde de categorías
      // sirve para separar distritos vecinos del mismo tramo, no para resaltar el tramo.
      for (const [col, anillos] of grupos) {
        sc += `<path d="${dDe(anillos, px, true)}" fill="${col}" fill-opacity="${e.relleno || 0.8}"` +
              ` fill-rule="nonzero" stroke="#ffffff" stroke-width="${borde}"` +
              ` vector-effect="non-scaling-stroke" stroke-linejoin="miter"/>`;
      }
      // Rangos sobre geometría de PUNTO (p. ej. valor unitario de terreno por finca): un
      // círculo algo más grande que un punto normal, con borde blanco, para que se note sobre
      // el fondo de contexto. Misma mecánica de color que los polígonos de arriba, distinta
      // geometría (una capa de rangos solo tiene una u otra, nunca ambas a la vez).
      for (const [col, puntos] of gruposPuntos) {
        puntos.forEach((p) => {
          const q = px(p);
          sc += `<circle cx="${q[0].toFixed(2)}" cy="${q[1].toFixed(2)}" r="${(vb / 650) * k * escP}" fill="${col}"` +
                ` stroke="#fff" stroke-width="${0.4 * k * Math.sqrt(escP)}" vector-effect="non-scaling-stroke"/>`;
        });
      }
      // Rangos sobre geometría de LÍNEA (p. ej. siniestralidad por segmento de 200 m de
      // la red vial): un trazo más grueso que la red base, para que el gradiente se note
      // encima del contexto vial. Mismo color-por-tramo que arriba, geometría distinta (una
      // capa de rangos trae anillos, puntos O líneas, nunca dos de las tres a la vez).
      for (const [col, lineasRango] of gruposLineas) {
        sc += `<path d="${dDe(lineasRango, px, false)}" fill="none" stroke="${col}"` +
              ` stroke-width="${Math.max(peso * 1.6, 0.3)}" vector-effect="non-scaling-stroke"` +
              ` stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      return sc;
    }
    const anillos = [], lineas = [], puntos = [];
    (fc.features || []).forEach((f) => {
      const p = partesDe(f.geometry);
      anillos.push(...p.anillos); lineas.push(...p.lineas); puntos.push(...p.puntos);
    });
    let s = '';
    // Los polígonos muy pequeños (edificaciones) se dibujan sin borde: un borde tan ancho
    // como la figura la convierte en una mancha.
    if (anillos.length) {
      const borde = e.relleno > 0.8 ? 0 : peso;
      // fill-rule nonzero por la misma razón que arriba: datos externos con anillos
      // autocruzados o mal cerrados no deben inflar cuñas de relleno que no son el dato real.
      s += `<path d="${dDe(anillos, px, true)}" fill="${e.color}" fill-opacity="${e.relleno || 0.1}"` +
           ` fill-rule="nonzero" stroke="${borde ? e.color : 'none'}" stroke-width="${borde}"` +
           `${borde ? atrDash : ''} vector-effect="non-scaling-stroke" stroke-linejoin="miter"/>`;
    }
    if (lineas.length) {
      s += `<path d="${dDe(lineas, px, false)}" fill="none" stroke="${e.color}" stroke-width="${peso}"` +
           `${atrDash} vector-effect="non-scaling-stroke" stroke-linecap="butt" stroke-linejoin="miter"/>`;
    }
    puntos.forEach((p) => {
      const q = px(p);
      s += `<circle cx="${q[0].toFixed(2)}" cy="${q[1].toFixed(2)}" r="${(vb / 900) * k * escP}" fill="${e.color}"` +
           ` stroke="#fff" stroke-width="${0.3 * k * Math.sqrt(escP)}" vector-effect="non-scaling-stroke"/>`;
    });
    return s;
  }

  /* ---------- Contexto transversal ----------
     Una mancha urbana tenue y una vialidad base suave, para ubicarse dentro del cantón
     sin competir con la información propia del mapa. Se dibuja POR DEBAJO de las capas del
     mapa (más abajo en la pila SVG) y recortado al cantón, en gris/beige de baja opacidad.
     Va en casi todos los mapas temáticos; se EXCLUYE donde el fondo ya está cargado o el
     mapa ES de vías (ahí el contexto sobraría): Localización (satelital), Topografía
     (relieve fuerte), Catastro (mosaico de predios) y Red vial. No entra a la leyenda (es
     contexto, no dato); sí al pie de fuentes. Se dibuja igual en el mapa principal y en el
     recuadro de zoom (misma lista de capas, distinta proyección).
     Desarrollo urbano (uso_urbano, M0.0.06) y Pendientes (geo_pendientes) YA NO están en esta
     lista: ambos quieren la mancha urbana (Pendientes además la vialidad), para ubicarse. La
     mancha urbana no se duplica en M0.0.06 solo porque esté acá: más abajo, contextoBaseFCs()
     omite cualquier capa de contexto que el propio mapa ya traiga entre sus insumos (acá,
     "Uso urbano 1:5mil" es justamente el insumo de M0.0.06). */
  const CONTEXTO_EXCLUIR = new Set([
    'base_limites',   // Localización: fondo satelital
    'base_curvas',    // Topografía: relieve fuerte + curvas de nivel
    'base_catastro',  // Catastro: mosaico de predios de fondo
    'base_vial',      // ES la red vial (M0.0.05 / M2.2.07)
  ]);
  function llevaContextoBase(m) { return !!(m && !CONTEXTO_EXCLUIR.has(m.id)); }
  // Baja las capas de contexto (mancha urbana + vías) una vez por lámina; devuelve la lista
  // para poder dibujarla con la proyección que sea (mapa principal y recuadro de zoom). Omite
  // las que el mapa YA dibuja (nombresPropios), para no repetir.
  async function contextoBaseFCs(nombresPropios) {
    const propios = new Set(nombresPropios || []);
    const defs = [
      { kind: 'urbano', nombre: 'Uso urbano 1:5mil' },
      { kind: 'vial_cantonal', nombre: 'Red vial cantonal' },
      { kind: 'vial_nacional', nombre: 'Red vial nacional (MOPT)' },
    ];
    const out = [];
    for (const d of defs) {
      if (propios.has(d.nombre)) continue;
      try {
        const fc = await obtenerDatos(d.nombre);
        if (fc && fc.features && fc.features.length) out.push({ kind: d.kind, fc });
      } catch (e) { /* esa capa de contexto no baja: se omite */ }
    }
    return out;
  }
  // Dibuja el contexto (ya bajado) con la proyección px dada. Beige tenue para la mancha
  // urbana; gris fino para las vías (la nacional un pelín más marcada que la cantonal).
  function contextoDibujar(capas, px, k) {
    let svg = '';
    for (const c of capas) {
      if (c.kind === 'urbano') {
        let d = '';
        c.fc.features.forEach((f) => { d += dDe(partesDe(f.geometry).anillos, px, true); });
        // Un poco más marcada que antes (0.18 → 0.3) y con un borde fino propio: sobre mapas
        // de amenaza/geología, con su propio relleno de color encima, la mancha urbana muy
        // tenue se perdía — quedaba en el código pero no se notaba en la lámina.
        if (d) svg += `<path d="${d}" fill="#b7a98d" fill-opacity="0.3" fill-rule="nonzero" ` +
                      `stroke="#8a7a56" stroke-opacity="0.4" stroke-width="${(0.25 * k).toFixed(2)}" ` +
                      `vector-effect="non-scaling-stroke"/>`;
      } else {
        const nacional = c.kind === 'vial_nacional';
        const op = nacional ? 0.38 : 0.28, ancho = nacional ? 0.6 : 0.35;
        let d = '';
        c.fc.features.forEach((f) => { d += dDe(partesDe(f.geometry).lineas, px, false); });
        if (d) svg += `<path d="${d}" fill="none" stroke="#7d7d7d" stroke-opacity="${op}" ` +
                      `stroke-width="${(ancho * k).toFixed(2)}" vector-effect="non-scaling-stroke" ` +
                      `stroke-linecap="round" stroke-linejoin="round"/>`;
      }
    }
    return svg;
  }

  // Barra de escala: largo "redondo" en km y qué porcentaje del ancho ocupa.
  function calcularEscala(bb, latMedia) {
    const metros = (bb[2] - bb[0]) * 111320 * Math.cos(latMedia * Math.PI / 180);
    const crudo = metros * 0.25;
    const exp = Math.floor(Math.log10(crudo));
    const base = crudo / Math.pow(10, exp);
    const bonito = (base < 1.5 ? 1 : base < 3 ? 2 : base < 7 ? 5 : 10) * Math.pow(10, exp);
    const km = bonito / 1000;
    return { pct: (bonito / metros) * 100, etiqueta: km >= 1 ? `${+km.toFixed(1)} km` : `${Math.round(bonito)} m` };
  }

  /* ---------- CRTM05 (EPSG:5367): el sistema de coordenadas oficial de Costa Rica ----------
     Es una Transversa de Mercator sobre el elipsoide GRS80, con meridiano central en -84°,
     factor de escala 0,9999, falso este 500 000 m y falso norte 0. Va escrita acá, y no con
     una biblioteca, porque son dos fórmulas y así la lámina no depende de nada más.
     Sirve para dibujar la grilla de coordenadas con sus rótulos en metros, como manda la
     cartografía de un Plan Regulador. */
  const CR05 = { a: 6378137.0, f: 1 / 298.257222101, lon0: -84 * Math.PI / 180, k0: 0.9999, FE: 500000, FN: 0 };

  function aCRTM05(lon, lat) {
    const { a, f, lon0, k0, FE, FN } = CR05;
    const e2 = f * (2 - f), ep2 = e2 / (1 - e2);
    const p = lat * Math.PI / 180, l = lon * Math.PI / 180;
    const sp = Math.sin(p), cp = Math.cos(p), tp = Math.tan(p);
    const N = a / Math.sqrt(1 - e2 * sp * sp);
    const T = tp * tp, C = ep2 * cp * cp, A = (l - lon0) * cp;
    const M = a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * p
      - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p)
      + (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p)
      - (35 * e2 ** 3 / 3072) * Math.sin(6 * p));
    const E = FE + k0 * N * (A + (1 - T + C) * A ** 3 / 6
      + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120);
    const Nn = FN + k0 * (M + N * tp * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24
      + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
    return [E, Nn];
  }

  function deCRTM05(E, Nn) {
    const { a, f, lon0, k0, FE, FN } = CR05;
    const e2 = f * (2 - f), ep2 = e2 / (1 - e2);
    const raiz = Math.sqrt(1 - e2), e1 = (1 - raiz) / (1 + raiz);
    const M = (Nn - FN) / k0;
    const mu = M / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256));
    const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu)
      + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
      + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
    const sp1 = Math.sin(p1), cp1 = Math.cos(p1), tp1 = Math.tan(p1);
    const C1 = ep2 * cp1 * cp1, T1 = tp1 * tp1;
    const N1 = a / Math.sqrt(1 - e2 * sp1 * sp1);
    const R1 = a * (1 - e2) / Math.pow(1 - e2 * sp1 * sp1, 1.5);
    const D = (E - FE) / (N1 * k0);
    const lat = p1 - (N1 * tp1 / R1) * (D * D / 2
      - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24
      + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
    const lon = lon0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6
      + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / cp1;
    return [lon * 180 / Math.PI, lat * 180 / Math.PI];
  }

  // Un paso de grilla "redondo" (1, 2, 2.5 o 5 × 10^n) cercano a span/objetivo.
  function pasoBonito(span, objetivo) {
    const crudo = span / Math.max(objetivo, 1);
    const exp = Math.floor(Math.log10(crudo));
    const base = crudo / Math.pow(10, exp);
    const b = base < 1.5 ? 1 : base < 3 ? 2 : base < 4 ? 2.5 : base < 7.5 ? 5 : 10;
    return b * Math.pow(10, exp);
  }

  /* Grilla de coordenadas CRTM05 sobre el recuadro del mapa.
     Devuelve las líneas (SVG) y los rótulos (HTML) para los cuatro lados del marco.
     Las líneas de E y N constantes en CRTM05 salen apenas curvas en Mercator, pero en el
     ancho de un cantón la diferencia es menor que el grosor del trazo, así que se dibujan
     rectas tomando la posición en el centro del mapa. */
  function grillaCRTM05(bb, UV, H, k) {
    const desMerc = (my) => (Math.atan(Math.exp(my * Math.PI / 180)) * 360 / Math.PI) - 90;
    const esquinas = [[bb[0], bb[1]], [bb[2], bb[1]], [bb[0], bb[3]], [bb[2], bb[3]]]
      .map(([x, y]) => aCRTM05(x, desMerc(y)));
    const Es = esquinas.map((c) => c[0]), Ns = esquinas.map((c) => c[1]);
    const E0 = Math.min(...Es), E1 = Math.max(...Es);
    const N0 = Math.min(...Ns), N1 = Math.max(...Ns);
    const paso = pasoBonito(Math.max(E1 - E0, N1 - N0), 5);
    const Ec = (E0 + E1) / 2, Nc = (N0 + N1) / 2;
    const px = proyector(bb, UV, H);
    let lineas = '', rotulos = '';
    const trazo = `stroke="#8d8d8d" stroke-width="${0.35 * k}" vector-effect="non-scaling-stroke"`;
    for (let E = Math.ceil(E0 / paso) * paso; E < E1; E += paso) {
      const q = px(deCRTM05(E, Nc));
      if (q[0] < 1 || q[0] > UV - 1) continue;
      const pct = (q[0] / UV * 100).toFixed(3);
      lineas += `<path d="M${q[0].toFixed(2)} 0L${q[0].toFixed(2)} ${H.toFixed(2)}" ${trazo}/>`;
      rotulos += `<span class="rej sup" style="left:${pct}%">${Math.round(E)}</span>` +
                 `<span class="rej inf" style="left:${pct}%">${Math.round(E)}</span>`;
    }
    for (let N = Math.ceil(N0 / paso) * paso; N < N1; N += paso) {
      const q = px(deCRTM05(Ec, N));
      if (q[1] < 1 || q[1] > H - 1) continue;
      const pct = (q[1] / H * 100).toFixed(3);
      lineas += `<path d="M0 ${q[1].toFixed(2)}L${UV} ${q[1].toFixed(2)}" ${trazo}/>`;
      rotulos += `<span class="rej izq" style="top:${pct}%">${Math.round(N)}</span>` +
                 `<span class="rej der" style="top:${pct}%">${Math.round(N)}</span>`;
    }
    return { lineas, rotulos, paso };
  }

  /* ---------- relieve sombreado de fondo ----------
     El mapa base se arma con la topografía por debajo, para que se vean las sombras del
     terreno. El relieve viene en teselas (las mismas que usa QGIS con el "World Hillshade"),
     se pegan en un lienzo y el resultado se mete como una sola imagen dentro del SVG de la
     lámina. Van por /geoproxy porque el servidor de teselas no habilita CORS y, sin eso, el
     lienzo queda "manchado" y no se puede exportar.

     Las teselas están en Mercator, igual que la lámina, así que calzan sin reproyectar: en
     este espacio la coordenada de tesela es una cuenta lineal.

     Si no se pueden traer (sin red, servicio caído), la lámina sale igual, sin sombras. */
  const RELIEVE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile';
  // Imagen satelital: mismo servidor ArcGIS (ya está en la lista blanca del proxy), otro
  // MapServer. Se usa solo en M0.0.01 (Localización), para distinguirlo del resto de
  // láminas, que siguen con el relieve sombreado.
  const SATELITE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile';
  const relieveCache = new Map();

  function cargarTesela(urlBase, z, x, y) {
    return new Promise((resolve) => {
      const img = new Image();
      // Siempre se responde, pase lo que pase: una tesela que no llega no puede dejar
      // colgada la exportación de la lámina.
      const reloj = setTimeout(() => resolve(null), 8000);
      const listo = (v) => { clearTimeout(reloj); resolve(v); };
      img.onload = () => listo(img);
      img.onerror = () => listo(null);
      // El orden del ArcGIS es /z/y/x, no /z/x/y.
      img.src = '/geoproxy?url=' + encodeURIComponent(`${urlBase}/${z}/${y}/${x}`);
    });
  }

  async function mosaicoDe(bb, maxTeselas, urlBase) {
    const clave = urlBase + '|' + bb.map((v) => v.toFixed(4)).join(',') + '|' + maxTeselas;
    if (relieveCache.has(clave)) return relieveCache.get(clave);
    const tarea = (async () => {
      // Se elige el zoom más alto que quepa en el presupuesto de teselas.
      const aTx = (lon, z) => (lon + 180) / 360 * Math.pow(2, z);
      const aTy = (my, z) => (1 - my / 180) / 2 * Math.pow(2, z);
      let z = 0;
      for (let pruebe = 16; pruebe >= 6; pruebe--) {
        const nx = Math.ceil(aTx(bb[2], pruebe)) - Math.floor(aTx(bb[0], pruebe));
        const ny = Math.ceil(aTy(bb[1], pruebe)) - Math.floor(aTy(bb[3], pruebe));
        if (nx * ny <= maxTeselas) { z = pruebe; break; }
      }
      if (!z) return null;
      const x0 = Math.floor(aTx(bb[0], z)), x1 = Math.ceil(aTx(bb[2], z));
      const y0 = Math.floor(aTy(bb[3], z)), y1 = Math.ceil(aTy(bb[1], z));
      const nx = x1 - x0, ny = y1 - y0;
      const lienzo = document.createElement('canvas');
      lienzo.width = nx * 256; lienzo.height = ny * 256;
      const ctx = lienzo.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#f2f2f2';
      ctx.fillRect(0, 0, lienzo.width, lienzo.height);
      // De a ocho para no abrir cien conexiones de golpe.
      const pedidos = [];
      for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) pedidos.push([x, y]);
      let trajo = 0;
      for (let i = 0; i < pedidos.length; i += 8) {
        const lote = await Promise.all(pedidos.slice(i, i + 8).map(([x, y]) => cargarTesela(urlBase, z, x, y)));
        lote.forEach((img, j) => {
          if (!img) return;
          const [x, y] = pedidos[i + j];
          ctx.drawImage(img, (x - x0) * 256, (y - y0) * 256, 256, 256);
          trajo++;
        });
        // Si el primer lote no trajo nada, el servicio no está: no se piden cien más.
        if (i === 0 && !trajo) return null;
      }
      if (!trajo) return null;
      // El recuadro que cubre el lienzo, en las mismas unidades Mercator de la lámina.
      const lonDe = (tx) => tx / Math.pow(2, z) * 360 - 180;
      const myDe = (ty) => (1 - 2 * ty / Math.pow(2, z)) * 180;
      try {
        return { url: lienzo.toDataURL('image/jpeg', 0.86), z, teselas: trajo,
                 caja: [lonDe(x0), myDe(y1), lonDe(x1), myDe(y0)] };
      } catch (e) {
        return null;      // lienzo manchado: se sigue sin relieve
      }
    })();
    relieveCache.set(clave, tarea);
    return tarea;
  }

  function relieveDe(bb, maxTeselas) { return mosaicoDe(bb, maxTeselas, RELIEVE_URL); }
  function satelitalDe(bb, maxTeselas) { return mosaicoDe(bb, maxTeselas, SATELITE_URL); }

  /* Mosaico catastral (M0.0.10): el WMS del Registro Inmobiliario (SIRI/SNIT) con los predios.
     No son teselas XYZ sino un WMS GetMap: se pide una sola imagen de todo el cantón y se
     rasteriza como el relieve. Se pide en EPSG:3857 (mercátor web) con la caja de la lámina
     multiplicada por los metros-por-grado del ecuador: la proyección de la lámina es ese mismo
     mercátor a otra escala, así que la imagen calza linealmente sobre la caja sin deformarse.
     Si el servicio no responde o mancha el lienzo, devuelve null y la lámina sale sin catastro. */
  const CATASTRO_WMS = 'https://siri.snitcr.go.cr/Geoservicios/wms';
  const M_POR_GRADO_EC = 111319.490793;
  const catastroCache = new Map();
  function catastroDe(bb) {
    const clave = bb.map((v) => v.toFixed(4)).join(',');
    if (catastroCache.has(clave)) return catastroCache.get(clave);
    const tarea = (async () => {
      const bbox = [bb[0] * M_POR_GRADO_EC, bb[1] * M_POR_GRADO_EC,
                    bb[2] * M_POR_GRADO_EC, bb[3] * M_POR_GRADO_EC];
      // 2400px (antes 3200): el WMS de predios del Registro Inmobiliario es pesado de por
      // sí, y un cantón grande pedía una imagen enorme que muchas veces no llegaba a tiempo
      // (ver el plazo de espera más abajo) — esa era la causa de que el mosaico catastral
      // saliera en blanco en la lámina exportada. Sigue de sobra de nítido a escala impresa.
      const anchoPx = 2400;
      const altoPx = Math.max(1, Math.round(anchoPx * (bb[3] - bb[1]) / (bb[2] - bb[0])));
      const q = new URLSearchParams({
        service: 'WMS', version: '1.1.1', request: 'GetMap',
        layers: 'catastro,catastro_aldia', styles: '', srs: 'EPSG:3857',
        bbox: bbox.join(','), width: String(anchoPx), height: String(altoPx),
        format: 'image/png', transparent: 'true'
      });
      const url = '/geoproxy?url=' + encodeURIComponent(CATASTRO_WMS + '?' + q.toString());
      // 20s → 45s: ese WMS puede tardar, sobre todo en cantones grandes; 20s se quedaba corto
      // y el mosaico simplemente no aparecía (sin aviso) en vez de esperar un poco más.
      const img = await new Promise((resolve) => {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        const reloj = setTimeout(() => resolve(null), 45000);
        im.onload = () => { clearTimeout(reloj); resolve(im); };
        im.onerror = () => { clearTimeout(reloj); resolve(null); };
        im.src = url;
      });
      if (!img) return null;
      const lienzo = document.createElement('canvas');
      lienzo.width = anchoPx; lienzo.height = altoPx;
      const ctx = lienzo.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, anchoPx, altoPx);
      // El WMS manda cada predio con su color propio (urbano, no urbano, en trámite...);
      // la lámina pide un catastro neutro, gris oscuro parejo. "source-in" recolorea todo
      // lo ya dibujado SIN tocar su forma ni su transparencia: donde el predio era opaco
      // queda gris opaco, donde el borde salía semitransparente (antialiasing) sigue igual
      // de semitransparente — el trazo de las colindancias no se engrosa ni se pierde.
      ctx.globalCompositeOperation = 'source-in';
      // Gris más claro (antes #333333, casi negro): se veía demasiado oscuro para distinguir
      // bien las colindancias de cada predio en la lámina impresa.
      ctx.fillStyle = '#525252';
      ctx.fillRect(0, 0, anchoPx, altoPx);
      ctx.globalCompositeOperation = 'source-over';
      try { return { url: lienzo.toDataURL('image/png'), caja: bb.slice() }; }
      catch (e) { return null; }     // lienzo manchado
    })();
    catastroCache.set(clave, tarea);
    return tarea;
  }

  /* Capas ráster WMS del catálogo (ver esCapaWMS). Misma mecánica que el mosaico catastral:
     se pide una sola imagen de todo el cantón en EPSG:3857 —la caja de la lámina multiplicada
     por los metros-por-grado del ecuador— y se coloca sobre el relieve, así calza linealmente
     sin deformarse. Dos diferencias con el catastro:

       - NO se recolorea. En el catastro el color sobraba (todos los predios iguales); acá el
         color ES el dato: las clases de cobertura del REDD, los rangos de lluvia del IMN.
         La paleta la pone el servidor y se respeta tal cual.
       - La URL sale por viaProxy(), no escrita a mano, para que cualquier servidor de la lista
         de hosts permitidos sirva sin tocar más código.

     Pasa por /geoproxy para que la imagen llegue con cabeceras CORS: sin eso el lienzo queda
     "manchado", toDataURL falla y la capa no se puede exportar al PDF. Si el servicio no
     responde a tiempo devuelve null y la lámina sale sin esa capa, no rota. */
  /* Leyenda de una capa ráster. El servidor puede devolverla como imagen, pero para el Mapa de
     Cobertura esa imagen mide 427 x 2443 px (81 clases): no cabe en ninguna lámina, y el
     parámetro de columnas de GeoServer no reordena las leyendas de ráster. Se pide entonces en
     JSON, que trae el colormap crudo —etiqueta, valor y color de cada clase— y se arma la
     leyenda acá.

     Las 81 clases colapsan a 13 colores: las cohortes de edad ("Bmhp primario", "Bmhp 1985",
     "Bmhp 1986-1991"…) se dibujan todas del mismo color. Se agrupa por color y se usa el
     prefijo común de sus etiquetas, que es justo la clase visible ("Bmhp"). Se respetan los
     nombres de la fuente tal cual, sin inventar traducciones.

     Si la capa no publica colormap (las del Atlas Climático del IMN no lo traen: su leyenda
     JSON solo dice "Raster"), devuelve lista vacía y la lámina lo avisa en el pie de fuentes
     en vez de inventar una escala. */
  const leyendaWMSCache = new Map();
  function leyendaWMSDe(base, capaWMS) {
    const clave = `${base}|${capaWMS}`;
    if (leyendaWMSCache.has(clave)) return leyendaWMSCache.get(clave);
    const tarea = (async () => {
      const q = new URLSearchParams({
        service: 'WMS', version: '1.1.1', request: 'GetLegendGraphic',
        layer: capaWMS, format: 'application/json'
      });
      try {
        const r = await fetch(viaProxy(base + (base.includes('?') ? '&' : '?') + q.toString()));
        if (!r.ok) return [];
        const j = await r.json();
        const entradas = j?.Legend?.[0]?.rules?.[0]?.symbolizers?.[0]?.Raster?.colormap?.entries;
        if (!Array.isArray(entradas) || !entradas.length) return [];
        const porColor = new Map();
        entradas.forEach((e) => {
          const col = String(e.color || '').toUpperCase();
          if (!/^#[0-9A-F]{6}$/.test(col)) return;
          if (!porColor.has(col)) porColor.set(col, []);
          porColor.get(col).push(String(e.label == null ? '' : e.label).trim());
        });
        return [...porColor.entries()].map(([color, etiquetas]) => {
          let etq = etiquetas[0] || color;
          if (etiquetas.length > 1) {
            // Prefijo común de todas las etiquetas del grupo (p. ej. "Bmhp " de "Bmhp 1985").
            let pref = etiquetas[0];
            etiquetas.forEach((s) => {
              let i = 0;
              while (i < pref.length && i < s.length && pref[i] === s[i]) i++;
              pref = pref.slice(0, i);
            });
            pref = pref.replace(/[\s\-–,:]+$/, '').trim();
            if (pref.length >= 2) etq = pref;
          }
          return { color, etiqueta: etq };
        });
      } catch (e) {
        console.warn(`[wms] ${capaWMS}: no se pudo leer la leyenda`, e);
        return [];
      }
    })();
    leyendaWMSCache.set(clave, tarea);
    return tarea;
  }

  // ¿Qué colores de la paleta aparecen DE VERDAD en la imagen del cantón? Evita una leyenda de
  // 13 clases cuando el cantón solo tiene 4. Se muestrea con tolerancia porque al reescalar la
  // imagen el servidor mezcla píxeles en los bordes y crea colores intermedios que no son
  // ninguna clase; por eso además se exige un mínimo de píxeles para dar una clase por presente.
  function coloresPresentes(ctx, ancho, alto, paleta) {
    if (!paleta || !paleta.length) return null;
    const rgb = paleta.map((p) => [parseInt(p.color.slice(1, 3), 16),
                                   parseInt(p.color.slice(3, 5), 16),
                                   parseInt(p.color.slice(5, 7), 16)]);
    const cuenta = new Array(paleta.length).fill(0);
    let opacos = 0;
    const d = ctx.getImageData(0, 0, ancho, alto).data;
    for (let i = 0; i < d.length; i += 4 * 13) {
      if (d[i + 3] < 40) continue;
      opacos++;
      let mejor = -1, mejorDist = 999;
      for (let k = 0; k < rgb.length; k++) {
        const dist = Math.max(Math.abs(d[i] - rgb[k][0]), Math.abs(d[i + 1] - rgb[k][1]),
                              Math.abs(d[i + 2] - rgb[k][2]));
        if (dist < mejorDist) { mejorDist = dist; mejor = k; }
      }
      if (mejor >= 0 && mejorDist <= 14) cuenta[mejor]++;
    }
    const minimo = Math.max(3, Math.round(opacos * 0.002));
    const set = new Set();
    cuenta.forEach((n, k) => { if (n >= minimo) set.add(paleta[k].color); });
    return set;
  }

  const wmsCache = new Map();
  function wmsDe(bb, base, capaWMS, paleta) {
    const clave = `${base}|${capaWMS}|` + bb.map((v) => v.toFixed(4)).join(',');
    if (wmsCache.has(clave)) return wmsCache.get(clave);
    const tarea = (async () => {
      const bbox = [bb[0] * M_POR_GRADO_EC, bb[1] * M_POR_GRADO_EC,
                    bb[2] * M_POR_GRADO_EC, bb[3] * M_POR_GRADO_EC];
      // 2000px: estas capas son de escala nacional (el píxel original ronda los 30 m), así que
      // pedir más resolución no agrega detalle real, solo peso.
      const anchoPx = 2000;
      const altoPx = Math.max(1, Math.round(anchoPx * (bb[3] - bb[1]) / (bb[2] - bb[0])));
      const q = new URLSearchParams({
        service: 'WMS', version: '1.1.1', request: 'GetMap',
        layers: capaWMS, styles: '', srs: 'EPSG:3857',
        bbox: bbox.join(','), width: String(anchoPx), height: String(altoPx),
        format: 'image/png', transparent: 'true'
      });
      const url = viaProxy(base + (base.includes('?') ? '&' : '?') + q.toString());
      const img = await new Promise((resolve) => {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        const reloj = setTimeout(() => resolve(null), 45000);
        im.onload = () => { clearTimeout(reloj); resolve(im); };
        im.onerror = () => { clearTimeout(reloj); resolve(null); };
        im.src = url;
      });
      if (!img) { console.warn(`[wms] ${capaWMS}: el servicio no devolvió imagen`, url); return null; }
      const lienzo = document.createElement('canvas');
      lienzo.width = anchoPx; lienzo.height = altoPx;
      const ctx = lienzo.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, anchoPx, altoPx);
      let presentes = null;
      try { presentes = coloresPresentes(ctx, anchoPx, altoPx, paleta); }
      catch (e) { console.warn(`[wms] ${capaWMS}: no se pudo revisar qué clases salen`, e); }
      try { return { url: lienzo.toDataURL('image/png'), caja: bb.slice(), presentes }; }
      catch (e) { console.warn(`[wms] ${capaWMS}: lienzo manchado, no se puede exportar`, e); return null; }
    })();
    wmsCache.set(clave, tarea);
    return tarea;
  }

  /* ---------- modelo de elevación y pendientes ----------
     El IFA pide el mapa de pendientes (M1.1.03) en cinco clases, y para eso hace falta un
     modelo de elevación. El DEM fino del IGN (5 m) no está publicado como servicio, así que
     se usan teselas de elevación: imágenes PNG donde cada píxel guarda la altura codificada
     en sus tres canales de color, con la fórmula del formato "terrarium":

         altura_en_metros = (R * 256 + G + B / 256) - 32768

     Ese servidor sí manda cabeceras CORS, así que las teselas se piden directo, sin pasar
     por el Worker, y el lienzo no queda "manchado" (se puede exportar al PDF).

     Qué resolución es esta: las teselas vienen de SRTM y fuentes equivalentes, o sea unos
     30 m de paso. Sirve para la lectura cantonal y para una primera clasificación, pero NO
     reemplaza el levantamiento fino: para el detalle urbano el desglose pide 5 m, que sale
     de interpolar las curvas del IGN o de un vuelo de dron. El Copernicus DEM GLO-30 (30 m
     también) se puede traer por el Worker, que sí llega al bucket; queda para el paso
     siguiente porque son GeoTIFF y hay que leerlos por rango. */
  const TERRENO_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
  const elevCache = new Map();

  function cargarTeselaElev(z, x, y) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';     // el servidor sí lo permite; sin esto el lienzo se mancha
      const reloj = setTimeout(() => resolve(null), 8000);
      const listo = (v) => { clearTimeout(reloj); resolve(v); };
      img.onload = () => listo(img);
      img.onerror = () => listo(null);
      img.src = `${TERRENO_URL}/${z}/${x}/${y}.png`;
    });
  }

  /* Arma el mosaico de elevación que cubre `bb` y devuelve las alturas ya decodificadas.
     Devuelve null si no se pudo traer nada, para que el mapa siga funcionando sin esto. */
  async function elevacionDe(bb, maxTeselas) {
    const clave = bb.map((v) => v.toFixed(4)).join(',') + '|' + maxTeselas;
    if (elevCache.has(clave)) return elevCache.get(clave);
    const tarea = (async () => {
      // Las teselas de elevación son Web Mercator estándar (z/x/y), no el orden de ArcGIS.
      const aTx = (lon, z) => (lon + 180) / 360 * Math.pow(2, z);
      const aTy = (lat, z) => {
        const r = lat * Math.PI / 180;
        return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z);
      };
      let z = 0;
      for (let pruebe = 14; pruebe >= 8; pruebe--) {
        const nx = Math.ceil(aTx(bb[2], pruebe)) - Math.floor(aTx(bb[0], pruebe));
        const ny = Math.ceil(aTy(bb[1], pruebe)) - Math.floor(aTy(bb[3], pruebe));
        if (nx * ny <= maxTeselas) { z = pruebe; break; }
      }
      if (!z) return null;
      const x0 = Math.floor(aTx(bb[0], z)), x1 = Math.ceil(aTx(bb[2], z));
      const y0 = Math.floor(aTy(bb[3], z)), y1 = Math.ceil(aTy(bb[1], z));
      const nx = x1 - x0, ny = y1 - y0;
      const lienzo = document.createElement('canvas');
      lienzo.width = nx * 256; lienzo.height = ny * 256;
      const ctx = lienzo.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;

      const pedidos = [];
      for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) pedidos.push([x, y]);
      let trajo = 0;
      for (let i = 0; i < pedidos.length; i += 8) {
        const lote = await Promise.all(pedidos.slice(i, i + 8).map(([x, y]) => cargarTeselaElev(z, x, y)));
        lote.forEach((img, j) => {
          if (!img) return;
          const [x, y] = pedidos[i + j];
          ctx.drawImage(img, (x - x0) * 256, (y - y0) * 256, 256, 256);
          trajo++;
        });
        if (i === 0 && !trajo) return null;   // el servicio no responde: no se piden cien más
      }
      if (!trajo) return null;

      let px;
      try { px = ctx.getImageData(0, 0, lienzo.width, lienzo.height).data; }
      catch (e) { return null; }              // lienzo manchado

      const alturas = new Float32Array(lienzo.width * lienzo.height);
      for (let i = 0, p = 0; i < alturas.length; i++, p += 4) {
        // Un píxel sin tesela queda transparente: se marca como hueco, no como altura 0,
        // porque el mar y un hueco de datos no son lo mismo.
        alturas[i] = px[p + 3] === 0 ? NaN : (px[p] * 256 + px[p + 1] + px[p + 2] / 256) - 32768;
      }
      // Caja real del mosaico en grados, para colocar la imagen en el mapa.
      const lonDe = (tx) => tx / Math.pow(2, z) * 360 - 180;
      const latDe = (ty) => {
        const n = Math.PI - 2 * Math.PI * ty / Math.pow(2, z);
        return 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
      };
      return { alturas, ancho: lienzo.width, alto: lienzo.height, z, teselas: trajo,
               caja: [lonDe(x0), latDe(y1), lonDe(x1), latDe(y0)] };
    })();
    elevCache.set(clave, tarea);
    return tarea;
  }

  /* Las cinco clases de pendiente del IFA, con los cortes del Anexo 1 del DE 44710.
     Los colores siguen la rampa de fragilidad: verde (apto) a rojo (muy frágil). */
  const CLASES_PENDIENTE = [
    { max: 5,        etiqueta: '0 – 5 %',    clase: 'I',   color: [ 26, 152,  80] },
    { max: 15,       etiqueta: '5 – 15 %',   clase: 'II',  color: [166, 217, 106] },
    { max: 30,       etiqueta: '15 – 30 %',  clase: 'III', color: [254, 224, 139] },
    { max: 60,       etiqueta: '30 – 60 %',  clase: 'IV',  color: [244, 109,  67] },
    { max: Infinity, etiqueta: 'más de 60 %', clase: 'V',  color: [165,   0,  38] },
  ];

  /* Calcula la pendiente por el método de Horn (la ventana de 3×3 que usan QGIS y ArcGIS)
     y pinta cada píxel con el color de su clase. Devuelve también el histograma, que es
     lo que de verdad sirve para planificar: cuánto del cantón está en cada clase. */
  function pendientesDesdeElevacion(elev) {
    const { alturas, ancho, alto, caja, z } = elev;
    // Tamaño del píxel en metros. En Mercator depende de la latitud, así que se toma la
    // del centro del mosaico: dentro de un cantón la variación es despreciable.
    const latMedia = (caja[1] + caja[3]) / 2;
    const metrosPorPixel = 156543.03392 * Math.cos(latMedia * Math.PI / 180) / Math.pow(2, z);

    const lienzo = document.createElement('canvas');
    lienzo.width = ancho; lienzo.height = alto;
    const ctx = lienzo.getContext('2d');
    if (!ctx) return null;
    const img = ctx.createImageData(ancho, alto);
    const out = img.data;
    const histograma = new Array(CLASES_PENDIENTE.length).fill(0);
    let validos = 0;

    const h = (x, y) => alturas[y * ancho + x];
    for (let y = 1; y < alto - 1; y++) {
      for (let x = 1; x < ancho - 1; x++) {
        const i = y * ancho + x;
        const a = h(x - 1, y - 1), b = h(x, y - 1), c = h(x + 1, y - 1);
        const d = h(x - 1, y),                      f = h(x + 1, y);
        const g = h(x - 1, y + 1), hh = h(x, y + 1), k = h(x + 1, y + 1);
        if (Number.isNaN(a) || Number.isNaN(b) || Number.isNaN(c) || Number.isNaN(d) ||
            Number.isNaN(f) || Number.isNaN(g) || Number.isNaN(hh) || Number.isNaN(k)) continue;
        const dzdx = ((c + 2 * f + k) - (a + 2 * d + g)) / (8 * metrosPorPixel);
        const dzdy = ((g + 2 * hh + k) - (a + 2 * b + c)) / (8 * metrosPorPixel);
        const pct = Math.sqrt(dzdx * dzdx + dzdy * dzdy) * 100;
        let ci = 0;
        while (ci < CLASES_PENDIENTE.length - 1 && pct > CLASES_PENDIENTE[ci].max) ci++;
        histograma[ci]++; validos++;
        const col = CLASES_PENDIENTE[ci].color;
        const p = i * 4;
        // Antes 150 (~59%): dejaba asomar el relieve de fondo, pero sumado al velo blanco de
        // "adentro" de la lámina impresa el cantón se veía lavado/opaco en vez de nítido. Ya
        // no hay velo de adentro para este mapa (ver esPendientes en construirLaminas), así
        // que el color de cada clase puede ir casi sólido.
        out[p] = col[0]; out[p + 1] = col[1]; out[p + 2] = col[2]; out[p + 3] = 235;
      }
    }
    if (!validos) return null;
    ctx.putImageData(img, 0, 0);
    let url;
    try { url = lienzo.toDataURL('image/png'); } catch (e) { return null; }
    return {
      url, caja, z, metrosPorPixel,
      reparto: CLASES_PENDIENTE.map((c, i) => ({
        clase: c.clase, etiqueta: c.etiqueta, color: `rgb(${c.color.join(',')})`,
        pct: validos ? (histograma[i] / validos * 100) : 0,
      })),
    };
  }

  // Escalas "de plano": se sube a la siguiente escala redonda, nunca se baja, para que la
  // escala numérica que se imprime sea exacta y no un número cualquiera.
  function escalaBonita(minima) {
    const pasos = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 8, 10];
    const exp = Math.floor(Math.log10(Math.max(minima, 1)));
    for (let e = exp; e <= exp + 2; e++) {
      for (const p of pasos) {
        const v = p * Math.pow(10, e);
        if (v >= minima) return v;
      }
    }
    return Math.ceil(minima);
  }
  const milesCon = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

  // Cuántas teselas de relieve se piden según la hoja: más papel, más detalle.
  const TESELAS_POR_PAPEL = { 'Carta': 60, 'A3': 100, 'A2': 160, 'A1': 260 };

  // ---------- imprimir: una lámina por mapa marcado ----------
  // `mapasAdHoc`: array de mapas ya armados (no del catálogo oficial), para el botón
  // "Imprimir" del visor, que imprime la combinación de capas que esté en pantalla.
  async function construirLaminas(soloEstos, prog, mapasAdHoc) {
    // Espera a que el escudo municipal termine de cargar antes de armar nada — si no, una
    // impresión muy rápida tras elegir cantón sale sin escudo solo por una carrera de tiempos
    // (el escudo viene por red/proxy; el logo de PlanoExactoCR es local y siempre está listo).
    if (prog) prog.paso('Cargando escudo municipal…', '🛡️');
    await Promise.race([muniLogoListo, new Promise((r) => setTimeout(r, 6000))]);

    const cont = $('laminas');
    cont.innerHTML = '';

    const papel = papelActual();
    const k = papel.k;
    const muni = muniNombreVal || ('Municipalidad de ' + $('selCanton').value);
    const canton = $('selCanton').value;
    const hoy = new Date().toLocaleDateString('es-CR');
    const mesAnio = new Date().toLocaleDateString('es-CR', { month: 'long', year: 'numeric' });
    // En el orden del catálogo, no en el orden en que se fueron marcando.
    // `soloEstos` lo usa el botón "Descargar" de la estructura, para una lámina sola.
    const pedidos = soloEstos ? new Set(soloEstos) : seleccion;
    // Escala más gruesa de la tanda; al terminar se compara con ESCALA_MAX_INVU y, si se pasa,
    // se avisa en pantalla qué hoja usar para volver al rango que recomienda el MAPRIOT.
    let escalaMasGruesa = 0;
    const ids = [];
    if (!mapasAdHoc) {
      // Un mismo atlas_id puede aparecer en más de una institución del catálogo interno
      // (p. ej. "amenaza_fallas" y "amenaza_inundacion" están tanto en Geoaptitud como en
      // Diagnóstico físico-espacial, porque ambos factores lo necesitan). Eso está bien para
      // elegir UN mapa por su M-code, pero al armar el atlas completo duplicaba la lámina:
      // se agregaba una vez por cada institución donde aparecía. Se agrega una sola vez.
      const yaAgregados = new Set();
      catalogo.instituciones.forEach((inst) => inst.mapas.forEach((m) => {
        if (pedidos.has(m.id) && !yaAgregados.has(m.id)) { yaAgregados.add(m.id); ids.push(m.id); }
      }));
      // El atlas SIEMPRE debe abrir con "0.0 · Mapa Base" (M0.0.xx), como manda el MAPRIOT,
      // aunque el catálogo interno (mapas_oficiales.json) agrupe las láminas por factor IFA
      // (Geoaptitud, Bioaptitud...) y no por el índice maestro. Reordenamos `ids` según el
      // código M del índice maestro (data/estructura_pr.json) cuando está disponible; si no
      // se pudo cargar, se deja el orden del catálogo interno tal cual (como antes).
      if (estructura && Array.isArray(estructura.mapas)) {
        const codigoPorAtlasId = {};
        estructura.mapas.forEach((mp) => {
          if (!mp.atlas) return;
          if (!codigoPorAtlasId[mp.atlas] || mp.codigo < codigoPorAtlasId[mp.atlas]) {
            codigoPorAtlasId[mp.atlas] = mp.codigo;
          }
        });
        /* Parte un código en trozos comparables. El correlativo puede ser numérico (01, 90)
           o de apoyo (A1, A2...): los de apoyo se parten en letra + número para que "A10"
           quede después de "A2" y no antes, como pasaría comparando el texto tal cual. */
        const partesCodigo = (cod) => String(cod).replace(/^M/, '').split('.')
          .flatMap((p) => {
            if (/^\d+$/.test(p)) return [Number(p)];
            const m = /^([A-Za-z]+)(\d*)$/.exec(p);
            return m ? [m[1].toUpperCase(), m[2] ? Number(m[2]) : 0] : [p];
          });
        const compararCodigos = (a, b) => {
          const pa = partesCodigo(a), pb = partesCodigo(b);
          for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
            const x = pa[i], y = pb[i];
            if (x === y) continue;
            if (x === undefined) return -1;
            if (y === undefined) return 1;
            if (typeof x === 'number' && typeof y === 'number') return x - y;
            return String(x).localeCompare(String(y));
          }
          return 0;
        };
        const orden = new Map(ids.map((id, i) => [id, i])); // posición original = desempate
        ids.sort((a, b) => {
          const ca = codigoPorAtlasId[a], cb = codigoPorAtlasId[b];
          if (ca && cb) return compararCodigos(ca, cb);
          if (ca && !cb) return -1;   // sin código conocido: al final, tras los del índice
          if (!ca && cb) return 1;
          return orden.get(a) - orden.get(b);
        });
      }
    }

    // Borde del cantón preciso (DTA 1:5mil) para el dibujo y la máscara; si el servicio no
    // responde, cae a la geometría liviana de cantonSel. El encuadre/escala (cajaCanton) y el
    // bbox de datos siguen saliendo de cantonSel: solo cambia la finura del trazo del borde.
    const geomCantonDibujo = (await geomCantonPrecisa()) || cantonSel.geometry;
    const partesCanton = partesDe(geomCantonDibujo);
    const cajaCanton = cajaMerc([cantonSel]);
    const [, latMin, , latMax] = bboxDe(cantonSel);
    const latMedia = (latMin + latMax) / 2;
    const vecinos = vecinosDe(cantonSel);
    // Ciudad más poblada del cantón, para el recuadro de detalle de cada lámina. Se usa el
    // dato real del Censo 2022 (no siempre es la cabecera) y la geometría de "Límites
    // distritales" para ubicar su centro. Si falta cualquiera de los dos, sencillamente no
    // sale el recuadro — no debe frenar la exportación del resto del atlas.
    // El recuadro de detalle hace zoom a la CABECERA del cantón (distrito primero). Se calcula
    // acá, para TODAS las láminas —no solo la de distritos—, a partir de "Límites distritales"
    // (campo DISTRITO + CÓDIGO_DTA que termina en 01). Si no se puede, cae a la zona más poblada
    // (Censo 2022). Si falta todo, no sale el recuadro, sin frenar la exportación.
    let ciudadPrincipal = null;
    let cabecera = null;
    try {
      const fcDistParaCiudad = await obtenerDatos('Límites distritales');
      if (fcDistParaCiudad && fcDistParaCiudad.features) {
        const metaCanton = normNom(canton);
        const delCanton = fcDistParaCiudad.features.filter((f) => {
          const p = f.properties || {};
          return p['CANTÓN'] == null || normNom(p['CANTÓN']) === metaCanton;
        });
        const featCab = delCanton.find((f) => {
          const cod = Number((f.properties || {})['CÓDIGO_DTA']);
          return Number.isFinite(cod) && cod % 100 === 1;
        }) || delCanton.find((f) => normNom((f.properties || {})['DISTRITO']) === metaCanton) || delCanton[0];
        if (featCab) {
          try {
            cabecera = { nombre: (featCab.properties || {})['DISTRITO'] || canton,
                         centro: turf.centroid(featCab).geometry.coordinates, caja: cajaMerc([featCab]) };
          } catch (e) { cabecera = null; }
          // El centroide GEOMÉTRICO del distrito (arriba) es el centro de su forma, no el
          // centro de su gente: en un distrito alargado o con una cola rural, el centroide
          // cae fácilmente fuera del casco urbano, lejos de la plaza/municipalidad. Para que
          // el recuadro de detalle realmente enfoque la parte más densa, se busca el polígono
          // de mancha urbana más grande que caiga dentro del distrito cabecera y se usa SU
          // centro (y su caja, para encuadrar justo ese polígono, no el distrito completo).
          try {
            const fcUrbano = await obtenerDatos('Uso urbano 1:5mil');
            const propios = (fcUrbano && fcUrbano.features || []).filter((f) => {
              try { return turf.booleanIntersects(f, featCab); } catch (e) { return false; }
            });
            if (propios.length) {
              const mayor = propios.reduce((a, b) => {
                let aa = 0, ab = 0;
                try { aa = turf.area(a); } catch (e) { aa = 0; }
                try { ab = turf.area(b); } catch (e) { ab = 0; }
                return ab > aa ? b : a;
              });
              const centroUrbano = turf.centroid(mayor).geometry.coordinates;
              cabecera = { nombre: cabecera ? cabecera.nombre : ((featCab.properties || {})['DISTRITO'] || canton),
                           centro: centroUrbano, caja: cajaMerc([mayor]) };
            }
          } catch (e) { /* si falla, se queda con el centroide del distrito de arriba */ }
        }
        if (datosInec && datosInec.registros) {
          const propios = datosInec.registros.filter((r) => r.nivel === 'distrito' && r.canton === canton);
          if (propios.length) {
            const top = propios.reduce((a, b) =>
              ((b.poblacion || {}).pob_total || 0) > ((a.poblacion || {}).pob_total || 0) ? b : a);
            const feat = fcDistParaCiudad.features.find((f) => {
              const p = f.properties || {};
              return normNom(p.DISTRITO || p.d) === normNom(top.distrito);
            });
            if (feat) {
              const ctr = turf.centroid(feat).geometry.coordinates;
              ciudadPrincipal = { nombre: top.distrito, centro: ctr,
                                   poblacion: (top.poblacion || {}).pob_total || 0 };
            }
          }
        }
      }
    } catch (e) { /* sin recuadro de detalle */ }
    const elabora = firmaDe('elabora');
    const profesional = firmaDe('profesional');
    const conRelieve = !$('chkRelieve') || $('chkRelieve').checked;

    // 0) Portada/índice del atlas (solo si es el atlas completo, no una lámina suelta ni ad hoc).
    if (!soloEstos && !mapasAdHoc) {
      // Un arreglo de filas (no un solo string largo) para poder repartirlas en columnas
      // cuando la hoja va acostada (ver más abajo): acostada da mucho ancho pero poca
      // altura, así que un índice de ~100 filas en una sola columna no cabe y se corta.
      const filasIndiceArr = (() => {
        // El índice tiene que seguir el MISMO orden que las láminas de verdad (ids, ya
        // reordenado arriba para que el atlas abra con 0.0 · Mapa Base / M0.0.xx según el
        // índice maestro) y no el orden crudo del catálogo interno (mapas_oficiales.json),
        // que agrupa por factor IFA y antes dejaba el Bloque 0 fuera del orden de salida.
        const filas = [];
        let num = 0;
        let grupoActual = null;
        ids.forEach((id) => {
          const m = defMapa(id);
          if (!m) return;
          const grupo = grupoIndice(m);
          if (grupo.clave !== grupoActual) {
            grupoActual = grupo.clave;
            filas.push(`<tr class="idx-grupo"><td colspan="3">${esc(grupo.icono)} ${esc(grupo.etiqueta)}</td></tr>`);
          }
          num++;
          // Código oficial (M...) si lo tiene; si no, el número de apoyo (1.1.07...) en gris.
          const codOf = codigoOficial(m);
          const codAp = codOf ? '' : codigoApoyo(m);
          const celdaCod = codOf ? esc(codOf)
            : codAp ? `<span class="idx-apoyo">${esc(codAp)}</span>` : '';
          filas.push(`<tr><td class="idx-num">${num}</td><td class="idx-cod">${celdaCod}</td><td>${esc(nombreMapa(m))}</td></tr>`);
        });
        return filas;
      })();
      const indiceHTML = filasIndiceArr.join('');
      const portada = document.createElement('div');
      portada.className = 'lamina';
      // Nombre de archivo de la portada dentro del .zip exportado: "00 " la deja primera al
      // ordenar alfabéticamente, antes que las láminas M0.0.01, M0.0.02...
      portada.dataset.archivo = '00 Índice y portada';
      // La portada no es un mapa: siempre a la altura NOMINAL de la hoja (papel.hNom), aunque
      // esta impresión use una hoja más corta que la nominal porque el cantón es alargado
      // (ver papelActual) — si no, el índice hereda ese recorte y las últimas filas no caben.
      portada.style.setProperty('--ph', papel.hNom + 'mm');
      // Acostada (horizontal) da mucho ancho pero poca altura (el alto nominal es el lado
      // CORTO del papel): un índice de ~100 filas en una sola columna, por angosta que se
      // haga la letra, no cabe ahí y las últimas filas quedan cortadas. Por eso en horizontal
      // el índice se reparte en 2 columnas lado a lado (mismo ancho total, la mitad de alto
      // cada una); en vertical sigue siendo una sola columna, como antes.
      const columnas = papel.vertical ? 1 : (filasIndiceArr.length > 15 ? 2 : 1);
      const porColumna = Math.ceil(filasIndiceArr.length / columnas);
      const tablasIndice = [];
      for (let c = 0; c < columnas; c++) {
        tablasIndice.push(filasIndiceArr.slice(c * porColumna, (c + 1) * porColumna).join(''));
      }
      // Con muchas láminas (atlas completo, ~60-100 mapas) el índice igual puede quedar muy
      // apretado incluso a la altura nominal: se reduce un poco la letra por fila de más allá
      // de 40 POR COLUMNA, hasta un 78 % como piso, para que todo el índice quepa en una hoja.
      const escalaIndice = porColumna > 40 ? Math.max(0.78, 1 - (porColumna - 40) * 0.008) : 1;
      const tablaHTML = (filas) => `
            <table class="portada-indice" style="font-size:calc(${escalaIndice} * 2.2mm * var(--k))">
              <thead><tr><th>#</th><th>Código</th><th>Mapa</th></tr></thead>
              <tbody>${filas}</tbody>
            </table>`;
      const indiceBloque = columnas > 1
        ? `<div class="portada-indice-cols">${tablasIndice.map(tablaHTML).join('')}</div>`
        : tablaHTML(tablasIndice[0] || '');
      portada.innerHTML = `
        <div class="lam-hoja lam-portada">
          <div class="portada-contenido">
            <div class="portada-logos">
              ${muniLogo ? `<img src="${muniLogo}" class="portada-escudo" alt="">` : '<div class="portada-sinescudo">escudo municipal<br>no disponible</div>'}
              <img src="planoexacto.png" class="portada-marca" alt="PlanoExactoCR">
            </div>
            <h1 class="portada-tit">Atlas Cartográfico</h1>
            <h2 class="portada-subtit">Plan Regulador Territorial</h2>
            <h2 class="portada-canton">Cantón ${esc(canton)}</h2>
            <div class="portada-meta">
              ${elabora ? `<div>Elaborado por: <b>${esc(elabora)}</b></div>` : ''}
              ${profesional ? `<div>Profesional responsable: <b>${esc(profesional)}</b></div>` : ''}
              <div>${esc(mesAnio)}</div>
            </div>
            ${indiceBloque}
            <div class="portada-pie">
              ${esc(muni)} · Sistema CRSIRGAS / CRTM05 (EPSG:5367)<br>
              Generado con PlanoExactoCR · atlas.planoexactocr.com
            </div>
          </div>
        </div>`;
      cont.appendChild(portada);
    }

    // 1) Se arma el esqueleto de todas las láminas, para poder medir el recuadro del mapa.
    const hojas = [];
    if (mapasAdHoc) {
      mapasAdHoc.forEach((m, i) => hojas.push({ i, m }));
    } else {
      for (let i = 0; i < ids.length; i++) {
        const m = defMapa(ids[i]);
        if (!m) continue;
        hojas.push({ i, m });
      }
    }
    const total = hojas.length;
    hojas.forEach(({ i, m }, n) => {
      const lam = document.createElement('div');
      lam.className = 'lamina';
      // Nombre de archivo de esta lámina dentro del .zip exportado: código M oficial si lo
      // tiene; si es de apoyo pero con número interno (1.1.07...), ese número; si no, "Apoyo".
      // Más el nombre del mapa. Así cada PNG se identifica con su código/número.
      const codArchivo = codigoOficial(m) || codigoApoyo(m) || 'Apoyo';
      lam.dataset.archivo = nombreArchivoLamina(codArchivo, nombreMapa(m));
      // Encabezado: código M oficial (negro, grande) si lo tiene; si es de apoyo con número
      // interno, ese número marcado "apoyo" (gris, para que no se confunda con un M oficial);
      // si no tiene ningún número, solo "Mapa de apoyo".
      const subtitCod = codigoOficial(m)
        ? `<span class="lam-codigo">${esc(codigoOficial(m))}</span>`
        : codigoApoyo(m)
          ? `<span class="lam-codigo lam-codigo-apoyo">${esc(codigoApoyo(m))} · apoyo</span>`
          : `<span class="lam-codigo lam-codigo-apoyo">Mapa de apoyo</span>`;
      lam.innerHTML = `
        <div class="lam-hoja">
          <div class="lam-izq">
            <div class="lam-cab">
              <div class="lam-titulo">${esc(nombreMapa(m))}</div>
              <div class="lam-subtit">${subtitCod} · ${esc(grupoLamina(m))}</div>
            </div>
            <div class="lam-mapa-zona" id="zona-${i}">
              <div class="lam-mapa-wrap" id="wrap-${i}">
                <div class="lam-norte"><div class="flecha">▲</div>N</div>
                <div class="lam-zoom" id="zoom-${i}"></div>
              </div>
            </div>
          </div>
          <div class="lam-caj">
            <div class="caj-tit"><span>Plan Regulador Territorial</span><b>Cantón ${esc(canton)}</b></div>
            <div class="caj-logos">
              <div class="caj-escudo">${muniLogo ? `<img src="${muniLogo}" alt="">` : '<div class="caj-sinescudo">escudo<br>no disponible</div>'}</div>
              ${elabora ? `<div class="caj-elab">Elaborado por:<div class="firma">${esc(elabora)}</div></div>` : ''}
              <div class="caj-marca"><img src="planoexacto.png" alt="PlanoExactoCR"><span>PlanoExactoCR</span></div>
            </div>
            <div class="caj-simb">
              <div class="caj-rot">Simbología</div>
              <div class="caj-leyenda" id="ley-${i}"></div>
            </div>
            <div class="caj-tabla" id="tabla-${i}"></div>
            <div class="caj-datos">
              <div id="esc-${i}"><b>Escala numérica</b></div>
              ${profesional ? `<div>Profesional responsable:<br>${esc(profesional)}</div>` : ''}
              <div>Sistema de coordenadas<br>CRSIRGAS / CRTM05 (EPSG:5367)</div>
              <div class="fuentes" id="fuentes-${i}"><b>Fuentes:</b> Sistema Nacional de
                Información Territorial (SNIT).</div>
              <div>Fecha de elaboración:<br>${esc(mesAnio)}</div>
              <div>${esc(muni)}<br>Lámina ${n + 1} / ${total} · ${papel.nombre} ${papel.vertical ? 'vertical' : 'apaisado'} · ${esc(versionLamina())} · ${hoy}</div>
            </div>
            <div class="lam-inset" id="ins-${i}"><div class="lam-inset-tit">Área de estudio</div></div>
          </div>
        </div>`;
      cont.appendChild(lam);
      hojas[n].lam = lam;
    });

    // 2) Se dibuja el mapa de cada lámina, ya sabiendo su tamaño real en el papel.
    for (const { i, lam, m } of hojas) {
      const wrap = $(`wrap-${i}`);
      const zona = $(`zona-${i}`);
      if (!wrap) continue;

      // Toda la lámina va en try/catch: si algo puntual de ESTE mapa falla (una capa rara,
      // un recuadro de zoom sin cabecera, lo que sea), se avisa en consola y se sigue con la
      // siguiente lámina — antes, un error acá podía dejar sin armar TODO el resto del atlas
      // (las láminas que venían después en el mismo export).
      try {

      /* Tamaño impreso del recuadro del mapa, en milímetros. La proporción entre el recuadro
         y la hoja es la misma en píxeles que en milímetros, así que basta una regla de tres
         contra el ancho de la hoja (que sí se conoce en mm). Si el navegador todavía no midió
         nada, se usa una estimación a partir de la propia maqueta. */
      const anchoLam = lam.offsetWidth || 0, altoLam = lam.offsetHeight || 0;
      const wPx = wrap.offsetWidth || 0, hPx = wrap.offsetHeight || 0;
      const medido = anchoLam > 0 && altoLam > 0 && wPx > 0 && hPx > 0;
      const mapaW = medido ? papel.w * wPx / anchoLam : papel.w * 0.72;
      const mapaH = medido ? papel.h * hPx / altoLam : papel.h * 0.78;
      const aspecto = mapaW / mapaH;

      /* Escala exacta: se calcula la escala mínima que hace caber el cantón con un respiro,
         se sube a la siguiente escala redonda y el recuadro del mapa se arma a esa escala.
         Así la lámina se imprime a 1:10 000 o 1:25 000 de verdad, y se puede medir encima. */
      const mPorGrado = 111320 * Math.cos(latMedia * Math.PI / 180);
      const anchoM = (cajaCanton[2] - cajaCanton[0]) * mPorGrado * 1.08;
      const altoM = (cajaCanton[3] - cajaCanton[1]) * mPorGrado * 1.08;
      const escala = escalaBonita(Math.max(anchoM / (mapaW / 1000), altoM / (mapaH / 1000)));
      const gW = (mapaW / 1000) * escala / mPorGrado;
      const gH = (mapaH / 1000) * escala / mPorGrado;
      const cx = (cajaCanton[0] + cajaCanton[2]) / 2, cy = (cajaCanton[1] + cajaCanton[3]) / 2;
      const bb = [cx - gW / 2, cy - gH / 2, cx + gW / 2, cy + gH / 2];
      const H = UV / aspecto;
      const px = proyector(bb, UV, H);
      const escEl = $(`esc-${i}`);
      if (escEl) escEl.innerHTML = `<b>Escala numérica</b><br>1: ${milesCon(escala)}`;
      // Se guarda la escala más gruesa de toda la tanda para avisarlo una sola vez al final
      // (ver ESCALA_MAX_INVU). El aviso va en pantalla, nunca impreso en la lámina.
      if (escala > escalaMasGruesa) escalaMasGruesa = escala;

      // Fondo: imagen satelital solo en M0.0.01 (Localización); el resto sigue con el
      // relieve sombreado. En M0.0.03 (Topografía) se pide bastante más presupuesto de
      // teselas para que el relieve se note fuerte bajo las curvas de nivel.
      const esLocalizacion = m.id === 'base_limites';
      const esDistritos = m.id === 'base_distritos';
      const esCurvas = m.id === 'base_curvas';
      const esHidrica = m.id === 'base_hidrica';
      const esCatastro = m.id === 'base_catastro';
      const esUsoUrbano = m.id === 'uso_urbano';
      // Mapas categóricos (geología, permeabilidad) donde además del color se quiere, en el
      // cajetín, cuánto % del cantón ocupa cada categoría y una descripción corta de qué es.
      const mapaTablaCategorias = {
        geo_litopetrofisico: 'Geología',
        geo_hidrogeologico: 'Vulnerabilidad de acuíferos — permeabilidad litológica (M1.1.06)',
      }[m.id] || null;
      // Pendientes (M1.1.03): el dato es un ráster clasificado (no un polígono vectorial), y
      // ya trae su propia transparencia para dejar asomar el relieve debajo (ver
      // pendientesDesdeElevacion). Si encima se le suma el velo blanco de "adentro" (pensado
      // para vectores que se dibujan después, a toda opacidad), las dos transparencias se
      // acumulan y el cantón se ve lavado/opaco en vez de nítido. Se trata como Catastro: sin
      // velo de adentro, con el de "afuera" compensado más abajo.
      const esPendientes = m.id === 'geo_pendientes';
      // Rotular las ASP con su nombre tiene sentido en cualquier lámina donde son el tema
      // central (M0.0.09 "Áreas bajo régimen especial", M1.2.03 "Categorías de manejo"...),
      // no solo en una. Se reconoce porque esas láminas la traen en su propio `insumos`; el
      // resto de los mapas la dibujan nada más como fondo (base_visible_siempre) y ahí sí
      // saturaría la lámina de texto sin ser el tema del mapa.
      const esAreasProtegidas = (m.insumos || []).includes('Áreas silvestres protegidas');
      // Mismo criterio para los territorios indígenas (ICE/CONAI): se rotulan con su nombre
      // solo donde son insumo propio del mapa, como en M0.0.09.
      const esTerritoriosIndigenas = (m.insumos || []).includes('Territorios indígenas');
      if (prog) {
        prog.paso(esLocalizacion ? 'Cargando imagen satelital…' : 'Cargando relieve sombreado…', '🏔️');
        prog.porcentaje(15); await new Promise(r => setTimeout(r, 30));
      }
      const teselasBase = TESELAS_POR_PAPEL[papel.nombre] || 120;
      const relieve = !conRelieve ? null
        : esLocalizacion ? await satelitalDe(bb, teselasBase)
        : await relieveDe(bb, esCurvas ? Math.round(teselasBase * 1.6) : teselasBase);
      let fondo = '';
      if (relieve) {
        const sx = UV / (bb[2] - bb[0]), sy = H / (bb[3] - bb[1]);
        const x = (relieve.caja[0] - bb[0]) * sx, y = (bb[3] - relieve.caja[3]) * sy;
        const w = (relieve.caja[2] - relieve.caja[0]) * sx;
        const h = (relieve.caja[3] - relieve.caja[1]) * sy;
        // En Topografía se sube el contraste del relieve a punta de filtro CSS, para que se
        // conjugue con las curvas de nivel en vez de quedar como un fondo plano.
        const filtroCurvas = esCurvas ? ' style="filter:contrast(1.5) brightness(0.9) saturate(0.6)"' : '';
        fondo = `<image href="${relieve.url}" xlink:href="${relieve.url}" x="${x.toFixed(2)}" ` +
                `y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" ` +
                `preserveAspectRatio="none"${filtroCurvas}/>`;
      }
      // Mosaico catastral (M0.0.10): el WMS de predios del SNIT, encima del relieve. Es una
      // imagen aparte (no una capa vectorial): se pide con catastroDe() y se dibuja sobre el fondo.
      // `cat` queda en el scope de la lámina (no solo de este if) porque el recuadro de zoom
      // más abajo la vuelve a necesitar, para traer el mismo contenido que el mapa principal.
      let cat = null;
      if (esCatastro) {
        if (prog) { prog.paso('Cargando mosaico catastral…', '🗺️'); await new Promise(r => setTimeout(r, 20)); }
        cat = await catastroDe(bb);
        if (cat) {
          const sx = UV / (bb[2] - bb[0]), sy = H / (bb[3] - bb[1]);
          const x = (cat.caja[0] - bb[0]) * sx, y = (bb[3] - cat.caja[3]) * sy;
          const w = (cat.caja[2] - cat.caja[0]) * sx, h = (cat.caja[3] - cat.caja[1]) * sy;
          // Gris oscuro al 80% (la imagen ya sale recoloreada en catastroDe): no se dibuja
          // bajo el velo blanco de "adentro" —ese se desactiva para este mapa más abajo—,
          // así el catastro se lee fuerte y no lavado.
          fondo += `<image href="${cat.url}" xlink:href="${cat.url}" x="${x.toFixed(2)}" ` +
                   `y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" ` +
                   `preserveAspectRatio="none" opacity="0.8"/>`;
        }
      }

      // Capas: SOLO las del mapa (insumos), nada más.
      // Cada lámina muestra únicamente lo que indica su título;
      // las capas base visibles en pantalla NO se agregan.
      if (prog) { prog.paso('Relieve listo. Preparando capas…', '🗺️'); prog.porcentaje(30); }
      const leyenda = [['Límite cantonal', 'Límites cantonales']];
      const nombres = [];
      insumosRealesDe(m).forEach((n) => { if (!nombres.includes(n)) nombres.push(n); });
      let capasSVG = '';
      const fuentes = new Set();
      // Capas ráster WMS del mapa (cobertura REDD, Atlas Climático del IMN): son imágenes.
      // Van sobre el relieve y DEBAJO de las capas vectoriales, que se dibujan más abajo en
      // `capasSVG`: así el trazo de límites, ríos y vías queda legible encima de la mancha.
      for (const nomWMS of insumosWMSDe(m)) {
        const cw = capaPorNombre[nomWMS];
        if (prog) { prog.paso(`Cargando ${nomWMS}…`, '🖼️'); await new Promise(r => setTimeout(r, 20)); }
        const paletaWMS = await leyendaWMSDe(cw.archivo, cw.wms_capa);
        const imWMS = await wmsDe(bb, cw.archivo, cw.wms_capa, paletaWMS);
        if (!imWMS) continue;
        const sx = UV / (bb[2] - bb[0]), sy = H / (bb[3] - bb[1]);
        const x = (imWMS.caja[0] - bb[0]) * sx, y = (bb[3] - imWMS.caja[3]) * sy;
        const w = (imWMS.caja[2] - imWMS.caja[0]) * sx, h = (imWMS.caja[3] - imWMS.caja[1]) * sy;
        const opa = cw.wms_opacidad != null ? cw.wms_opacidad : 0.85;
        fondo += `<image href="${imWMS.url}" xlink:href="${imWMS.url}" x="${x.toFixed(2)}" ` +
                 `y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" ` +
                 `preserveAspectRatio="none" opacity="${opa}"/>`;
        if (cw.fuente) fuentes.add(cw.fuente);
        // Leyenda: una fila por clase que de verdad sale en el cantón, en el orden del
        // colormap de la fuente (no alfabético: ese orden agrupa bosques, luego cultivos,
        // luego urbano, y así se lee mejor).
        if (paletaWMS && paletaWMS.length) {
          const salen = imWMS.presentes;
          paletaWMS.forEach((p) => {
            if (salen && !salen.has(p.color)) return;
            leyenda.push([p.etiqueta, { __color: p.color, geom: 'poligono' }]);
          });
        } else {
          // Las capas del Atlas Climático del IMN no publican colormap: se ve el color pero el
          // servicio no dice qué valor representa. Se avisa en vez de inventar una escala.
          fuentes.add(`${nomWMS}: la fuente no publica la leyenda de colores`);
        }
      }
      // Se guardan aparte, para poder rotular distritos (M0.0.02) y ríos (M0.0.04) una vez
      // que el resto de las capas ya se dibujó.
      let fcDistritos = null, fcHidrica = null, fcAreasProtegidas = null, fcTerritoriosIndigenas = null;
      // Se guardan las capas dibujadas (nombre + datos) para poder re-dibujarlas en el recuadro
      // de detalle con su propia proyección (zoom), en vez de un recuadro que solo mostraba el
      // borde del cantón. Así el zoom trae exactamente las mismas capas que el mapa.
      const capasFC = [];
      for (let ci = 0; ci < nombres.length; ci++) {
        const nombre = nombres[ci];
        if (prog) {
          const pct = 30 + Math.round((ci / nombres.length) * 50);
          prog.paso(`${iconoCapa(nombre)} Dibujando: ${nombre}`, '');
          prog.porcentaje(pct);
          await new Promise(r => setTimeout(r, 20));
        }
        // Todo lo que sigue va en try/catch: una capa puntual que falle (dato enorme como las
        // curvas de nivel, una geometría rara, lo que sea) no debe tumbar el resto de la
        // lámina — ni las demás capas, ni el contorno del cantón ni la cuadrícula, que se
        // arman después y no dependen de esto. Antes, un error acá simplemente dejaba la
        // lámina entera en blanco sin aviso.
        try {
        // Pendientes (M1.3): no es una geometría que bajar, es un ráster que se calcula al
        // vuelo desde el modelo de elevación (igual que ya se hacía en el visor en pantalla,
        // vía L.imageOverlay) y que acá hay que incrustar como <image> en la lámina, igual
        // que el relieve sombreado de fondo. obtenerDatos() no sabe de esto (está pensado
        // para geometrías), así que se resuelve aparte y no se le pasa por la rama de abajo.
        const capaPend = capaPorNombre[nombre];
        if (capaPend && capaPend.calculada === 'pendientes') {
          const elev = await elevacionDe(bb, Math.round((TESELAS_POR_PAPEL[papel.nombre] || 120) * 0.5));
          const rPend = elev && pendientesDesdeElevacion(elev);
          if (rPend) {
            const sxP = UV / (bb[2] - bb[0]), syP = H / (bb[3] - bb[1]);
            const xP = (rPend.caja[0] - bb[0]) * sxP, yP = (bb[3] - rPend.caja[3]) * syP;
            const wP = (rPend.caja[2] - rPend.caja[0]) * sxP;
            const hP = (rPend.caja[3] - rPend.caja[1]) * syP;
            capasSVG += `<image href="${rPend.url}" xlink:href="${rPend.url}" x="${xP.toFixed(2)}" ` +
              `y="${yP.toFixed(2)}" width="${wP.toFixed(2)}" height="${hP.toFixed(2)}" ` +
              `preserveAspectRatio="none"/>`;
            rPend.reparto.forEach((r) => {
              if (r.pct > 0) leyenda.push([`${r.etiqueta} (clase ${r.clase})`, { __color: r.color, geom: 'poligono' }]);
            });
            fuentes.add('Pendiente calculada del modelo de elevación (SRTM ~30 m, método de Horn)');
          }
          continue;
        }
        const fc = await obtenerDatos(nombre);
        if (nombre === 'Límites distritales') fcDistritos = fc;
        if (nombre === 'Red hídrica') fcHidrica = fc;
        if (nombre === 'Áreas silvestres protegidas') fcAreasProtegidas = fc;
        if (nombre === 'Territorios indígenas') fcTerritoriosIndigenas = fc;
        if (fc && fc.features && fc.features.length) {
          capasFC.push({ nombre, fc });
          capasSVG += capaSVG(nombre, fc, px, k);
          const est = estiloDe(nombre);
          // Las capas "nube" (ver capaSVG) dibujan un círculo para fauna y un triángulo para
          // flora: esa convención no se explica sola en el mapa, así que se avisa en el pie
          // de fuentes (no hay espacio en el cajetín de leyenda para una fila sin color).
          if (est.nube) {
            fuentes.add('Círculo = fauna, triángulo = flora; la mancha difusa marca dónde se ' +
              'acumulan más registros (mayor incidencia/vulnerabilidad)');
          }
          if (est.categorias && est.categorias.campo) {
            // Una entrada de leyenda por categoría realmente presente en el cantón.
            const vistos = new Map();
            // Si la categoría viene con un código críptico (p. ej. Geología: "Qvolc",
            // "TKsed"), "etiquetas" en simbologia.json puede traducirlo a un nombre legible
            // para la leyenda, sin tocar el dato ni el color (que siguen por el código real).
            const traducciones = est.categorias.etiquetas || {};
            fc.features.forEach((f) => {
              const val = f.properties ? f.properties[est.categorias.campo] : null;
              const etq = traducciones[val] || etiquetaCategoria(val);
              if (!vistos.has(etq)) vistos.set(etq, colorCategoria(est.categorias, val));
            });
            [...vistos.entries()].sort((a, b) => a[0].localeCompare(b[0]))
              .forEach(([etq, col]) => leyenda.push([etq, { __color: col, geom: 'poligono' }]));
          } else if (est.rangos && est.rangos.campo) {
            // Rangos: orden fijo (de menor a mayor), no alfabético, y solo los tramos que
            // de verdad aparecen entre los distritos del cantón.
            const campo = est.rangos.campo;
            const colores = est.rangos.colores || [];
            const etiquetas = est.rangos.etiquetas || [];
            const presentes = new Set();
            fc.features.forEach((f) => {
              const idx = indiceRango(est.rangos, f.properties ? f.properties[campo] : null);
              if (idx >= 0) presentes.add(idx);
            });
            colores.forEach((col, idx) => {
              if (!presentes.has(idx)) return;
              leyenda.push([etiquetas[idx] || col, { __color: col, geom: est.geom || 'poligono' }]);
            });
          } else {
            leyenda.push([nombre, nombre]);
          }
          const f = (capaPorNombre[nombre] || {}).fuente;
          if (f) fuentes.add(String(f).trim().replace(/\.$/, ''));
        }
        } catch (e) {
          // Se avisa en consola (para poder depurar) y se sigue con la siguiente capa: el
          // resto de la lámina (y su contorno de cantón) no se pierde por una sola que falle.
          console.error(`[lámina] ${nombre}: fallo al dibujar —`, e);
        }
      }
      // Contexto transversal (mancha urbana + vialidad base) para los mapas que lo llevan.
      // Se bajan las capas una vez acá y se dibujan dos veces: en el mapa principal (px) y en
      // el recuadro de zoom (pxZ, más abajo). Van por debajo de las capas propias del mapa.
      let contextoCapas = [];
      if (llevaContextoBase(m)) {
        if (prog) { prog.paso('Agregando contexto (vías y mancha urbana)…', '🧭'); }
        contextoCapas = await contextoBaseFCs(nombres);
      }
      const contextoUso = contextoCapas.length > 0;
      const contextoSVG = contextoCapas.length ? contextoDibujar(contextoCapas, px, k) : '';
      // Las fuentes del cajetín son las de las capas que se dibujaron de verdad, no una
      // lista fija: así la lámina declara exactamente de dónde salió lo que muestra.
      const fuenteEl = $(`fuentes-${i}`);
      if (fuenteEl) {
        fuenteEl.innerHTML = '<b>Fuentes:</b> ' +
          ([...fuentes].sort().join('. ') || 'Sistema Nacional de Información Territorial (SNIT)') +
          '.' + (relieve ? (esLocalizacion ? ' Imagen satelital: Esri World Imagery.' : ' Relieve sombreado: Esri World Hillshade.') : '') +
          (esCatastro ? ' Mosaico catastral: Registro Inmobiliario (SNIT).' : '') +
          (contextoUso ? ' Vialidad y mancha urbana de contexto: IGN 1:5mil (SNIT).' : '') +
          ' Elaboración propia con PlanoExactoCR.';
      }

      /* Velos: adentro del cantón uno blanco, para que el relieve quede de fondo suave y las
         capas se lean; afuera uno gris, que apaga el relieve y deja claro dónde termina el
         área de planificación. Sin relieve, el de afuera es gris liso como antes.

         El mar: antes la máscara de "afuera" era "todo el mundo menos el cantón", de un solo
         gris plano, así que el mar salía del mismo color que la tierra vecina. Ahora el fondo
         de toda la hoja es azul, el relieve/satélite se recorta a la tierra (cantón + vecinos)
         para no pintar el mar con la tesela "sin datos" del servicio, y el gris de "afuera"
         solo se pinta sobre los cantones vecinos (tierra real). Donde no hay cantón ni vecino,
         el azul queda a la vista: el mar siempre se ve azul. */
      const dCanton = dSuaveDe(partesCanton.anillos, px, true, 1);
      // Un "d" por vecino, NO uno solo combinado: el límite cantonal del IGN es tan liviano
      // (15-30 vértices por cantón) que dos cantones contiguos a veces se traslapan un poco
      // en píxeles al proyectarlos. Si se juntan todos los anillos en un único path con
      // fill-rule evenodd, ese traslape se lee como un "agujero" (par de cruces = afuera) y
      // ese pedacito queda SIN máscara — se ve el azul del mar de fondo asomando en plena
      // tierra. Cada vecino con su propio <path> evita que uno le "perfore" el relleno a otro.
      const dsVecinos = vecinos.map((v) => dSuaveDe(partesDe(v.geometry).anillos, px, true, 1));
      // En Topografía (M0.0.03) se pidió que el relieve se note mucho más fuerte dentro del
      // propio cantón —no solo el contraste del fondo, sino el velo que lo atenúa—, para que
      // las curvas de nivel se dibujen "sobre" un relieve bien visible y no sobre un lavado
      // casi blanco. El resto de las láminas conserva el velo normal, que es el que deja leer
      // las demás capas sin que el relieve distraiga.
      // El catastro no lleva velo de adentro: es la única lámina donde el dato (los predios)
      // tiene que leerse al 100% de su propia fuerza, no lavado por debajo de un blanco. Lo
      // que antes hacía ese velo —separar visualmente el cantón de los vecinos— lo hace acá
      // el velo de "afuera" (más abajo), subido de opacidad para este mapa en particular.
      // Localización (M0.0.01) es al revés que el resto: es un mapa para UBICAR el cantón
      // dentro del país, así que el área de estudio tiene que verse nítida (imagen satelital
      // a toda su fuerza) y lo que hay que atenuar es el RESTO del territorio, no el cantón.
      // Por eso no lleva velo de adentro (va de afuera, ver "mascara" más abajo).
      const veloDentro = !relieve || esCatastro || esPendientes || esLocalizacion ? '' : esCurvas
        ? `<path d="${dCanton}" fill="#ffffff" fill-opacity="0.08" fill-rule="nonzero"/>`
        : `<path d="${dCanton}" fill="#ffffff" fill-opacity="0.55" fill-rule="nonzero"/>`;
      const marco = `M0 0L${UV} 0L${UV} ${H.toFixed(2)}L0 ${H.toFixed(2)}Z`;
      // Fondo gris (color tierra) debajo de todo: si algo falla más arriba, lo que asoma es
      // tierra y no mar. El azul se pinta encima, y solo donde corresponde (ver abajo).
      const fondoGris = `<path d="${marco}" fill="#d6d6d2"/>`;
      /* Qué es tierra y qué es mar lo decide el CONTORNO DEL PAÍS, no los cantones.
         Antes la tierra se armaba juntando el cantón con sus vecinos, y el mar era "lo que
         sobra". El problema: el dataset de cantones del IGN viene muy simplificado y cada
         cantón se simplificó por su cuenta, así que entre dos vecinos quedan huecos reales
         —medidos, de hasta 1 km de ancho— que no pertenecen a ninguno de los dos. Esos
         huecos se leían como "mar" y salían pintados de azul en plena montaña, en bandas
         largas y rectas siguiendo los límites. Engordar los bordes no alcanzaba: para tapar
         1 km habría que correr la costa casi un 3% del ancho de la hoja.
         El contorno del país (data/pais.geojson) es la unión de todos los cantones sin sus
         agujeros interiores: la costa queda exacta y los huecos internos desaparecen. */
      const dCantonCrudo = dDe(partesCanton.anillos, px, true);
      const dsVecinosCrudos = vecinos.map((v) => dDe(partesDe(v.geometry).anillos, px, true));
      const dTierra = paisTierra
        ? dDe(partesDe(paisTierra.geometry).anillos, px, true)
        : null;
      // Si pais.geojson no cargó, se vuelve al método viejo (cantón + vecinos) para no
      // quedarse sin mapa: se verá la rendija, pero sale la lámina.
      const tierraPaths = dTierra ? [dTierra] : [dCantonCrudo].concat(dsVecinosCrudos);
      // Panamá/Nicaragua: tierra real, pero NO territorio costarricense. Van aparte de
      // tierraPaths (que es solo Costa Rica y decide el recorte del relieve y el velo de
      // "afuera", más abajo) porque a ellos no les toca relieve ni el gris liviano de los
      // cantones vecinos: les toca su propio gris oscuro fijo (ver paisesVecinosFill). Donde
      // sí importa que cuenten como tierra es en la máscara del mar (marPaths): si no, ese
      // territorio quedaba pintado de azul, como si fuera océano.
      const dsPaisesVecinos = ((paisesVecinos && paisesVecinos.features) || [])
        .map((f) => dDe(partesDe(f.geometry).anillos, px, true));
      const marPaths = tierraPaths.concat(dsPaisesVecinos);
      // Máscara SVG: blanco = mostrar, negro = esconder. La tierra se pinta negra sobre fondo
      // blanco → el azul del mar solo aparece FUERA de ella.
      const mascaraMar = `<mask id="mmar-${i}">` +
        `<rect width="${UV}" height="${H.toFixed(2)}" fill="white"/>` +
        marPaths.map((d) => `<path d="${d}" fill="black" fill-rule="nonzero"/>`).join('') +
        `</mask>`;
      // Azul bien pálido: antes (#bcdcf2) se confundía a simple vista con el azul de las capas
      // de amenaza de inundación (#2b9fd8 / #1565c0 en simbologia.json) en los cantones costeros
      // que además tienen esa capa. El mar ahora es un celeste casi blanco, claramente distinto.
      const fondoMar = mascaraMar +
        `<rect width="${UV}" height="${H.toFixed(2)}" fill="#eaf5fb" mask="url(#mmar-${i})"/>`;
      // tierraBase: respaldo gris, por si algo se escapa de la máscara lo que asome sea gris
      // de tierra y no azul de mar.
      const tierraBase = marPaths.map((d) =>
        `<path d="${d}" fill="#d6d6d2" fill-rule="nonzero"/>`).join('');
      // País vecino: gris oscuro fijo, encima del respaldo gris claro de arriba. No lleva
      // relieve ni velo (esas dos cosas se recortan/enmascaran solo a tierraPaths, que es
      // nada más Costa Rica), así que este color queda como el definitivo para esa área.
      const paisesVecinosFill = dsPaisesVecinos.map((d) =>
        `<path d="${d}" fill="#4d4d4d" fill-rule="nonzero"/>`).join('');
      const recorteTierra = `tierra-${i}`;
      // clip-rule/fill-rule "nonzero" (no "evenodd") en el límite cantonal y de vecinos: el
      // suavizado (suavizarAnillo) corta esquinas sin comprobar si el trazo resultante se
      // autocruza, y en un cantón con muescas angostas y pocos vértices (dataset IGN liviano)
      // sí puede autocruzarse. Con evenodd ese autocruce se lee como un "agujero" (recorte o
      // máscara que falla ahí) y asoma el azul del mar en plena tierra; con nonzero el
      // autocruce queda relleno igual, sin agujero.
      // El relieve se recorta a la tierra para no pintar el mar con la tesela "sin datos"
      // del servicio. Va con el contorno del país por lo mismo que la máscara del mar: si se
      // recortara cantón por cantón, las rendijas del dataset dejarían costuras sin relieve.
      const fondoRecortado = fondo
        ? `<clipPath id="${recorteTierra}">` +
          tierraPaths.map((d) => `<path d="${d}" clip-rule="nonzero"/>`).join('') + '</clipPath>' +
          `<g clip-path="url(#${recorteTierra})">${fondo}</g>`
        : '';
      // Velo gris sobre todo lo que NO es el cantón: apaga el relieve de alrededor y deja
      // claro dónde termina el área de planificación. Antes se pintaba un velo por cada
      // cantón vecino, así que en las rendijas del dataset quedaba una franja sin velo —
      // una raya clara y brillante cruzando el mapa. Ahora es un solo velo sobre la tierra
      // (contorno del país) con el cantón recortado: sin rendijas y sin velar el mar.
      // Catastro no lleva velo de adentro (ver veloDentro arriba), así que el velo de
      // "afuera" sube de 0.33 a 0.55: un poco más opaco, para que siga quedando claro dónde
      // termina el cantón aunque ya no haya un lavado blanco adentro que marque esa frontera.
      // En Localización el velo de "afuera" es blanco (no gris) y bastante más opaco: es ESE
      // lavado blanco transparente el que marca "esto no es el área de estudio", sobre el
      // resto del país — nunca sobre el cantón, que se deja ver a toda su nitidez satelital.
      const opacidadFuera = esLocalizacion ? 0.7 : (esCatastro || esPendientes) ? 0.55 : (relieve ? 0.33 : 1);
      const colorFuera = esLocalizacion ? '#ffffff' : (relieve ? '#8d8d8d' : '#ececec');
      const mascara = `<mask id="mfuera-${i}">` +
        tierraPaths.map((d) => `<path d="${d}" fill="white" fill-rule="nonzero"/>`).join('') +
        `<path d="${dCanton}" fill="black" fill-rule="nonzero"/>` +
        `</mask>` +
        `<rect width="${UV}" height="${H.toFixed(2)}" fill="${colorFuera}" ` +
        `fill-opacity="${opacidadFuera}" mask="url(#mfuera-${i})"/>`;
      // El mar, cuando se ve, siempre lleva su nombre (Océano Pacífico al oeste, Mar Caribe
      // al este) — no solo el azul sin rotular. Se detecta mirando si el borde izquierdo o
      // derecho del recuadro del mapa (a la latitud media) cae en tierra o en mar (paisTierra
      // viene de data/pais.geojson, el mismo contorno que ya decide tierra/mar arriba). La
      // "x" de bb es longitud directa (ver mercator(): no se transforma el eje X), así que no
      // hace falta destransformar nada para la comprobación.
      let etiquetasMar = '';
      if (paisTierra) {
        let marIzq = false, marDer = false;
        try { marIzq = !turf.booleanPointInPolygon(turf.point([bb[0], latMedia]), paisTierra); } catch (e) { /* sin dato: no se rotula */ }
        try { marDer = !turf.booleanPointInPolygon(turf.point([bb[2], latMedia]), paisTierra); } catch (e) { /* sin dato: no se rotula */ }
        const eMar = `font-family:'Libre Baskerville',serif; font-style:italic; fill:#6a8aa0; ` +
                     `font-size:${(UV / 42).toFixed(1)}px; letter-spacing:0.04em;`;
        if (marIzq) {
          etiquetasMar += `<text x="${(UV * 0.035).toFixed(1)}" y="${(H * 0.5).toFixed(1)}" ` +
            `style="${eMar}" text-anchor="start">Océano Pacífico</text>`;
        }
        if (marDer) {
          etiquetasMar += `<text x="${(UV * 0.965).toFixed(1)}" y="${(H * 0.5).toFixed(1)}" ` +
            `style="${eMar}" text-anchor="end">Mar Caribe</text>`;
        }
      }
      // Las capas se recortan al cantón: el área de planificación es la que se analiza, y
      // dejar que las vías o los distritos sigan de largo por fuera confunde la lectura.
      // El contexto (mancha urbana + vialidad base) usa el MISMO recorte y va en su propio
      // grupo, que se dibuja antes que las capas del mapa (más abajo en la pila) para que
      // quede de fondo, sin tapar el dato.
      const recorte = `recorte-${i}`;
      const clipCanton = (capasSVG || contextoSVG)
        ? `<clipPath id="${recorte}"><path d="${dCanton}" clip-rule="nonzero"/></clipPath>` : '';
      const contextoRecortado = contextoSVG
        ? `<g clip-path="url(#${recorte})">${contextoSVG}</g>` : '';
      const capasRecortadas = capasSVG
        ? `<g clip-path="url(#${recorte})">${capasSVG}</g>`
        : '';
      // Vecinos: solo el contorno, sobre el gris.
      const svgVecinos = dsVecinos.map((d) =>
        `<path d="${d}" fill="none" stroke="#9a9a9a" ` +
        `stroke-width="${0.5 * k}" vector-effect="non-scaling-stroke"/>`).join('');
      const eC = estiloDe('Límites cantonales');
      const limite = `<path d="${dCanton}" fill="none" stroke="${eC.color}" stroke-width="${1.5 * k}" ` +
                     `stroke-dasharray="${dashDe('guion', k)}" vector-effect="non-scaling-stroke"/>`;
      const grilla = grillaCRTM05(bb, UV, H, k);

      const svg = `<svg class="lam-svg" viewBox="0 0 ${UV} ${H.toFixed(2)}" preserveAspectRatio="none" ` +
                  `xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
                  `shape-rendering="geometricPrecision">` +
                  fondoGris + fondoMar + tierraBase + paisesVecinosFill + fondoRecortado + veloDentro + clipCanton + contextoRecortado + capasRecortadas + mascara + etiquetasMar + svgVecinos +
                  grilla.lineas + limite + '</svg>';

      // Rótulos de los cantones vecinos, como HTML (así la letra no se deforma).
      let rotulos = '';
      vecinos.forEach((v) => {
        try {
          const ctr = turf.centroid(v).geometry.coordinates;
          const q = px(ctr);
          if (q[0] < 0 || q[0] > UV || q[1] < 0 || q[1] > H) return;
          rotulos += `<span class="rot-vecino" style="left:${(q[0] / UV * 100).toFixed(2)}%;` +
                     `top:${(q[1] / H * 100).toFixed(2)}%">${esc(String(v.properties.k).toUpperCase())}</span>`;
        } catch (e) { /* sin rótulo */ }
      });
      // Rótulos de Nicaragua/Panamá (gris oscuro, ver paisesVecinosFill). El centroide del
      // país ENTERO casi siempre cae fuera de la lámina (la lámina solo muestra un cantón),
      // así que no sirve el mismo truco que con los cantones vecinos: hay que rotular el
      // centroide de la PARTE del país que de verdad entra en el recuadro visible (bb).
      // turf.bboxClip recorta el polígono contra bb antes de sacar el centroide; si no hay
      // intersección (el país no asoma en esta lámina), bboxClip da un polígono vacío y no
      // se pone rótulo.
      ((paisesVecinos && paisesVecinos.features) || []).forEach((f) => {
        try {
          const nombre = f.properties && f.properties.pais;
          if (!nombre) return;
          const recortado = turf.bboxClip(f, bb);
          if (!recortado || !recortado.geometry || !recortado.geometry.coordinates.length) return;
          const ctr = turf.centroid(recortado).geometry.coordinates;
          const q = px(ctr);
          if (q[0] < 0 || q[0] > UV || q[1] < 0 || q[1] > H) return;
          rotulos += `<span class="rot-pais" style="left:${(q[0] / UV * 100).toFixed(2)}%;` +
                     `top:${(q[1] / H * 100).toFixed(2)}%">${esc(nombre)}</span>`;
        } catch (e) { /* sin rótulo */ }
      });
      // Nombres de distrito (M0.0.02) y de ríos/cuerpos de agua (M0.0.04). El campo real
      // Nombres de distrito: el campo real es DISTRITO (capa DTA del IGN). Se rotulan SOLO los
      // distritos del cantón elegido (campo CANTÓN), no los vecinos que entran en el recuadro.
      if (esDistritos && fcDistritos) {
        const metaCanton = normNom(canton);
        const soloDelCanton = {
          type: 'FeatureCollection',
          features: (fcDistritos.features || []).filter((f) => {
            const p = f.properties || {};
            // Si no trae CANTÓN (fuente vieja), no se filtra: se rotula lo que haya.
            return p['CANTÓN'] == null || normNom(p['CANTÓN']) === metaCanton;
          })
        };
        rotulos += rotulosDe(soloDelCanton, ['DISTRITO', 'd', 'nombre', 'NOMBRE', 'distrito'],
                              'rot-distrito', px, UV, H);
      }
      // Nombres de ríos: la geometría (hidrografia_5000, 1:5mil) NO trae nombre; los nombres
      // salen de la red de drenaje 1:200mil (reddrenaje_200k, campo "nombre"). Se dibuja la
      // geometría fina y se rotula con los nombres de la capa gruesa, que caen sobre el río
      // correcto. Se rotulan solo los tramos CON nombre y que tocan el cantón.
      if (esHidrica) {
        try {
          const fcNombres = await obtenerDatos('Red hídrica (nombres)');
          if (fcNombres && fcNombres.features) {
            // Esta capa trae nombre de ríos Y de quebradas juntos. Con todas rotuladas el mapa
            // se satura (un cantón puede tener decenas de quebradas con nombre, casi todas
            // cortas); se deja solo el nombre si empieza con "Río/Rio" — las quebradas y lo
            // demás (canales, lagunas, etc.) se dibujan igual, solo que sin rótulo.
            const esRio = (nom) => /^r[ií]o\b/i.test((nom || '').trim());
            const delCanton = {
              type: 'FeatureCollection',
              features: fcNombres.features.filter((f) => {
                if (!f.properties || !esRio(f.properties.nombre)) return false;
                try { return turf.booleanIntersects(f, { type: 'Feature', geometry: geomCantonDibujo }); }
                catch (e) { return true; }
              })
            };
            rotulos += rotulosDe(delCanton, ['nombre'], 'rot-hidrica', px, UV, H);
          }
        } catch (e) { /* sin nombres de ríos, la geometría igual se dibuja */ }
      }
      // Nombres de las ASP (M0.0.09): el campo real es nombre_asp (SINAC, areas_silvestres_
      // protegidas); siglas_cat (PN, RNVS, AMM...) se agrega entre paréntesis porque varias
      // zonas distintas comparten nombre (p. ej. "Barra del Colorado" es a la vez un Área
      // Marina de Manejo y un Refugio Nacional de Vida Silvestre, cada una con su polígono).
      if (esAreasProtegidas && fcAreasProtegidas) {
        const conEtiqueta = {
          type: 'FeatureCollection',
          features: (fcAreasProtegidas.features || []).map((f) => {
            const p = f.properties || {};
            const nom = p.nombre_asp || p.NOMBRE_ASP;
            if (!nom) return null;
            const sigla = p.siglas_cat ? ` (${p.siglas_cat})` : '';
            return { type: 'Feature', geometry: f.geometry, properties: { nombre_etq: `${nom}${sigla}` } };
          }).filter(Boolean)
        };
        rotulos += rotulosDe(conEtiqueta, ['nombre_etq'], 'rot-asp', px, UV, H);
      }
      // Nombres de los territorios indígenas (ICE: NOMBRE y PUEBLO). El pueblo entre
      // paréntesis porque el nombre oficial de la reserva no siempre deja claro cuál es
      // (p. ej. "Reserva Indígena Cabécar de Ujarrás" sí, pero no todas lo dicen igual).
      if (esTerritoriosIndigenas && fcTerritoriosIndigenas) {
        const conEtiqueta = {
          type: 'FeatureCollection',
          features: (fcTerritoriosIndigenas.features || []).map((f) => {
            const p = f.properties || {};
            const nom = p.NOMBRE;
            if (!nom) return null;
            const pueblo = p.PUEBLO ? ` (${p.PUEBLO})` : '';
            return { type: 'Feature', geometry: f.geometry, properties: { nombre_etq: `${nom}${pueblo}` } };
          }).filter(Boolean)
        };
        rotulos += rotulosDe(conEtiqueta, ['nombre_etq'], 'rot-asp', px, UV, H);
      }

      // Barra de escala: el largo "redondo" en km, medido sobre el ancho real del mapa.
      const metrosMapa = (mapaW / 1000) * escala;
      const largo = pasoBonito(metrosMapa * 0.3, 1);
      const rotula = (m) => (largo >= 1000 ? +(m / 1000).toFixed(1) : Math.round(m));
      const unidad = largo >= 1000 ? ' km' : ' m';
      const escalaHTML = `<div class="lam-escala" style="width:${(largo / metrosMapa * 100).toFixed(2)}%">` +
                         '<div class="barra"><i></i><i></i></div>' +
                         `<div class="rot"><span>0</span><span>${rotula(largo / 2)}</span>` +
                         `<span>${rotula(largo)}${unidad}</span></div></div>`;

      wrap.insertAdjacentHTML('afterbegin', svg + '<div class="lam-rotulos">' + rotulos + '</div>');
      wrap.insertAdjacentHTML('beforeend', escalaHTML);

      // Recuadro de detalle: zoom (mínimo 3x) a la CABECERA del cantón, con las MISMAS capas
      // del mapa re-dibujadas a esa escala. Antes solo mostraba el borde del cantón y un punto;
      // ahora re-proyecta cada capa ya descargada (capasFC) con la proyección del zoom.
      const zoomEl = $(`zoom-${i}`);
      // Localización (M0.0.01) ya ES un mapa de ubicación a escala país/región: un recuadro
      // de zoom a la cabecera ahí no aporta (y compite con el propio propósito del mapa, que
      // es mostrar dónde queda el cantón, no acercarse a su centro poblado). El resto de
      // láminas sí lo lleva.
      if (esLocalizacion) {
        if (zoomEl) zoomEl.remove();
      } else {
      // La cabecera ya se calculó arriba (una vez por lámina). Si no se pudo, cae a la zona
      // más poblada.
      const cabeceraZoom = cabecera ||
        (ciudadPrincipal ? { nombre: ciudadPrincipal.nombre, centro: ciudadPrincipal.centro, caja: null } : null);
      if (zoomEl && cabeceraZoom) {
        const UVz = 1000, Hz = 1000;
        const ctrMerc = mercator(cabeceraZoom.centro[0], cabeceraZoom.centro[1]);
        // Zoom REAL ≥3x. No basta con "ventana = cantón/3": el recuadro (38 mm) es mucho más
        // chico que el mapa (mapaW mm), y ese tamaño menor se "come" parte del acercamiento. La
        // magnificación real = (anchoMapa·recuadro)/(ventana·mapa). Para que sea ≥3x, la ventana
        // tiene que ser proporcionalmente más chica. Igual se encuadra la cabecera si cabe.
        const anchoMapa = bb[2] - bb[0];
        const relBox = 38 / (mapaW || 155);           // recuadro vs mapa, en mm
        const ventana3x = anchoMapa * relBox / 3;
        let lado = ventana3x;
        if (cabeceraZoom.caja) {
          const wC = cabeceraZoom.caja[2] - cabeceraZoom.caja[0], hC = cabeceraZoom.caja[3] - cabeceraZoom.caja[1];
          lado = Math.min(Math.max(wC, hC) * 1.25, ventana3x);
        }
        const half = lado / 2;
        const bbZ = [ctrMerc[0] - half, ctrMerc[1] - half, ctrMerc[0] + half, ctrMerc[1] + half];
        const pxZ = proyector(bbZ, UVz, Hz);
        let fondoZ = `<rect width="${UVz}" height="${Hz}" fill="#eaf5fb"/>`;
        if (relieve) {
          const sx = UVz / (bbZ[2] - bbZ[0]), sy = Hz / (bbZ[3] - bbZ[1]);
          const x = (relieve.caja[0] - bbZ[0]) * sx, y = (bbZ[3] - relieve.caja[3]) * sy;
          const w = (relieve.caja[2] - relieve.caja[0]) * sx;
          const h = (relieve.caja[3] - relieve.caja[1]) * sy;
          fondoZ += `<image href="${relieve.url}" xlink:href="${relieve.url}" x="${x.toFixed(2)}" ` +
                    `y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" ` +
                    `preserveAspectRatio="none"/>`;
        }
        // Mismo catastro del mapa principal (variable `cat`, ya recoloreada en catastroDe()),
        // re-proyectada a la ventana del zoom: antes el recuadro de detalle solo traía el
        // relieve, así que en el mosaico catastral salía vacío (sin predios).
        if (cat) {
          const sxc = UVz / (bbZ[2] - bbZ[0]), syc = Hz / (bbZ[3] - bbZ[1]);
          const xc = (cat.caja[0] - bbZ[0]) * sxc, yc = (bbZ[3] - cat.caja[3]) * syc;
          const wc = (cat.caja[2] - cat.caja[0]) * sxc, hc = (cat.caja[3] - cat.caja[1]) * syc;
          fondoZ += `<image href="${cat.url}" xlink:href="${cat.url}" x="${xc.toFixed(2)}" ` +
                    `y="${yc.toFixed(2)}" width="${wc.toFixed(2)}" height="${hc.toFixed(2)}" ` +
                    `preserveAspectRatio="none" opacity="0.8"/>`;
        }
        // Las MISMAS capas del mapa, re-proyectadas al zoom y recortadas al cantón.
        const dCantonZ = dSuaveDe(partesCanton.anillos, pxZ, true, 1);
        const capasZ = capasFC.map(({ nombre, fc }) => capaSVG(nombre, fc, pxZ, k)).join('');
        // Mismo contexto (mancha urbana + vías) del mapa principal, re-proyectado al zoom.
        const contextoZ = contextoCapas.length ? contextoDibujar(contextoCapas, pxZ, k) : '';
        const recorteZ = `recz-${i}`;
        const clipCantonZ = (capasZ || contextoZ)
          ? `<clipPath id="${recorteZ}"><path d="${dCantonZ}" clip-rule="nonzero"/></clipPath>` : '';
        const contextoZRec = contextoZ ? `<g clip-path="url(#${recorteZ})">${contextoZ}</g>` : '';
        const capasZRec = capasZ ? `<g clip-path="url(#${recorteZ})">${capasZ}</g>` : '';
        const limiteZ = `<path d="${dCantonZ}" fill="none" stroke="${estiloDe('Límites cantonales').color}" ` +
                        `stroke-width="${2.5 * k}" stroke-dasharray="${dashDe('guion', k)}" vector-effect="non-scaling-stroke"/>`;
        const svgZ = `<svg viewBox="0 0 ${UVz} ${Hz}" preserveAspectRatio="xMidYMid slice" ` +
                     'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">' +
                     fondoZ + clipCantonZ + contextoZRec + capasZRec + limiteZ + '</svg>';
        const multiplo = Math.max(3, Math.round(anchoMapa * relBox / lado));
        zoomEl.innerHTML = `<div class="lam-zoom-tit">${esc(cabeceraZoom.nombre)} · cabecera</div>` +
          svgZ + `<div class="lam-zoom-pie">detalle ~${multiplo}×</div>`;
      } else if (zoomEl) {
        zoomEl.remove();
      }
      }
      // Los rótulos de la grilla van por fuera del marco, en una capa calcada sobre él.
      if (zona) zona.insertAdjacentHTML('beforeend', `<div class="lam-rej">${grilla.rotulos}</div>`);

      // Simbología del cajetín, en dos columnas.
      if (prog) { prog.paso('Armando simbología y cajetín…', '🎨'); prog.porcentaje(85); }
      $(`ley-${i}`).innerHTML = leyenda.slice(0, 24).map(([etiqueta, capa]) =>
        `<div class="ley-item">${muestraHTML(capa, 'ley-color')}<em>${esc(etiqueta)}</em></div>`).join('');

      // Tabla de valores por distrito: para los mapas "distrital_inec" (densidad, crecimiento,
      // NBI, déficit), debajo de la simbología y arriba de "Fuentes" — el dato exacto detrás
      // del color, no solo el tramo, y el color con el que ese distrito quedó pintado en el
      // mapa (mismo colorRango() que usa el dibujo), para poder leer el mapa sin ir y venir
      // a la leyenda. Solo distritos de ESTE cantón (distritalInecFC ya descarta los vecinos
      // que el bbox puede traer de arrastre). Si el mapa no trae ninguna capa de ese tipo, el
      // bloque queda vacío (no ocupa espacio: el contenedor no tiene borde ni título propio).
      const tablaEl = $(`tabla-${i}`);
      if (tablaEl && mapaTablaCategorias) {
        // Geología / Vulnerabilidad de acuíferos: % del cantón por categoría + descripción
        // corta de cada una (viene de simbologia.json, categorias.descripciones), para no
        // depender solo del color de la leyenda para entender qué es cada unidad.
        const capaCat = capasFC.find(({ nombre }) => nombre === mapaTablaCategorias);
        const est = estiloDe(mapaTablaCategorias);
        if (capaCat && est.categorias && est.categorias.campo) {
          const campo = est.categorias.campo;
          const descripciones = est.categorias.descripciones || {};
          // Se agrupa por el VALOR crudo del campo (p. ej. "Qsed"), no por la etiqueta ya
          // traducida: así "descripciones" (en simbologia.json) calza por la misma llave que
          // "etiquetas" y "valores", sin tener que repetir el texto largo como clave.
          const porCategoria = new Map();
          let areaTotal = 0;
          (capaCat.fc.features || []).forEach((f) => {
            const val = f.properties ? f.properties[campo] : null;
            const llave = val == null ? '' : String(val);
            let a = 0;
            try { a = turf.area(f); } catch (e) { a = 0; }
            areaTotal += a;
            porCategoria.set(llave, (porCategoria.get(llave) || 0) + a);
          });
          const filasCat = [...porCategoria.entries()]
            .map(([val, a]) => ({
              etq: (est.categorias.etiquetas || {})[val] || etiquetaCategoria(val || null),
              pct: areaTotal > 0 ? (a / areaTotal * 100) : 0,
              desc: descripciones[val] || ''
            }))
            .sort((a, b) => b.pct - a.pct);
          tablaEl.innerHTML = filasCat.length ? '<table class="tabla-dist tabla-dist-desc"><thead><tr>' +
            '<th>Unidad</th><th class="num">%</th><th>Descripción</th></tr></thead><tbody>' +
            filasCat.map((r) => `<tr><td>${esc(r.etq)}</td><td class="num">` +
              `${r.pct.toLocaleString('es-CR', { maximumFractionDigits: 1 })}</td>` +
              `<td>${esc(r.desc)}</td></tr>`).join('') + '</tbody></table>' : '';
        } else {
          tablaEl.innerHTML = '';
        }
      } else if (tablaEl && esUsoUrbano) {
        // M0.0.06: cuánto del cantón es, de verdad, suelo urbano — el dato detrás del mapa,
        // no solo la mancha pintada. "Uso urbano 1:5mil" ya viene recortada al cantón (se
        // fetchea igual que cualquier capa); si por lo que sea no bajó nada, la tabla queda
        // vacía (no inventa un cero).
        const capaUrbano = capasFC.find(({ nombre }) => nombre === 'Uso urbano 1:5mil');
        let areaUrbana = null, areaCanton = null;
        if (capaUrbano && capaUrbano.fc && capaUrbano.fc.features && capaUrbano.fc.features.length) {
          try {
            areaUrbana = capaUrbano.fc.features.reduce((acc, f) => acc + turf.area(f), 0) / 1e6;
          } catch (e) { areaUrbana = null; }
        }
        try { areaCanton = turf.area({ type: 'Feature', geometry: geomCantonDibujo }) / 1e6; }
        catch (e) { areaCanton = null; }
        const pct = (Number.isFinite(areaUrbana) && Number.isFinite(areaCanton) && areaCanton > 0)
          ? (areaUrbana / areaCanton * 100) : null;
        tablaEl.innerHTML = Number.isFinite(areaUrbana) ? '<table class="tabla-dist"><tbody>' +
          `<tr><td>Área de uso urbano</td><td class="num">${areaUrbana.toLocaleString('es-CR', { maximumFractionDigits: 1 })} km²</td></tr>` +
          (Number.isFinite(pct) ? `<tr><td>Del área del cantón</td><td class="num">${pct.toLocaleString('es-CR', { maximumFractionDigits: 1 })} %</td></tr>` : '') +
          '</tbody></table>' : '';
      } else if (tablaEl && esDistritos && fcDistritos) {
        // M0.0.02: tabla de área por distrito, en el orden OFICIAL (01, 02, 03...), que es el
        // último par de dígitos de CÓDIGO_DTA (01 siempre la cabecera). El área sale de la
        // geometría misma (turf.area, m² → km²): esta capa no trae un campo de área ya listo.
        const metaCanton = normNom(canton);
        const propios = (fcDistritos.features || []).filter((f) => {
          const p = f.properties || {};
          return p['CANTÓN'] == null || normNom(p['CANTÓN']) === metaCanton;
        });
        const filasDist = propios.map((f) => {
          const p = f.properties || {};
          const cod = Number(p['CÓDIGO_DTA']);
          let areaKm2 = null;
          try { areaKm2 = turf.area(f) / 1e6; } catch (e) { areaKm2 = null; }
          return { numero: Number.isFinite(cod) ? cod % 100 : 999,
                   nombre: p['DISTRITO'] || p.d || p.nombre || '', area: areaKm2 };
        }).filter((r) => r.nombre).sort((a, b) => a.numero - b.numero);
        tablaEl.innerHTML = filasDist.length ? '<table class="tabla-dist"><thead><tr>' +
          '<th>#</th><th>Distrito</th><th class="num">Área (km²)</th></tr></thead><tbody>' +
          filasDist.map((r) => `<tr><td>${String(r.numero).padStart(2, '0')}</td><td>${esc(r.nombre)}</td>` +
            `<td class="num">${Number.isFinite(r.area) ? r.area.toLocaleString('es-CR', { maximumFractionDigits: 1 }) : 's. d.'}</td></tr>`
          ).join('') + '</tbody></table>' : '';
      } else if (tablaEl) {
        const capaTabla = capasFC.find(({ nombre }) => (capaPorNombre[nombre] || {}).calculada === 'distrital_inec');
        if (capaTabla) {
          const unidad = (capaPorNombre[capaTabla.nombre] || {}).unidad || '';
          const rangos = estiloDe(capaTabla.nombre).rangos;
          const filas = (capaTabla.fc.features || [])
            .map((f) => ({ distrito: (f.properties || {})._distrito || '', valor: (f.properties || {}).valor }))
            .filter((r) => r.distrito)
            .sort((a, b) => a.distrito.localeCompare(b.distrito));
          tablaEl.innerHTML = filas.length ? '<table class="tabla-dist"><thead><tr>' +
            `<th>Distrito</th><th class="num">${esc(unidad)}</th><th class="col"></th></tr></thead><tbody>` +
            filas.map((r) => {
              const color = rangos ? colorRango(rangos, r.valor) : null;
              return `<tr><td>${esc(r.distrito)}</td><td class="num">` +
                (Number.isFinite(r.valor) ? r.valor.toLocaleString('es-CR', { maximumFractionDigits: 1 }) : 's. d.') +
                `</td><td class="col">${color ? `<span class="tabla-dist-sw" style="background:${esc(color)}"></span>` : ''}</td></tr>`;
            }).join('') + '</tbody></table>' : '';
        } else {
          tablaEl.innerHTML = '';
        }
      }

      // Recuadro de ubicación: el país en gris con el cantón en rojo.
      const ins = $(`ins-${i}`);
      if (cantonesTodos && ins) {
        const aIns = (ins.offsetWidth || 150) / (ins.offsetHeight || 115);
        const Hi = UV / aIns;
        // Solo el país continental: el cantón de Puntarenas incluye la Isla del Coco, a 500 km
        // mar adentro, y si entra en la cuenta Costa Rica queda del tamaño de una estampilla.
        const dentro = cantonesTodos.features.filter((f) => {
          const b = bboxDe(f);
          return b[0] > -86.5 && b[1] > 7.9;
        });
        const bbi = ajustarCaja(cajaMerc(dentro.length ? dentro : cantonesTodos.features), aIns);
        const pxi = proyector(bbi, UV, Hi);
        let dPais = '';
        (dentro.length ? dentro : cantonesTodos.features).forEach((f) => {
          dPais += dSuaveDe(partesDe(f.geometry).anillos, pxi, true, 1);
        });
        ins.insertAdjacentHTML('afterbegin',
          `<svg class="lam-svg" viewBox="0 0 ${UV} ${Hi.toFixed(2)}" preserveAspectRatio="none" ` +
          `xmlns="http://www.w3.org/2000/svg"><path d="${dPais}" fill="#ededed" stroke="#c4c4c4" ` +
          `stroke-width="0.3" vector-effect="non-scaling-stroke"/><path d="${dSuaveDe(partesCanton.anillos, pxi, true, 1)}" ` +
          `fill="${eC.color}" stroke="${eC.color}" stroke-width="0.5" vector-effect="non-scaling-stroke"/></svg>`);
      }
      } catch (e) {
        console.error(`[lámina] ${nombreMapa(m)} (${codigoOficial(m) || codigoApoyo(m) || m.id}): fallo al armar —`, e);
      }
    }

    /* Revisión normativa de la tanda, una sola vez y solo en pantalla: si la hoja elegida
       está por debajo del mínimo del MAPRIOT, o si la escala salió más gruesa de 1:25.000,
       el atlas se arma igual (puede ser un borrador a propósito) pero se dice claramente,
       porque son las dos cosas que el INVU devuelve. */
    const avisos = [];
    const pa = papelActual();
    if (PAPELES[pa.nombre] && PAPELES[pa.nombre].minimo_invu === false) {
      avisos.push(`La hoja ${pa.nombre} está por debajo del mínimo que pide el MAPRIOT ` +
        `(Tabloide, 43,2 × 27,9 cm). Sirve de borrador, no para entregar al INVU.`);
    }
    if (escalaMasGruesa > ESCALA_MAX_INVU) {
      avisos.push(`La lámina más gruesa quedó a 1:${milesCon(escalaMasGruesa)}. El MAPRIOT ` +
        `recomienda 1:10.000 en zonas urbanas y 1:25.000 para el cantón completo; el DE 44710 ` +
        `solo admite 1:50.000 en sectores rurales extensos y justificándolo. Con una hoja más ` +
        `grande (Tabloide, A3 o A2) la misma lámina baja de escala.`);
    }
    if (avisos.length) avisar(avisos.join(' '));
  }

  /* ---------- pestaña de estructura cartográfica ----------
     El atlas no es solo un visor: acá se ve toda la obra cartográfica de un vistazo —cada
     mapa que pide la normativa, qué capas necesita, de dónde sale cada una y si está— y se
     genera el que se quiera en el momento, con las capas que ese mapa necesite. */

  // Estado de un insumo: si existe como capa, de dónde viene y si se puede dibujar.
  function estadoInsumo(nombre) {
    const c = capaPorNombre[nombre];
    if (!c) return { nivel: 'falta', origen: 'no identificada' };
    const a = String(archivoDeCapa(c) || '');
    // Las calculadas no se descargan: se derivan acá mismo de otra fuente.
    if (c.calculada) return { nivel: c.estado === 'disponible' ? 'ok' : 'parcial', origen: c.fuente || 'calculada' };
    if (!a) return { nivel: 'falta', origen: c.fuente || 'sin fuente' };
    if (a.startsWith('api:')) return { nivel: 'parcial', origen: 'consulta por plano' };
    if (a.includes('planoexactocr.com/data/')) return { nivel: 'ok', origen: 'PlanoExacto', propio: true };
    if (c.estado && c.estado !== 'disponible') return { nivel: 'parcial', origen: c.fuente || 'servicio nacional' };
    return { nivel: 'ok', origen: c.fuente || 'servicio nacional' };
  }

  // Icono SVG representativo de cada capa, para reconocerla de un vistazo.
  // Son SVG inline monocloro, estilo cartográfico limpio — como en remates.planoexactocr.
  const _s = (d, color = 'currentColor') =>
    `<svg viewBox="0 0 16 16" fill="none" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" class="ic">${d}</svg>`;
  const _sf = (d, color = 'currentColor') =>
    `<svg viewBox="0 0 16 16" fill="${color}" class="ic">${d}</svg>`;
  const IC = {
    limite:    _s('<rect x="2" y="2" width="12" height="12" rx="1.5" stroke-dasharray="2 2"/>'),
    curva:     _s('<path d="M2 12c2-4 4-8 6-8s4 3 6 4"/>'),
    agua:      _s('<path d="M8 2c-2 3-4 5-4 7a4 4 0 008 0c0-2-2-4-4-7z"/>', '#58a6ff'),
    rio:       _s('<path d="M4 2c2 2 0 5 2 7s0 5 2 5"/><path d="M8 2c2 2 0 5 2 7s0 5 2 5"/>', '#58a6ff'),
    via:       _s('<path d="M2 14L14 2"/><circle cx="4" cy="12" r="1.2"/><circle cx="12" cy="4" r="1.2"/>'),
    edif:      _s('<rect x="3" y="6" width="10" height="8" rx="1"/><path d="M3 6l5-4 5 4"/>'),
    bosque:    _sf('<path d="M8 1L4 6h2L3 11h3v3h4v-3h3l-3-5h2z"/>', '#3fb950'),
    area:      _s('<circle cx="8" cy="8" r="5.5" stroke-dasharray="3 2"/><path d="M6 8l1.5 2 3-4"/>', '#3fb950'),
    mar:       _s('<path d="M2 7c1.5-1.5 3-1.5 4 0s3 1.5 4 0 3-1.5 4 0"/><path d="M2 11c1.5-1.5 3-1.5 4 0s3 1.5 4 0 3-1.5 4 0"/>', '#58a6ff'),
    geo:       _s('<path d="M3 13l3-5 2 3 2-6 3 8"/>'),
    suelo:     _s('<rect x="2" y="2" width="12" height="12" rx="2"/><path d="M2 7h12"/><path d="M2 11h12"/>'),
    rayo:      _s('<path d="M9 2L5 9h3l-1 5 5-7H9z"/>', '#e3b341'),
    torre:     _s('<path d="M8 1v3M4 14l4-10 4 10M6 10h4M5 12.5h6"/>', '#d6604d'),
    salud:     _s('<path d="M6 3h4v4h3v4h-3v4H6v-4H3V7h3z"/>', '#f85149'),
    urbano:    _s('<rect x="1" y="8" width="4" height="6"/><rect x="6" y="4" width="4" height="10"/><rect x="11" y="6" width="4" height="8"/>'),
    cultivo:   _s('<path d="M8 14V5"/><path d="M5 7c0-3 3-5 3-5s3 2 3 5"/>'),
    peligro:   _s('<path d="M8 2L1.5 13h13z"/><path d="M8 7v3"/><circle cx="8" cy="12" r=".7" fill="currentColor"/>','#e3b341'),
    falla:     _s('<path d="M3 3l4 5-4 5"/><path d="M13 3l-4 5 4 5"/>'),
    inunda:    _s('<path d="M2 6c1.5-1.5 3-1.5 4 0s3 1.5 4 0 3-1.5 4 0"/><path d="M4 10l1 4h6l1-4"/>', '#58a6ff'),
    arq:       _sf('<path d="M4 3h8l-1 2H5zM3 6h10v1H3zM4 8h2v5H4zM10 8h2v5h-2zM3 13h10v1H3z"/>'),
    puente:    _s('<path d="M1 6h14"/><path d="M3 6v5a5 5 0 005 0V6"/><path d="M8 6v5a5 5 0 005 0V6"/>'),
    bus:       _s('<rect x="3" y="2" width="10" height="11" rx="2"/><path d="M3 9h10"/><circle cx="5.5" cy="14" r="1"/><circle cx="10.5" cy="14" r="1"/>'),
    tren:      _s('<rect x="4" y="2" width="8" height="9" rx="2"/><path d="M4 7h8"/><circle cx="6" cy="13" r="1"/><circle cx="10" cy="13" r="1"/><path d="M5 14l-1 1"/><path d="M11 14l1 1"/>'),
    avion:     _s('<path d="M8 1v14M4 6l4-2 4 2M5 12l3-1 3 1"/>'),
    pend:      _s('<path d="M2 14h12"/><path d="M2 14L14 4"/><path d="M6 14v-4"/><path d="M10 14v-8"/>'),
    pozo:      _s('<circle cx="8" cy="6" r="3"/><path d="M8 9v5"/><path d="M5 12h6"/>'),
    cuenca:    _s('<path d="M2 3c3 2 5 5 6 10"/><path d="M14 3c-3 2-5 5-6 10"/>'),
    escudo:    _s('<path d="M8 1C5 1 3 2 3 4v3c0 4 5 7 5 7s5-3 5-7V4c0-2-2-3-5-3z"/>'),
    restricc:  _s('<circle cx="8" cy="8" r="6"/><path d="M4 4l8 8"/>', '#f85149'),
    sol:       _s('<circle cx="8" cy="8" r="3"/><path d="M8 2v2M8 12v2M2 8h2M12 8h2M4 4l1.5 1.5M10.5 10.5L12 12M12 4l-1.5 1.5M5.5 10.5L4 12"/>'),
    catastro:  _s('<rect x="2" y="2" width="12" height="12"/><path d="M7 2v12"/><path d="M2 7h12"/>'),
    plan:      _s('<rect x="3" y="1" width="10" height="14" rx="1.5"/><path d="M6 5h4"/><path d="M6 8h4"/><path d="M6 11h3"/>'),
    estadist:  _s('<rect x="2" y="9" width="3" height="5"/><rect x="6.5" y="5" width="3" height="9"/><rect x="11" y="2" width="3" height="12"/>'),
    gente:     _s('<circle cx="8" cy="5" r="2.5"/><path d="M3 14c0-3 2.5-5 5-5s5 2 5 5"/>'),
    defecto:   _s('<circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="1" fill="currentColor"/>'),
    // ---- íconos para la pestaña de Datos INEC (mismo estilo sobrio de arriba) ----
    nino:      _s('<circle cx="8" cy="4.5" r="1.8"/><path d="M5 13.5c0-2.4 1.3-4 3-4s3 1.6 3 4"/>'),
    grad:      _s('<path d="M8 3L2 6l6 3 6-3-6-3z"/><path d="M4.5 7.5V11c0 1 1.5 2 3.5 2s3.5-1 3.5-2V7.5"/>'),
    mayor:     _s('<circle cx="8" cy="5" r="2.3"/><path d="M4 14c0-2.6 1.8-4.6 4-4.6s4 2 4 4.6"/><path d="M11.5 9.5l2 2.5"/>'),
    balanza:   _s('<path d="M8 2v11"/><path d="M3 5h10"/><path d="M3 5L1 9a2 2 0 004 0L3 5z"/><path d="M13 5l-2 4a2 2 0 004 0l-2-4z"/><path d="M5 14h6"/>'),
    lupa:      _s('<circle cx="7" cy="7" r="4.5"/><path d="M10.3 10.3L14 14"/>'),
    grafico:   _s('<path d="M2 13V3"/><path d="M2 13h12"/><path d="M4 11l3-4 2 2 4-5"/>'),
    carga:     _s('<path d="M14 8A6 6 0 1 1 8 2"/>'),
  };
  const ICONO_CAPA = {
    'Límites cantonales': IC.limite, 'Límites distritales': IC.limite,
    'Zona marítimo terrestre': IC.mar, 'Curvas de nivel 10m': IC.curva,
    'Red hídrica': IC.rio, 'Red vial cantonal': IC.via, 'Red vial nacional (MOPT)': IC.via,
    'Puentes': IC.puente, 'Vía férrea': IC.tren, 'Aeropuertos': IC.avion, 'Aeródromos': IC.avion,
    'Paradas de autobús': IC.bus,
    'Edificaciones': IC.edif, 'Infraestructura general': IC.edif,
    'Áreas silvestres protegidas': IC.area, 'Corredores biológicos': IC.bosque,
    'Patrimonio Natural del Estado': IC.bosque, 'Registro Nacional de Humedales': IC.agua,
    'Áreas de Conservación': IC.area, 'Cobertura MAF2020': IC.bosque, 'Cobertura forestal 2020': IC.bosque,
    'Zonas de vida': IC.bosque,
    'Uso urbano 1:5mil': IC.urbano, 'Cultivos 1:5mil': IC.cultivo,
    'Grado de urbanización por UGM (DEGURBA)': IC.urbano,
    'Densidad de viviendas — cuadrícula 500 m': IC.estadist, 'Densidad de viviendas — cuadrícula 1 km': IC.estadist,
    'Coronas de deslizamientos': IC.peligro, 'Deslizamientos': IC.peligro,
    'Fallas del cuaternario': IC.falla, 'Áreas con potencial a inundación': IC.inunda,
    'Inundaciones LiDAR (ZMT)': IC.inunda,
    'Geología': IC.geo, 'Geología general (Dirección de Agua)': IC.geo,
    'Capacidad de uso de la tierra': IC.suelo, 'Suelos de Costa Rica (tipo y orden)': IC.suelo,
    'Red eléctrica': IC.rayo, 'Postes del tendido eléctrico': IC.rayo,
    'Cobertura del tendido eléctrico (100 m)': IC.rayo,
    'Cobertura del tendido eléctrico (40 m)': IC.rayo,
    'Radiobases (torres de telecomunicaciones)': IC.torre,
    'ASADAS y abastecimiento de agua': IC.agua, 'Tomas de agua registradas': IC.agua,
    'Cobertura implícita de agua (concesiones)': IC.agua,
    'Organismos comunitarios de agua (OCAS)': IC.agua,
    'Sedes de salud': IC.salud, 'Centros de salud (INEC)': IC.salud,
    'Centros educativos públicos': IC.grad,
    'Densidad de población por distrito': IC.gente,
    'Crecimiento de población por distrito': IC.estadist,
    'Pobreza y vulnerabilidad social (NBI) por distrito': IC.balanza,
    'Déficit habitacional cualitativo por distrito': IC.edif,
    'Asentamientos informales': IC.urbano,
    'Sitios arqueológicos registrados': IC.arq,
    'Siniestralidad vial 2021–2025': IC.peligro, 'Estaciones de conteo vehicular (TPD)': IC.via,
    'Inventario de puentes (Red Vial Nacional)': IC.puente,
    'Superficies limitadoras de obstáculos (aviación)': IC.avion,
    'Rutas de autobús': IC.bus, 'Recorrido del tren': IC.tren,
    'Pendientes (5 clases IFA)': IC.pend,
    'Pozos de monitoreo de aguas subterráneas': IC.pozo, 'Concesiones de agua (técnico)': IC.agua,
    'Zonas de protección de captaciones': IC.escudo, 'Acuífero Barva (SENARA)': IC.agua,
    'Obras en cauce': IC.rio, 'Cuencas hidrográficas': IC.cuenca, 'Unidades hidrológicas': IC.cuenca,
    'Zona de restricción absoluta (SENARA)': IC.restricc, 'Zona de restricción con estudio (SENARA)': IC.peligro,
    'Amenaza por eventos secos (IMN)': IC.sol,
    'DEM del IGN': IC.pend, 'Catastro (plano y finca)': IC.catastro,
    'Estado del plan regulador por cantón': IC.plan,
    'Unidades Geoestadísticas Mínimas (UGM) 2025': IC.estadist,
    'Estimaciones 2022 por distrito (con geometría)': IC.gente,
  };
  function iconoCapa(nombre) { return ICONO_CAPA[nombre] || IC.defecto; }

  // Insumos de un mapa del catálogo, con el estado de cada capa.
  function insumosHTML(m, vistas, cuenta) {
    if (!m || !m.insumos || !m.insumos.length) {
      return m && m.solo_pdf
        ? '<div class="est-calc">Se calcula sumando los sub-mapas de este eje.</div>'
        : '<div class="est-calc">Sin insumos definidos todavía.</div>';
    }
    return '<div class="est-insumos">' + m.insumos.map((n) => {
      const e = estadoInsumo(n);
      if (!vistas.has(n)) {
        vistas.add(n);
        if (e.propio) cuenta.propias++; else if (e.nivel === 'ok') cuenta.nacionales++;
      }
      // 2026-12-02: tanto el nombre de la capa como el "origen" (ahora que algunas fuentes
      // son una cita completa, no solo "SNIT") pueden ser largos — con title+ellipsis en
      // vez de dejarlos correr, la fila no se desarma ni le cambia la forma a la tabla.
      return `<div class="est-ins"><span class="punto ${e.nivel}"></span>` +
             `<span class="icono-capa">${iconoCapa(n)}</span>` +
             `<span class="est-ins-nom" title="${esc(n)}">${n}</span>` +
             `<span class="origen${e.propio ? ' propio' : ''}" title="${esc(e.origen)}">${e.origen}</span></div>`;
    }).join('') + '</div>';
  }

  // Botones de un mapa que el atlas sí puede componer: PDF (impresión) y PNG (imagen).
  function accionesHTML(id, estado) {
    if (!id || estado === 'pendiente') return '';
    return `<div class="fila-exp">` +
      `<button data-descargar="${id}" title="Compone este mapa y abre el diálogo de impresión (PDF)">📄 PDF</button>` +
      `<button data-descargar-png="${id}" title="Compone este mapa y lo descarga como imagen PNG">🖼️ PNG</button>` +
      `</div>`;
  }

  /* Vista principal: el índice maestro del Plan Regulador, con los códigos M que comparten
     el atlas y el calibrador. Cada fila dice quién resuelve ese mapa —el atlas, el
     calibrador, o el equipo consultor a mano— y, cuando lo resuelve el atlas, en qué estado
     está y con qué capas. */
  function construirIndiceMaestro() {
    const cuenta = { propias: 0, nacionales: 0 };
    const vistas = new Set();
    let listos = 0, parciales = 0, porDatos = 0;
    let conAtlas = 0, deCalibrador = 0, deEquipo = 0;

    const porComponente = {};
    estructura.mapas.forEach((mp) => {
      (porComponente[mp.componente] = porComponente[mp.componente] || []).push(mp);
    });
    const nombreComp = {};
    estructura.componentes.forEach((c) => { nombreComp[c.codigo] = c.nombre; });

    let h = '';
    let numEje = 0;
    estructura.bloques.forEach((blo) => {
      const comps = estructura.componentes.filter((c) => c.bloque === blo.codigo
        && (porComponente[c.codigo] || []).length);
      if (!comps.length) return;
      const etapa = (estructura.etapas.find((e) => e.numero === blo.etapa) || {}).nombre || '';
      // El primer bloque arranca abierto (para que no se vea una pantalla vacía al entrar);
      // el resto se pliega hasta que el usuario lo abra o un filtro lo necesite.
      const abierto = numEje === 0;
      numEje++;

      // Láminas de este bloque que el atlas ya puede componer (mismo criterio que
      // accionesHTML por mapa): con atlas_id y que sePuedeImprimir acepte. Un mismo
      // atlas_id puede repetirse en varios mapas del índice (p. ej. "servicios" en
      // M2.2.08-10), por eso se deduplica con un Set antes de armar el botón.
      const idsBloque = [...new Set(
        estructura.mapas.filter((mp) => mp.bloque === blo.codigo && mp.atlas).map((mp) => mp.atlas)
      )].filter((id) => { const m = defMapa(id); return m && sePuedeImprimir(m); });
      const nombreBloque = esc(`Bloque ${blo.codigo} · ${blo.nombre}`);
      const accionesBloque = idsBloque.length
        ? `<div class="est-bloque-acc">` +
          `<button data-bloque-pdf="1" data-ids="${idsBloque.join(',')}" data-nombre="${nombreBloque}" ` +
          `title="Compone las ${idsBloque.length} láminas de este bloque y abre el diálogo de impresión (PDF)">` +
          `📄 PDF del bloque (${idsBloque.length})</button>` +
          `<button class="sec" data-bloque-png="1" data-ids="${idsBloque.join(',')}" data-nombre="${nombreBloque}" ` +
          `title="Compone las ${idsBloque.length} láminas de este bloque y las descarga en un .zip (PNG)">` +
          `🖼️ PNG del bloque</button></div>`
        : '';

      h += `<div class="est-eje${abierto ? ' abierto' : ''}"><h3><span class="chev">▶</span><span>${blo.icono}</span> Bloque ${blo.codigo} · ${blo.nombre}` +
           `<span class="badge etapa">Etapa ${blo.etapa}: ${etapa}</span></h3>` +
           `<div class="est-eje-cuerpo"><p class="desc">${blo.descripcion}</p>${accionesBloque}`;

      comps.forEach((c) => {
        const lista = porComponente[c.codigo];
        h += `<div class="est-comp"><h4>${c.codigo} · ${nombreComp[c.codigo]}</h4>` +
             '<table class="est-tabla"><thead><tr><th style="width:92px">Código</th>' +
             '<th style="width:46%">Mapa</th>' +
             '<th style="width:44%">Insumos y de dónde salen</th></tr></thead><tbody>';

        let subgrupoAnterior = null;
        lista.forEach((mp) => {
          // Subtítulo opcional dentro de un componente (p. ej. los tres grupos de
          // Geoaptitud: "Geodinámico externo", "Recurso hídrico", "Amenazas naturales").
          const subgrupo = SUBGRUPOS_MAPA[mp.codigo] || null;
          if (subgrupo !== subgrupoAnterior) {
            subgrupoAnterior = subgrupo;
            if (subgrupo) {
              h += `<tr class="est-subgrupo"><td colspan="3">${esc(subgrupo)}</td></tr>`;
            }
          }
          const m = mp.atlas ? defMapa(mp.atlas) : null;
          const estado = m ? m.estado : null;
          if (mp.resuelve === 'atlas') {
            if (estado === 'disponible') listos++;
            else if (estado === 'parcial') parciales++;
            else porDatos++;
          }
          if (mp.atlas) conAtlas++;
          if (mp.resuelve === 'calibrador') deCalibrador++;
          else if (mp.resuelve === 'equipo') deEquipo++;

          const quien = mp.resuelve === 'atlas'
            ? (mp.atlas ? '<span class="badge quien atlas">atlas</span>'
                        : '<span class="badge quien espera">atlas, falta armarlo</span>')
            : mp.resuelve === 'calibrador'
              ? '<span class="badge quien calib">calibrador</span>'
              : '<span class="badge quien equipo">equipo</span>';

          const marcas = (mp.guia_invu ? '<span class="badge guia">Guía INVU</span>' : '')
            + (mp.condicion ? `<span class="badge cond">${mp.condicion}</span>` : '')
            + (mp.sintesis ? '<span class="badge sint">síntesis</span>' : '')
            + (estado ? `<span class="badge ${estado}">${estado}</span>` : '');

          // `data-mapa` y `data-situacion` permiten llegar directo desde el calibrador y
          // filtrar la lista por lo que ya sale y lo que falta.
          const situacion = mp.resuelve !== 'atlas' ? 'otro'
            : estado === 'disponible' ? 'listo' : estado === 'parcial' ? 'parcial' : 'falta';
          h += `<tr${mp.atlas ? ` data-mapa="${mp.atlas}"` : ''} data-situacion="${situacion}">` +
               `<td class="est-cod">${mp.codigo}${accionesHTML(mp.atlas, estado)}</td>` +
               // Antes se mostraban `m.descripcion` (mapas_oficiales.json, cara al usuario
               // del atlas) Y `mp.observacion` (estructura_pr.json, nota metodológica del
               // índice maestro) una debajo de la otra. Casi siempre dicen lo mismo con
               // palabras distintas porque las escribí por separado para cada archivo, y
               // juntas alargaban la fila y le rompían la forma a la tabla. Se deja una
               // sola: la observación (más específica al propósito de esta tabla) si existe,
               // si no la descripción.
               `<td><div class="est-nom">${mp.nombre} ${quien} ${marcas}</div>` +
               `${mp.observacion ? `<div class="est-obs">${mp.observacion}</div>`
                 : m && m.descripcion ? `<div class="est-desc">${m.descripcion}</div>` : ''}` +
               `${m && m.faltante ? `<div class="est-falta">Falta: ${m.faltante}</div>` : ''}</td>` +
               `<td>${mp.resuelve === 'atlas' ? insumosHTML(m, vistas, cuenta)
                 : '<div class="est-calc">Lo resuelve ' +
                   (mp.resuelve === 'calibrador' ? 'el calibrador' : 'el equipo consultor') +
                   '.</div>'}</td></tr>`;
        });
        h += '</tbody></table></div>';
      });
      h += '</div></div>';
    });

    /* Los tres primeros chips filtran la lista. Repasar 87 mapas de corrido no se puede;
       lo útil es poder quedarse solo con los que faltan y trabajar sobre esos. */
    $('estResumen').innerHTML =
      `<span class="est-chip"><b>${estructura.mapas.length}</b> mapas en la obra</span>` +
      `<span class="est-chip"><b>${conAtlas}</b> con lámina en el atlas</span>` +
      `<span class="est-chip filtro" data-filtro="listo"><b>${listos}</b> ya salen</span>` +
      `<span class="est-chip filtro" data-filtro="parcial"><b>${parciales}</b> a medias</span>` +
      `<span class="est-chip filtro" data-filtro="falta"><b>${porDatos}</b> les falta un insumo</span>` +
      `<span class="est-chip"><b>${deCalibrador}</b> los resuelve el calibrador</span>` +
      `<span class="est-chip"><b>${deEquipo}</b> el equipo consultor</span>` +
      `<span class="est-chip"><b>${cuenta.propias}</b> capas propias de PlanoExacto</span>` +
      `<span class="est-chip"><b>${cuenta.nacionales}</b> capas de servicios nacionales</span>`;
    return h;
  }

  // Respaldo: si no se pudo leer la estructura compartida, se muestra el catálogo del atlas.
  function construirCatalogoPropio() {
    const cuenta = { propias: 0, nacionales: 0 };
    const vistas = new Set();
    let listos = 0, parciales = 0, pendientes = 0, totalMapas = 0;

    let h = '';
    let numEje = 0;
    catalogo.instituciones.forEach((inst) => {
      const abierto = numEje === 0;
      numEje++;
      h += `<div class="est-eje${abierto ? ' abierto' : ''}"><h3><span class="chev">▶</span><span>${inst.icono || '🗺'}</span> ${inst.nombre}` +
           `${inst.solo_pdf ? ' <span class="badge pdf">solo PDF</span>' : ''}</h3>` +
           `<div class="est-eje-cuerpo"><p class="desc">${inst.descripcion}</p>` +
           '<table class="est-tabla"><thead><tr><th style="width:92px">#</th>' +
           '<th style="width:46%">Mapa</th>' +
           '<th style="width:44%">Insumos y de dónde salen</th></tr></thead><tbody>';
      inst.mapas.forEach((raw) => {
        const m = Object.assign({ institucion: inst.nombre, solo_pdf: !!inst.solo_pdf }, raw);
        totalMapas++;
        if (m.estado === 'disponible') listos++;
        else if (m.estado === 'parcial') parciales++;
        else pendientes++;

        h += `<tr><td class="est-num">${esc(codigoDe(m) || m.numero || '')}${accionesHTML(m.id, m.estado)}</td>` +
             `<td><div class="est-nom">${esc(nombreMapa(m))} <span class="badge ${m.estado}">${m.estado}</span></div>` +
             `<div class="est-desc">${m.descripcion}</div>` +
             `${m.faltante ? `<div class="est-falta">Falta: ${m.faltante}</div>` : ''}</td>` +
             `<td>${insumosHTML(m, vistas, cuenta)}</td></tr>`;
      });
      h += '</tbody></table></div></div>';
    });

    $('estResumen').innerHTML =
      `<span class="est-chip"><b>${totalMapas}</b> mapas en la obra</span>` +
      `<span class="est-chip"><b>${listos}</b> listos</span>` +
      `<span class="est-chip"><b>${parciales}</b> parciales</span>` +
      `<span class="est-chip"><b>${pendientes}</b> por datos</span>` +
      `<span class="est-chip"><b>${cuenta.propias}</b> capas propias de PlanoExacto</span>` +
      `<span class="est-chip"><b>${cuenta.nacionales}</b> capas de servicios nacionales</span>`;
    return h;
  }

  function construirEstructura() {
    const cuerpo = $('estCuerpo');
    const hayEstructura = estructura && Array.isArray(estructura.mapas) && estructura.mapas.length;
    const h = hayEstructura ? construirIndiceMaestro() : construirCatalogoPropio();

    const avisos = (cantonSel ? '' :
      '<div class="est-aviso">Elegí un cantón en el panel de la izquierda para poder descargar mapas. ' +
      'La estructura se puede revisar sin cantón.</div>')
      + (hayEstructura ? '' :
      '<div class="est-aviso">No se pudo leer la estructura compartida del Plan Regulador, ' +
      'así que se muestra el catálogo propio del atlas. Los códigos de mapa pueden no ' +
      'coincidir con los del calibrador.</div>');

    cuerpo.innerHTML = avisos + h;

    cuerpo.querySelectorAll('[data-descargar]').forEach((b) => {
      b.addEventListener('click', () => descargarMapa(b.dataset.descargar));
    });
    cuerpo.querySelectorAll('[data-descargar-png]').forEach((b) => {
      b.addEventListener('click', () => descargarMapaPNG(b.dataset.descargarPng));
    });
    cuerpo.querySelectorAll('[data-bloque-pdf]').forEach((b) => {
      b.addEventListener('click', () => exportarBloque(b.dataset.ids.split(','), b.dataset.nombre, 'pdf', b));
    });
    cuerpo.querySelectorAll('[data-bloque-png]').forEach((b) => {
      b.addEventListener('click', () => exportarBloque(b.dataset.ids.split(','), b.dataset.nombre, 'png', b));
    });

    // Cada bloque/categoría se pliega o despliega al tocar su título (igual que los grupos
    // del panel izquierdo). Así el índice maestro no sale entero de una pasada.
    cuerpo.querySelectorAll('.est-eje > h3').forEach((cab) => {
      cab.addEventListener('click', () => cab.parentElement.classList.toggle('abierto'));
    });

    /* Filtro por situación: al tocar un chip la lista se queda solo con esos mapas, y las
       tablas y componentes que quedan vacíos se esconden para no dejar títulos huérfanos.
       Los bloques con resultados se despliegan solos (si venían plegados, no se verían).
       Tocar el chip otra vez vuelve a mostrar todo (el plegado no se toca al soltar el filtro). */
    $('estResumen').querySelectorAll('.est-chip.filtro').forEach((chip) => {
      chip.addEventListener('click', () => {
        const quiero = chip.classList.contains('activo') ? null : chip.dataset.filtro;
        $('estResumen').querySelectorAll('.est-chip.filtro')
          .forEach((c) => c.classList.toggle('activo', c.dataset.filtro === quiero));
        cuerpo.querySelectorAll('tr[data-situacion]').forEach((fila) => {
          fila.hidden = !!quiero && fila.dataset.situacion !== quiero;
        });
        cuerpo.querySelectorAll('.est-comp').forEach((comp) => {
          comp.hidden = !comp.querySelector('tr[data-situacion]:not([hidden])');
        });
        cuerpo.querySelectorAll('.est-eje').forEach((eje) => {
          const conResultados = !!eje.querySelector('.est-comp:not([hidden])');
          eje.hidden = !conResultados;
          if (quiero && conResultados) eje.classList.add('abierto');
        });
      });
    });
  }

  // Panel de progreso mientras se compone un mapa.
  function mostrarProgreso(titulo) {
    let panel = $('progresoMapa');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'progresoMapa';
      panel.innerHTML = '<div class="prog-caja"><div class="prog-titulo"></div>' +
        '<div class="prog-pasos"></div><div class="prog-barra"><div class="prog-relleno"></div></div></div>';
      document.body.appendChild(panel);
    }
    panel.hidden = false;
    panel.querySelector('.prog-titulo').textContent = titulo;
    panel.querySelector('.prog-pasos').innerHTML = '';
    panel.querySelector('.prog-relleno').style.width = '0%';
    return {
      paso(texto, icono) {
        const p = document.createElement('div');
        p.className = 'prog-paso';
        p.innerHTML = `<span class="prog-ico">${icono || '⏳'}</span> ${texto}`;
        panel.querySelector('.prog-pasos').appendChild(p);
        // Auto-scroll al último paso.
        const cont = panel.querySelector('.prog-pasos');
        cont.scrollTop = cont.scrollHeight;
      },
      porcentaje(pct) {
        panel.querySelector('.prog-relleno').style.width = pct + '%';
      },
      cerrar() { panel.hidden = true; }
    };
  }

  // Genera un solo mapa, en el momento, con las capas que ese mapa necesita.
  async function descargarMapa(id) {
    if (!cantonSel) { avisar('Elegí primero un cantón en el panel de la izquierda.'); return; }
    const m = defMapa(id);
    if (!m) return;
    const canton = $('selCanton').value;
    const papel = papelActual().nombre;
    const nomOf = nombreMapa(m);
    const nom = /^mapa/i.test(nomOf) ? nomOf : 'Mapa ' + nomOf;
    document.title = `${codigoDe(m) ? codigoDe(m) + '. ' : ''}${nom} ${canton} ${papel}`;
    const prog = mostrarProgreso(`Componiendo: ${nomOf}`);
    prog.paso('Preparando la lámina…', '📐');
    prog.porcentaje(5);
    await new Promise(r => setTimeout(r, 80)); // para que se pinte el panel
    await construirLaminas([id], prog);
    prog.porcentaje(100);
    prog.paso('¡Listo! Abriendo impresión…', '✅');
    await new Promise(r => setTimeout(r, 400));
    prog.cerrar();
    window.print();
  }

  // El Visor es solo para ver: un botón imprime exactamente la combinación de capas que
  // está prendida en pantalla ahora mismo (capas base + el mapa que se esté viendo, si hay uno).
  async function imprimirVisorActual() {
    if (!cantonSel) { avisar('Elegí un cantón primero.'); return; }
    const nombres = Array.from(capasVisibles());
    if (!nombres.length) { avisar('Prendé al menos una capa base para poder imprimir.'); return; }
    const base = mapaVisto && defMapa(mapaVisto);
    const mapaAdHoc = {
      id: '__visor_actual__',
      nombre: base ? base.nombre : 'Vista actual',
      numero: base ? base.numero : '',
      institucion: base ? base.institucion : 'Combinación de capas del visor',
      insumos: nombres,
    };
    const canton = $('selCanton').value;
    const papel = papelActual().nombre;
    document.title = `${mapaAdHoc.nombre} ${canton} ${papel}`;
    const prog = mostrarProgreso(`Componiendo: ${mapaAdHoc.nombre}`);
    prog.paso('Preparando la lámina…', '📐');
    prog.porcentaje(5);
    await new Promise(r => setTimeout(r, 80));
    await construirLaminas(null, prog, [mapaAdHoc]);
    prog.porcentaje(100);
    prog.paso('¡Listo! Abriendo impresión…', '✅');
    await new Promise(r => setTimeout(r, 400));
    prog.cerrar();
    window.print();
  }

  /* Compone e imprime/exporta de una sola vez TODAS las láminas de un bloque del índice
     maestro (p. ej. "Bloque 1 · Variable ambiental"), en vez de mapa por mapa. Mismo
     mecanismo que los botones "Atlas completo" (construirLaminas acepta una lista acotada
     de ids con el parámetro `soloEstos`), solo que acá la lista viene de un bloque en vez
     de "todo lo imprimible". */
  async function exportarBloque(ids, nombreBloque, formato, boton) {
    if (!cantonSel) { avisar('Elegí un cantón primero.'); return; }
    if (!ids.length) { avisar('Este bloque no tiene láminas disponibles todavía.'); return; }
    const canton = $('selCanton').value;
    const papel = papelActual().nombre;
    const n = ids.length;
    if (boton) boton.disabled = true;
    try {
      if (formato === 'pdf') {
        document.title = `${nombreBloque} ${canton} ${papel}`;
        const prog = mostrarProgreso(`Componiendo ${nombreBloque}`);
        prog.paso(`Armando ${n} lámina${n > 1 ? 's' : ''} para ${canton}…`, '📚');
        prog.porcentaje(5);
        await respirar();
        await construirLaminas(ids, prog);
        prog.porcentaje(100);
        prog.paso('¡Listo! Abriendo impresión…', '✅');
        await new Promise((r) => setTimeout(r, 400));
        prog.cerrar();
        window.print();
      } else {
        const nombreArchivo = nombreArchivoLamina('', nombreBloque, canton, identificadorCanton());
        const prog = mostrarProgreso(`${nombreBloque} en PNG · ${n} lámina${n > 1 ? 's' : ''} · ${papel}`);
        prog.paso(`Armando ${n} lámina${n > 1 ? 's' : ''} para ${canton}…`, '📚');
        await respirar();
        await construirLaminas(ids, prog);
        // true = empaqueta en .zip apenas haya más de una lámina (el mismo criterio que usa
        // el atlas completo); con una sola lámina sale como PNG suelto.
        await capturarLaminasPNG(nombreArchivo, prog, n > 1);
      }
    } finally {
      if (boton) boton.disabled = false;
    }
  }

  // ---------- exportación PNG (dibujada por el propio navegador) ----------

  /* El PDF sale bien porque lo dibuja el navegador con su propio motor (window.print()).
     El PNG se hacía con html2canvas, una librería que "relee" el HTML y lo vuelve a pintar
     a mano: con el cajetín se defiende, pero con el mapa SVG se pierde — apelotona las capas
     de muchos polígonos chiquitos y le desacomoda la página a la lámina.

     Así que el PNG ahora sale del mismo motor que el PDF: se mete la lámina entera —HTML,
     CSS y SVG— adentro de un <foreignObject> de un SVG y se le pide al navegador que la
     dibuje como imagen. Lo que queda en el PNG es exactamente lo que dibujaría al imprimir,
     nada más que en mapa de bits. */

  // base64 de un texto largo. btoa() solo entiende "bytes sueltos" (no acentos ni emojis),
  // y pasarle de un saque un texto de varios megas revienta la pila: se hace por tandas.
  function aBase64(texto) {
    const bytes = new TextEncoder().encode(texto);
    let bin = '';
    const paso = 0x8000;
    for (let i = 0; i < bytes.length; i += paso) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + paso));
    }
    return btoa(bin);
  }

  function cargarImagen(src) {
    return new Promise((ok, ko) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = () => ko(new Error('el navegador no pudo dibujar la lámina'));
      img.src = src;
    });
  }

  /* Le devuelve el turno al navegador para que alcance a repintar la pantalla. Sin esto, los
     pasos del panel de progreso se "acumulan" y recién aparecen todos juntos al final: el
     JavaScript ocupa el único hilo que también dibuja la pantalla, así que mientras arma una
     lámina pesada la página se ve congelada aunque esté trabajando. */
  function respirar(ms) {
    return new Promise((r) => requestAnimationFrame(() => setTimeout(r, ms || 0)));
  }

  /* Una imagen-SVG no puede salir a buscar archivos a la red: el escudo de la muni y el
     logo son <img src="..."> y, tal cual, saldrían en blanco. Se convierten a data: URI
     (el archivo incrustado en la propia dirección) antes de dibujar. */
  async function incrustarImagenes(clon) {
    for (const im of Array.from(clon.querySelectorAll('img'))) {
      const src = im.getAttribute('src') || '';
      if (!src || /^data:/i.test(src)) continue;
      try {
        const resp = await fetch(src, { cache: 'force-cache' });
        const blob = await resp.blob();
        im.setAttribute('src', await new Promise((ok, ko) => {
          const fr = new FileReader();
          fr.onload = () => ok(fr.result);
          fr.onerror = () => ko(new Error('imagen'));
          fr.readAsDataURL(blob);
        }));
      } catch (e) {
        im.removeAttribute('src'); // mejor un hueco que romper la lámina entera
      }
    }
  }

  // Dibuja una lámina completa en un <canvas>, con el motor del navegador.
  // `prog` es opcional: si viene, se van contando los pasos en pantalla, porque una lámina
  // grande tarda varios segundos y sin avisos parece que la página se trabó.
  async function laminaEnCanvas(lam, escala, prog) {
    const avance = (texto, icono) => { if (prog) prog.paso(texto, icono); };
    const r = lam.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width));
    const h = Math.max(1, Math.round(r.height));

    avance('Copiando la lámina…', '📐');
    await respirar();
    const clon = lam.cloneNode(true);
    clon.style.position = 'static';
    clon.style.left = '';
    clon.style.top = '';
    clon.style.margin = '0';

    avance('Incrustando escudo y logos…', '🛡️');
    await respirar();
    await incrustarImagenes(clon);

    // Todo el CSS de la página viaja adentro: dentro del SVG no hay hoja de estilos que valga.
    const css = Array.from(document.querySelectorAll('style'))
      .map((s) => s.textContent).join('\n');

    // Las medidas del papel (--pw, --ph, --k) viven en #laminas, el contenedor; como el clon
    // sale de ahí, hay que volver a ponérselas al envoltorio o la lámina saldría con el
    // tamaño y la tipografía por defecto.
    const cont = $('laminas');
    const vars = ['--pw', '--ph', '--k']
      .map((v) => `${v}:${cont.style.getPropertyValue(v)};`).join('');

    const envoltorio = document.createElement('div');
    envoltorio.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
    envoltorio.setAttribute('style', `${vars}width:${w}px;height:${h}px;background:#fff;`);
    const estilo = document.createElement('style');
    estilo.textContent = css;
    envoltorio.appendChild(estilo);
    envoltorio.appendChild(clon);

    avance('Empaquetando el mapa…', '📦');
    await respirar();
    const dentro = new XMLSerializer().serializeToString(envoltorio);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * escala}" ` +
      `height="${h * escala}" viewBox="0 0 ${w} ${h}">` +
      `<foreignObject x="0" y="0" width="${w}" height="${h}">${dentro}</foreignObject></svg>`;
    const pesoMB = svg.length / 1048576;
    avance(`Dibujando (${pesoMB.toFixed(1)} MB)… esto puede tardar`, '🖌️');
    await respirar(60);

    const img = await cargarImagen('data:image/svg+xml;charset=utf-8;base64,' + aBase64(svg));
    const canvas = document.createElement('canvas');
    canvas.width = w * escala;
    canvas.height = h * escala;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    /* Una lámina muy pesada (muchas capas nacionales juntas, como el Mapa base unificado)
       puede hacer que el navegador "decodifique" el SVG sin avisar ningún error pero sin
       dibujar nada adentro: el PNG sale en blanco y, como no hubo excepción, nadie se entera.
       Se revisa una muestra de píxeles después de dibujar; si todo salió blanco puro, se
       avisa en vez de dejar que se descargue una imagen vacía sin explicación. */
    let todoBlanco = false;
    try {
      const paso = 37; // número primo: evita caer siempre en el mismo patrón de píxeles
      const datos = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      todoBlanco = true;
      for (let p = 0; p < datos.length; p += 4 * paso) {
        if (datos[p] !== 255 || datos[p + 1] !== 255 || datos[p + 2] !== 255) {
          todoBlanco = false;
          break;
        }
      }
    } catch (e) { /* getImageData puede fallar por CORS; si pasa, no se puede revisar */ }
    if (todoBlanco) {
      throw new Error(
        'el mapa salió en blanco (probablemente por ser una lámina muy pesada para el ' +
        'navegador); probá exportar esta lámina en PDF, que sí soporta mapas grandes'
      );
    }

    avance('Guardando el PNG…', '💾');
    await respirar();
    return canvas;
  }

  // Dibuja todas las láminas del contenedor #laminas y las descarga como PNG.
  // `agrupar`: solo para el ATLAS completo. Con agrupar=true, las láminas se empaquetan en UN
  // solo .zip (carpeta con `nombreBase`), para no tirar decenas de PNG sueltos a Descargas;
  // dentro, cada una lleva su propio nombre (código + nombre del mapa, de `lam.dataset.archivo`).
  // Sin agrupar (un mapa suelto o la vista del visor), se descarga un PNG directo con el
  // nombre descriptivo completo (incluye el cantón), sin zip.
  // `progExistente`: si quien llama ya tiene un panel de progreso abierto, se sigue usando
  // ese mismo en vez de cerrarlo y abrir otro (así el usuario ve un hilo continuo de avisos
  // y nunca queda la pantalla muda mientras se arma una lámina pesada).
  async function capturarLaminasPNG(nombreBase, progExistente, agrupar) {
    const contenedor = $('laminas');
    const laminas = contenedor.querySelectorAll('.lamina');
    if (!laminas.length) { avisar('No hay láminas para exportar.'); return; }

    const ESCALA = 2; // resolución de salida (2x el tamaño de la lámina en pantalla)
    const total = laminas.length;
    const prog = progExistente ||
      mostrarProgreso(`Exportando ${total} lámina${total > 1 ? 's' : ''} a PNG`);

    // Solo el atlas completo se empaqueta en .zip (agrupar=true); un mapa suelto o la vista
    // del visor se descargan como un PNG directo, sin carpeta. Si el CDN de JSZip no cargó,
    // se cae al PNG suelto para no dejar al usuario sin nada.
    const zip = (agrupar && typeof JSZip !== 'undefined') ? new JSZip() : null;
    const carpeta = zip ? zip.folder(nombreBase) : null;
    const usados = new Set(); // por si dos láminas terminan con el mismo nombre de archivo

    for (let i = 0; i < total; i++) {
      prog.paso(total > 1 ? `Lámina ${i + 1} de ${total}` : 'Pasando el mapa a imagen', '🖼️');
      prog.porcentaje(Math.round(((i + 0.2) / total) * 100));
      await respirar();

      try {
        const canvas = await laminaEnCanvas(laminas[i], ESCALA, prog);
        if (carpeta) {
          // Dentro del zip: cada lámina con su nombre propio (código + nombre del mapa).
          let nombreLamina = laminas[i].dataset.archivo ||
            `${nombreBase}_${String(i + 1).padStart(2, '0')}`;
          if (usados.has(nombreLamina)) nombreLamina = `${nombreLamina} (${i + 1})`;
          usados.add(nombreLamina);
          const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
          carpeta.file(`${nombreLamina}.png`, blob);
        } else {
          // PNG suelto: el nombre descriptivo completo (con cantón); si por alguna razón hay
          // más de una lámina sin agrupar, se le agrega un sufijo numérico.
          const nombreLamina = `${nombreBase}${total > 1 ? '_' + String(i + 1).padStart(2, '0') : ''}`;
          const enlace = document.createElement('a');
          enlace.download = `${nombreLamina}.png`;
          enlace.href = canvas.toDataURL('image/png');
          document.body.appendChild(enlace);
          enlace.click();
          document.body.removeChild(enlace);
        }

        prog.porcentaje(Math.round(((i + 1) / total) * 100));
      } catch (err) {
        console.error('Error al dibujar la lámina', i, err);
        avisar(`No se pudo exportar la lámina ${i + 1}: ${err.message}`);
      }

      // Pequeña pausa entre láminas para no saturar el navegador (solo hace falta si cada
      // una dispara su propia descarga; empaquetando en el zip no hace falta esperar).
      if (!carpeta && i < total - 1) await new Promise(r => setTimeout(r, 600));
    }

    if (carpeta) {
      prog.paso('Empaquetando la carpeta (.zip)…', '🗜️');
      await respirar();
      const contenidoZip = await zip.generateAsync({ type: 'blob' }, (meta) => {
        prog.porcentaje(Math.round(meta.percent));
      });
      const enlace = document.createElement('a');
      enlace.download = `${nombreBase}.zip`;
      enlace.href = URL.createObjectURL(contenidoZip);
      document.body.appendChild(enlace);
      enlace.click();
      document.body.removeChild(enlace);
      setTimeout(() => URL.revokeObjectURL(enlace.href), 10000);
    }

    prog.paso('¡Listo!', '✅');
    await new Promise(r => setTimeout(r, 600));
    prog.cerrar();
    limpiarLaminas();
  }

  // PNG de un solo mapa (paralelo a descargarMapa que hace PDF)
  async function descargarMapaPNG(id) {
    if (!cantonSel) { avisar('Elegí primero un cantón en el panel de la izquierda.'); return; }
    const m = defMapa(id);
    if (!m) return;
    const canton = $('selCanton').value;
    const papel = papelActual().nombre;
    const nomOf = nombreMapa(m);
    const codigo = codigoOficial(m) || codigoApoyo(m) || '';
    const nombreArchivo = nombreArchivoLamina(codigo, nomOf, canton, identificadorCanton());

    const prog = mostrarProgreso(`Componiendo: ${nomOf}`);
    prog.paso('Preparando la lámina…', '📐');
    prog.porcentaje(5);
    await new Promise(r => setTimeout(r, 80));
    await construirLaminas([id], prog);
    prog.porcentaje(60);
    await capturarLaminasPNG(nombreArchivo, prog);
  }

  // Lo mismo que descargarMapaPNG, pero en silencio y para el calibrador de perillas: en vez
  // de bajar el archivo, arma la misma lámina y se la devuelve por postMessage a quien abrió
  // esta página (ver el bloque "llegar desde el calibrador", donde se llama con ?captura=1).
  async function capturarParaCalibrador(id) {
    try {
      if (!cantonSel) throw new Error('no se pudo elegir el cantón pedido');
      const m = defMapa(id);
      if (!m) throw new Error(`no existe el mapa "${id}" en el catálogo del atlas`);
      /* El calibrador arma su PDF con estas imágenes y las maqueta a una proporción fija, así
         que la hoja se fija acá en A2 —la que era el valor por defecto del atlas hasta que
         pasó a ser Tabloide (mínimo del MAPRIOT)—. Si no, al cambiar el default le cambiaría
         la proporción de todas las figuras a otro producto, sin avisarle. Si algún día el
         calibrador quiere Tabloide, que lo pida por la URL. */
      const selPapel = $('selPapel');
      const papelPrevio = selPapel ? selPapel.value : null;
      if (selPapel) { selPapel.value = 'A2'; aplicarPapel(); }
      try {
        await construirLaminas([id]);
      } finally {
        if (selPapel && papelPrevio !== null) { selPapel.value = papelPrevio; aplicarPapel(); }
      }
      const laminas = $('laminas').querySelectorAll('.lamina');
      if (!laminas.length) throw new Error('no se pudo armar la lámina de ese mapa');
      const canvas = await laminaEnCanvas(laminas[0], 2);
      const png = canvas.toDataURL('image/png');
      limpiarLaminas();
      window.parent.postMessage({ tipo: 'pe-mapa-png', ok: true, mapa: id, canton: $('selCanton').value, png }, destinoCaptura());
    } catch (e) {
      limpiarLaminas();
      window.parent.postMessage({ tipo: 'pe-mapa-png', ok: false, mapa: id, error: String((e && e.message) || e) }, destinoCaptura());
    }
  }

  // PNG de la vista actual del visor
  async function exportarVisorPNG() {
    if (!cantonSel) { avisar('Elegí un cantón primero.'); return; }
    const nombres = Array.from(capasVisibles());
    if (!nombres.length) { avisar('Prendé al menos una capa base para poder exportar.'); return; }
    const base = mapaVisto && defMapa(mapaVisto);
    const mapaAdHoc = {
      id: '__visor_actual__',
      nombre: base ? base.nombre : 'Vista actual',
      numero: base ? base.numero : '',
      institucion: base ? base.institucion : 'Combinación de capas del visor',
      insumos: nombres,
    };
    const canton = $('selCanton').value;
    const papel = papelActual().nombre;
    const nombreArchivo = nombreArchivoLamina('', mapaAdHoc.nombre, canton, identificadorCanton());

    const prog = mostrarProgreso(`Componiendo: ${mapaAdHoc.nombre}`);
    prog.paso('Preparando la lámina…', '📐');
    prog.porcentaje(5);
    await new Promise(r => setTimeout(r, 80));
    await construirLaminas(null, prog, [mapaAdHoc]);
    prog.porcentaje(60);
    await capturarLaminasPNG(nombreArchivo, prog);
  }

  // Cambio de pestaña. El mapa necesita que le avisen cuando vuelve a estar visible.
  function mostrarVista(cual) {
    $('map').hidden = cual !== 'visor';
    $('estructura').hidden = cual !== 'estructura';
    $('datosInec').hidden = cual !== 'datosInec';
    // El panel lateral (tablero) solo se muestra en el visor cartográfico.
    const esVisor = cual === 'visor';
    $('panel').hidden = !esVisor;
    $('app').style.gridTemplateColumns = esVisor ? '380px 1fr' : '1fr';
    // En celular el panel es una gaveta (ver CSS "@media (max-width: 780px)"): el botón que
    // la abre solo tiene sentido en el visor, y al salir de esa pestaña se cierra sola.
    $('btnPanelMovil').hidden = !esVisor;
    if (!esVisor) $('app').classList.remove('panel-movil-abierto');
    document.querySelectorAll('.pest').forEach((b) => b.classList.toggle('activa', b.dataset.vista === cual));
    if (cual === 'visor') setTimeout(() => map.invalidateSize(), 60);
    else if (cual === 'estructura') construirEstructura();
    else if (cual === 'datosInec') construirDatosInec();
    $('pestNota').textContent = cual === 'estructura'
      ? 'Los mapas se generan al momento, no están pre-hechos.' : '';
  }
  document.querySelectorAll('.pest').forEach((b) => {
    b.addEventListener('click', () => mostrarVista(b.dataset.vista));
  });

  function limpiarLaminas() { $('laminas').innerHTML = ''; }
  window.addEventListener('afterprint', limpiarLaminas);

  // ---------- datos INEC 2022 + CCSS serie + CCSS pirámides ----------
  // Las tres fuentes se piden siempre desde que carga la página (no esperan a que el usuario
  // abra la pestaña ni le dé clic a nada): así, cuando entra a "Datos INEC", ya están ahí o a
  // punto de llegar. Si la pestaña ya está abierta cuando una fuente termina de llegar, se
  // vuelve a construir la vista para que se complete sola, sin que el usuario tenga que hacer nada.
  let datosInec = null;
  let datosCCSS = null;
  let datosCCSSPir = null;     // pirámides completas por quinquenio (~1.6 MB)
  let datosCCSSPirError = false;
  const siInecVisible = () => { if ($('datosInec') && !$('datosInec').hidden) construirDatosInec(); };
  fetch('datos/inec_2022.json').then(r => r.json()).then(d => { datosInec = d; siInecVisible(); }).catch(() => {});

  // ---------- capas "distrital_inec": distritos + datos/inec_2022.json, unidos ----------
  // `c.campo` es la ruta dentro de cada registro distrital (p. ej. "territorio.densidad"), o
  // "_calc:<nombre>" para un valor derivado que no está directo en el JSON (ver CALC_DISTRITAL).
  // El resultado queda en la propiedad "valor" de cada feature —eso es lo que lee simbologia.json
  // en "rangos.campo"—, junto con "_distrito"/"_canton" para depurar si algo no calzó.
  const CALC_DISTRITAL = {
    // Déficit cualitativo de vivienda como % de las viviendas del distrito (no como conteo
    // bruto, que solo reflejaría el tamaño del distrito): deficit.deficit_cualitativo /
    // vivienda.viv_total * 100. Es déficit CUALITATIVO (vivienda que existe pero con carencias
    // de materiales/espacio/servicios) — no el déficit cuantitativo (unidades que faltan).
    deficit_pct: (r) => {
      const def = (r.deficit || {}).deficit_cualitativo;
      const viv = (r.vivienda || {}).viv_total;
      if (!Number.isFinite(def) || !Number.isFinite(viv) || viv <= 0) return null;
      return (def / viv) * 100;
    }
  };
  function valorDistrital(reg, campo) {
    if (!reg) return null;
    if (String(campo).startsWith('_calc:')) {
      const fn = CALC_DISTRITAL[campo.slice('_calc:'.length)];
      return fn ? fn(reg) : null;
    }
    return campo.split('.').reduce((o, k) => (o == null ? null : o[k]), reg);
  }
  // Especies amenazadas (M1.2.05, Bioaptitud): no existe en Costa Rica una capa oficial de
  // "hábitat" en polígono (ni SNIT ni SINAC la publican). Lo que sí hay, público y con CORS
  // abierto, son los registros puntuales de presencia de GBIF (que incluyen los de CRBio,
  // biodiversidad.go.cr, el nodo costarricense) filtrados por categoría de la Lista Roja
  // UICN (CR/EN/VU = en peligro crítico / en peligro / vulnerable). No es un mapa de hábitat:
  // es un indicio de dónde se ha registrado la especie, así que se rotula como tal.
  async function gbifAmenazadasFC() {
    if (!cantonSel) return null;
    const [lonMin, latMin, lonMax, latMax] = bboxDe(cantonSel);
    const poly = `POLYGON((${lonMin} ${latMin},${lonMax} ${latMin},${lonMax} ${latMax},` +
                 `${lonMin} ${latMax},${lonMin} ${latMin}))`;
    const base = 'https://api.gbif.org/v1/occurrence/search';
    const params = new URLSearchParams({
      country: 'CR', hasCoordinate: 'true', geometry: poly, limit: '300',
    });
    params.append('iucnRedListCategory', 'CR');
    params.append('iucnRedListCategory', 'EN');
    params.append('iucnRedListCategory', 'VU');
    let data;
    try {
      const r = await fetch(`${base}?${params.toString()}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      data = await r.json();
    } catch (e) {
      console.error('[gbif] no se pudo consultar especies amenazadas', e);
      return null;
    }
    const ETIQUETA_UICN = {
      CR: 'En peligro crítico (CR)', EN: 'En peligro (EN)', VU: 'Vulnerable (VU)',
    };
    const porEspecie = new Map(); // un punto por especie+sitio aprox., para no apelotonar
    (data.results || []).forEach((o) => {
      if (typeof o.decimalLatitude !== 'number' || typeof o.decimalLongitude !== 'number') return;
      const clave = `${o.speciesKey || o.species}|${o.decimalLatitude.toFixed(3)}|${o.decimalLongitude.toFixed(3)}`;
      if (porEspecie.has(clave)) return;
      porEspecie.set(clave, {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [o.decimalLongitude, o.decimalLatitude] },
        properties: {
          especie: o.species || o.scientificName || 'Sin determinar',
          nombre_comun: o.vernacularName || '',
          iucnRedListCategory: ETIQUETA_UICN[o.iucnRedListCategory] || o.iucnRedListCategory || '',
          anio: o.year || null,
          // GBIF ya trae el reino de cada registro (o.kingdom): sirve para distinguir fauna
          // de flora en el mapa sin tener que adivinarlo. Hongos/otros reinos quedan como
          // "animal" por defecto (círculo) en el dibujo, que es lo más parecido visualmente.
          reino: o.kingdom === 'Plantae' ? 'vegetal' : 'animal',
        },
      });
    });
    return { type: 'FeatureCollection', features: Array.from(porEspecie.values()) };
  }

  // Árboles endémicos de Costa Rica (Lista Roja UICN): GBIF no distingue "especie endémica"
  // (no es un campo que se pueda filtrar), así que en vez de eso se filtra por una lista
  // cerrada de 553 especies —la del Geovisor de la Lista Roja de Árboles de Costa Rica,
  // cargada en arboles_endemicos.json— y se consulta a GBIF cuáles de ellas tienen registros
  // dentro del cantón. Por el tamaño de la lista, la consulta se manda en tandas (GBIF acepta
  // "scientificName" repetido, pero una sola tanda con las 553 especies haría una URL
  // demasiado larga).
  async function gbifEndemicosArbolesFC() {
    if (!cantonSel || !arbolesEndemicos.length) return null;
    const [lonMin, latMin, lonMax, latMax] = bboxDe(cantonSel);
    const poly = `POLYGON((${lonMin} ${latMin},${lonMax} ${latMin},${lonMax} ${latMax},` +
                 `${lonMin} ${latMax},${lonMin} ${latMin}))`;
    const base = 'https://api.gbif.org/v1/occurrence/search';
    // arboles_endemicos.json trae la categoría en inglés tal cual la da el geovisor; se
    // traduce a la misma convención que ya usa "Especies amenazadas (GBIF)" (ver más arriba),
    // agregando "Casi amenazada (NT)" porque esa capa no tenía esa categoría y esta sí.
    const ETIQUETA_END = {
      'Critically Endangered': 'En peligro crítico (CR)',
      Endangered: 'En peligro (EN)',
      Vulnerable: 'Vulnerable (VU)',
      'Near Threatened': 'Casi amenazada (NT)',
    };
    const porNombre = new Map(
      arbolesEndemicos.map((e) => [e.especie, ETIQUETA_END[e.categoria] || e.categoria]),
    );
    const ETIQUETA_END_CORTO = {
      CR: 'En peligro crítico (CR)', EN: 'En peligro (EN)', VU: 'Vulnerable (VU)', NT: 'Casi amenazada (NT)',
    };
    const TANDA = 100;
    const porEspecie = new Map(); // un punto por especie+sitio aprox., para no apelotonar
    for (let i = 0; i < arbolesEndemicos.length; i += TANDA) {
      const tanda = arbolesEndemicos.slice(i, i + TANDA);
      const params = new URLSearchParams({
        country: 'CR', hasCoordinate: 'true', geometry: poly, limit: '300',
      });
      tanda.forEach((e) => params.append('scientificName', e.especie));
      let data;
      try {
        const r = await fetch(`${base}?${params.toString()}`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        data = await r.json();
      } catch (e) {
        console.error('[gbif] no se pudo consultar árboles endémicos (tanda)', e);
        continue; // una tanda que falla no debe tumbar las demás
      }
      (data.results || []).forEach((o) => {
        if (typeof o.decimalLatitude !== 'number' || typeof o.decimalLongitude !== 'number') return;
        const clave = `${o.speciesKey || o.species}|${o.decimalLatitude.toFixed(3)}|${o.decimalLongitude.toFixed(3)}`;
        if (porEspecie.has(clave)) return;
        const especie = o.species || o.scientificName || 'Sin determinar';
        porEspecie.set(clave, {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [o.decimalLongitude, o.decimalLatitude] },
          properties: {
            especie,
            nombre_comun: o.vernacularName || '',
            // La categoría de la Lista Roja de árboles endémicos (porNombre) es la autoridad
            // acá, no la que GBIF trae por su cuenta (o.iucnRedListCategory): es la curada
            // específicamente para endemismo, GBIF trae la genérica (cuando la trae).
            // Si GBIF resolvió el nombre buscado a un sinónimo y "especie" no calza exacto
            // con la lista curada, se cae al código corto que trae GBIF (CR/EN/VU/NT), con
            // la misma traducción corta que usa "Especies amenazadas (GBIF)".
            iucnRedListCategory: porNombre.get(especie)
              || ETIQUETA_END_CORTO[o.iucnRedListCategory] || o.iucnRedListCategory || '',
            anio: o.year || null,
            reino: 'vegetal', // son todo árboles, por definición de esta capa
          },
        });
      });
    }
    return { type: 'FeatureCollection', features: Array.from(porEspecie.values()) };
  }

  async function distritalInecFC(c) {
    const fcDist = await obtenerDatos('Límites distritales');
    if (!fcDist || !fcDist.features || !fcDist.features.length) return null;
    if (!datosInec || !datosInec.registros) {
      // Puede que la pestaña de Datos INEC todavía no haya terminado de bajar su archivo
      // (se pide siempre al cargar la página, pero por red puede tardar); se espera un rato
      // antes de rendirse, para no dejar la lámina sin dato solo por una carrera de tiempos.
      await Promise.race([
        new Promise((r) => { const iv = setInterval(() => { if (datosInec) { clearInterval(iv); r(); } }, 150); }),
        new Promise((r) => setTimeout(r, 5000))
      ]);
      if (!datosInec || !datosInec.registros) return null;
    }
    const porDistrito = new Map();
    datosInec.registros.forEach((r) => {
      if (r.nivel !== 'distrito') return;
      porDistrito.set(normNom(r.canton) + '|' + normNom(r.distrito), r);
    });
    // "Límites distritales" se pide por el recuadro (bbox) del cantón, así que puede traer
    // también distritos VECINOS que caen dentro de ese recuadro (igual que pasaba con los
    // rótulos de distrito en M0.0.02). Acá hay que quedarse solo con los del cantón elegido,
    // si no, el mapa pinta y la tabla lista distritos que no son de este cantón.
    const metaCanton = normNom((cantonSel && cantonSel.properties && cantonSel.properties.k) || '');
    const features = fcDist.features
      .filter((f) => {
        const p = f.properties || {};
        // Si no trae CANTÓN (fuente vieja), no se filtra: se deja pasar tal cual.
        return p['CANTÓN'] == null || normNom(p['CANTÓN']) === metaCanton;
      })
      .map((f) => {
        const p = f.properties || {};
        const canton = p['CANTÓN'] || (cantonSel && cantonSel.properties && cantonSel.properties.k) || '';
        const distrito = p['DISTRITO'] || '';
        const reg = porDistrito.get(normNom(canton) + '|' + normNom(distrito));
        const valor = valorDistrital(reg, c.campo);
        return {
          type: 'Feature', geometry: f.geometry,
          properties: Object.assign({}, p, { valor, _distrito: distrito, _canton: canton })
        };
      });
    return { type: 'FeatureCollection', features };
  }

  // Edafoaptitud (M1.3): fertilidad y capacidad de uso nacionales, aproximadas por orden de
  // suelo (USDA, MAG/INTA-ITCR 2015) cuando el cantón no tiene su propio levantamiento
  // municipal (hoy solo Montes de Oca y Liberia lo tienen real, vía archivo_por_canton). No
  // es la clasificación oficial del DE 23214 (que pide también pendiente, profundidad,
  // drenaje y erosión, que no existen en una capa nacional): es una correspondencia razonada
  // por pedología — orden más fértil/menos limitado → clase mejor — y en los órdenes mixtos
  // ("X / Y") se toma el más restrictivo de los dos, por precaución. Se marca "_aprox: true"
  // para que quede claro en el mapa que es indicativo, no el estudio oficial.
  const FERTILIDAD_POR_ORDEN = {
    MOLLISOLES: 'Alta fertilidad', ANDISOLES: 'Alta fertilidad', VERTISOLES: 'Alta fertilidad',
    ALFISOLES: 'Media fertilidad', INCEPTISOLES: 'Media fertilidad', ENTISOLES: 'Media fertilidad',
    ULTISOLES: 'Baja fertilidad', ESPODOSOLES: 'Baja fertilidad', HISTOSOLES: 'Baja fertilidad',
  };
  const RANGO_FERTILIDAD = { 'Alta fertilidad': 3, 'Media fertilidad': 2, 'Baja fertilidad': 1 };
  const CAPACIDAD_POR_ORDEN = {
    MOLLISOLES: 'Clase II', ANDISOLES: 'Clase III', ALFISOLES: 'Clase III',
    VERTISOLES: 'Clase IV', INCEPTISOLES: 'Clase IV', ENTISOLES: 'Clase V',
    ULTISOLES: 'Clase VI', ESPODOSOLES: 'Clase VII', HISTOSOLES: 'Clase VIII',
  };
  const RANGO_CAPACIDAD = { 'Clase I': 1, 'Clase II': 2, 'Clase III': 3, 'Clase IV': 4,
    'Clase V': 5, 'Clase VI': 6, 'Clase VII': 7, 'Clase VIII': 8 };
  function ordenesDe(valor) {
    return String(valor || '').split('/').map((s) => s.trim().toUpperCase()).filter(Boolean);
  }
  function aproxPorOrden(fc, tabla, rango, campoSalida) {
    if (!fc) return fc;
    const features = (fc.features || []).map((f) => {
      const partes = ordenesDe((f.properties || {}).ORDENES);
      const vistos = partes.map((o) => tabla[o]).filter(Boolean);
      let valor = null;
      if (vistos.length) {
        // el más restrictivo manda: fertilidad mínima, clase de capacidad máxima
        valor = vistos.reduce((peor, v) => (rango[v] < rango[peor] ? v : peor));
        if (campoSalida === 'NOMBRE') {
          valor = vistos.reduce((peor, v) => (rango[v] > rango[peor] ? v : peor));
        }
      }
      const props = Object.assign({}, f.properties, { [campoSalida]: valor, _aprox: true });
      return { type: 'Feature', geometry: f.geometry, properties: props };
    });
    return { type: 'FeatureCollection', features };
  }
  async function fertilidadAproxFC() {
    const base = await obtenerDatos('Órdenes del suelo');
    return aproxPorOrden(base, FERTILIDAD_POR_ORDEN, RANGO_FERTILIDAD, 'DESCRIP');
  }
  async function capacidadAproxFC() {
    const base = await obtenerDatos('Órdenes del suelo');
    return aproxPorOrden(base, CAPACIDAD_POR_ORDEN, RANGO_CAPACIDAD, 'NOMBRE');
  }

  // Uso actual de la tierra (M1.3.01): no hay una capa nacional de uso de la tierra como tal,
  // así que se arma uniendo tres capas 1:5mil del IGN/SNIT que sí existen por separado
  // (bosque, urbano, cultivos) en una sola capa categórica. Lo que queda sin tocar por
  // ninguna de las tres (pastos, charral, etc.) no aparece: es una aproximación de uso, no
  // un mapa de cobertura completo ni el "conflicto de uso" (que compararía esto contra la
  // capacidad de uso, y esa capa nacional tampoco existe todavía).
  async function usoActualTierraFC() {
    const [bosque, urbano, cultivo] = await Promise.all([
      obtenerDatos('Cobertura forestal 2023'),
      obtenerDatos('Uso urbano 1:5mil'),
      obtenerDatos('Cultivos 1:5mil'),
    ]);
    const features = [];
    const agregar = (fc, etiqueta) => {
      (fc && fc.features || []).forEach((f) => {
        features.push({ type: 'Feature', geometry: f.geometry,
          properties: Object.assign({}, f.properties, { USO: etiqueta }) });
      });
    };
    agregar(bosque, 'Bosque');
    agregar(urbano, 'Urbano');
    agregar(cultivo, 'Cultivo');
    return { type: 'FeatureCollection', features };
  }

  /* ---------- recarga potencial de acuíferos (M1.1.07, balance de Schosinsky) ----------
     El Anexo 1 del DE 44710 exige el método de Schosinsky (2006) con pruebas de infiltración
     de campo. Sin esas pruebas, se arma una aproximación con lo que hay a nivel nacional:
     Ci = Kp (pendiente) + Kv (cobertura) + Kfc (textura del suelo), y la recarga anual
     aproximada = Ci × precipitación. Cada polígono de "Suborden del suelo" se muestrea en su
     centroide contra la pendiente (DEM), la cobertura ("Uso actual de la tierra") y la zona
     de vida (precipitación). Es una aproximación anual de primer orden: el balance completo
     de Schosinsky es mensual (intercepción, evapotranspiración real, humedad del suelo
     mes a mes), que no se intenta acá. */

  // Coeficiente de pendiente Kp (Cuadro de Schosinsky 2006): OJO, son bandas propias del
  // método (no las 5 clases del IFA que usa "Pendientes (5 clases IFA)", 1.1.16 — esa capa
  // es para el mapa de pendientes exigido aparte, esta tabla es solo para este balance).
  const KP_SCHOSINSKY = [
    { max: 0.20,     kp: 0.30 },  // muy regular
    { max: 1,        kp: 0.20 },  // regular
    { max: 2,        kp: 0.15 },  // algo regular
    { max: 7,        kp: 0.10 },  // poco regular
    { max: Infinity, kp: 0.06 },  // muy irregular
  ];
  function kpDePendiente(pct) {
    if (pct == null || Number.isNaN(pct)) return 0.10;  // sin dato de elevación en ese punto: valor medio
    for (const b of KP_SCHOSINSKY) if (pct <= b.max) return b.kp;
    return 0.06;
  }

  // Coeficiente de cobertura Kv (mismo cuadro de Schosinsky 2006). "Uso actual de la tierra"
  // solo distingue Bosque/Urbano/Cultivo; lo que no cae en ninguna de las tres (pastos,
  // charrales) se asume Pastizal, el uso más común en el resto del territorio rural.
  const KV_COBERTURA = {
    Bosque: 0.20,
    Cultivo: 0.10,
    // Urbano no está en la tabla original de Schosinsky (pensada para cobertura natural/agrícola);
    // se asigna un valor bajo propio, razonable para una superficie mayormente impermeabilizada.
    Urbano: 0.02,
    Pastizal: 0.18,
  };

  // Precipitación anual representativa por banda de Zonas de Vida (Holdridge), tomando el
  // punto medio de cada rango nacional real (ver precipit en zonasvida.geojson).
  function precipRepresentativo(rango) {
    if (!rango) return null;
    const s = String(rango).replace('--', '-').trim();
    if (s.indexOf('1000-2000') !== -1) return 1500;
    if (s.indexOf('2000-4000') !== -1) return 3000;
    if (s.indexOf('4000-8000') !== -1) return 6000;
    return null;
  }

  // Pendiente puntual (%) por el mismo método de Horn que usa pendientesDesdeElevacion, pero
  // muestreado en un solo punto en vez de pintar todo el mosaico — así cada polígono de suelo
  // recibe su propia pendiente sin tener que convertir el mosaico raster en vectores.
  function pendienteEnPunto(elev, lon, lat) {
    if (!elev || lon == null || lat == null) return null;
    const { alturas, ancho, alto, caja, z } = elev;
    const aTx = (lo, zz) => (lo + 180) / 360 * Math.pow(2, zz);
    const aTy = (la, zz) => {
      const r = la * Math.PI / 180;
      return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, zz);
    };
    const x0px = Math.round(aTx(caja[0], z) * 256);
    const y0px = Math.round(aTy(caja[3], z) * 256);
    const px = Math.round(aTx(lon, z) * 256) - x0px;
    const py = Math.round(aTy(lat, z) * 256) - y0px;
    if (px < 1 || px >= ancho - 1 || py < 1 || py >= alto - 1) return null;
    const latMedia = (caja[1] + caja[3]) / 2;
    const metrosPorPixel = 156543.03392 * Math.cos(latMedia * Math.PI / 180) / Math.pow(2, z);
    const h = (x, y) => alturas[y * ancho + x];
    const a = h(px - 1, py - 1), b = h(px, py - 1), c = h(px + 1, py - 1);
    const d = h(px - 1, py),                        f = h(px + 1, py);
    const g = h(px - 1, py + 1), hh = h(px, py + 1), k = h(px + 1, py + 1);
    if ([a, b, c, d, f, g, hh, k].some(Number.isNaN)) return null;
    const dzdx = ((c + 2 * f + k) - (a + 2 * d + g)) / (8 * metrosPorPixel);
    const dzdy = ((g + 2 * hh + k) - (a + 2 * b + c)) / (8 * metrosPorPixel);
    return Math.sqrt(dzdx * dzdx + dzdy * dzdy) * 100;
  }

  async function recargaPotencialFC() {
    const [suelo, cobertura, zonasVida] = await Promise.all([
      obtenerDatos('Suborden del suelo'),
      obtenerDatos('Uso actual de la tierra'),
      obtenerDatos('Zonas de vida'),
    ]);
    const elev = cantonSel ? await elevacionDe(bboxDe(cantonSel), 64) : null;
    const tabla = recargaSuelos || {};
    const porMinuscula = {};
    Object.keys(tabla).forEach((k) => { if (k !== '_meta') porMinuscula[k.toLowerCase()] = tabla[k]; });
    const coberturaFeatures = (cobertura && cobertura.features) || [];
    const zonasVidaFeatures = (zonasVida && zonasVida.features) || [];

    const features = ((suelo && suelo.features) || []).map((f) => {
      let centro = null;
      try { centro = turf.centroid(f).geometry.coordinates; } catch (e) { centro = null; }
      const lon = centro ? centro[0] : null;
      const lat = centro ? centro[1] : null;
      const pt = centro ? { type: 'Feature', geometry: { type: 'Point', coordinates: centro }, properties: {} } : null;

      // Kfc: por suborden de suelo del propio polígono (no hace falta muestrear nada, ya es
      // su propiedad directa).
      const suborden = f.properties ? f.properties.SUBORDEN : null;
      const clave = suborden ? String(suborden).trim() : '';
      const info = tabla[clave] || porMinuscula[clave.toLowerCase()] || null;
      const kfc = (info && typeof info.kfc === 'number') ? info.kfc : null;

      // Kp: pendiente muestreada en el centroide.
      const pct = pendienteEnPunto(elev, lon, lat);
      const kp = kpDePendiente(pct);

      // Kv: cobertura que contiene el centroide; si no cae en bosque/urbano/cultivo, pastizal.
      let uso = 'Pastizal';
      if (pt) {
        for (const cf of coberturaFeatures) {
          try {
            if (turf.booleanPointInPolygon(pt, cf)) { uso = cf.properties.USO; break; }
          } catch (e) { /* geometría inválida: se ignora ese polígono */ }
        }
      }
      const kv = KV_COBERTURA[uso] != null ? KV_COBERTURA[uso] : 0.18;

      // Precipitación: zona de vida que contiene el centroide.
      let precipMm = null;
      if (pt) {
        for (const zf of zonasVidaFeatures) {
          try {
            if (turf.booleanPointInPolygon(pt, zf)) {
              precipMm = precipRepresentativo(zf.properties && zf.properties.precipit);
              break;
            }
          } catch (e) { /* geometría inválida: se ignora esa zona */ }
        }
      }

      let claseRecarga = 'Sin datos suficientes';
      let recargaMm = null;
      if (kfc != null && precipMm != null) {
        // El Kp de Schosinsky viene solo de la pendiente: una superficie urbana plana se
        // lleva el mismo crédito de infiltración que un potrero plano, aunque esté
        // pavimentada. El método original no trae un término aparte para suelo impermeable,
        // así que acá se topa Ci cuando la cobertura es Urbano, para no sobreestimar la
        // recarga bajo zonas construidas.
        let ci = Math.min(1, kp + kv + kfc);
        if (uso === 'Urbano') ci = Math.min(ci, 0.08);
        recargaMm = Math.round(ci * precipMm);
        if (recargaMm < 200) claseRecarga = 'Baja';
        else if (recargaMm < 500) claseRecarga = 'Media';
        else if (recargaMm < 1000) claseRecarga = 'Alta';
        else claseRecarga = 'Muy alta';
      }

      return {
        type: 'Feature',
        geometry: f.geometry,
        properties: Object.assign({}, f.properties, {
          _kp: kp, _kv: kv, _kfc: kfc, _precip_mm: precipMm,
          _recarga_mm_aprox: recargaMm, _clase_recarga: claseRecarga,
        }),
      };
    });
    return { type: 'FeatureCollection', features };
  }

  // Pozos y manantiales (M1.1.10). La fuente que se usaba antes, "Zonas de protección de
  // captaciones" (Dirección de Agua, capa ZONAS_DE_PROTECCION), apenas trae 125 pozos en TODO
  // el país porque es un listado de anillos de protección OFICIALES —un trámite aparte, no el
  // registro completo de pozos—, y además es polígono (anillo), no punto; la lámina de
  // referencia que compartió el usuario (SNIT 2024 / Dirección de Agua / SINIGIRH) muestra
  // puntos de pozos y manantiales, muchos más de los que esa capa alcanza a cubrir.
  //
  // La fuente correcta y completa es el registro de CONCESIONES de aprovechamiento de agua
  // (Aguas:DA_Concesiones_P): ~41 mil puntos nacionales, uno por cada concesión otorgada,
  // solicitada o vencida. El campo TIPO_FUENTE distingue el tipo de captación: "ACUIFERO" es
  // agua subterránea (pozo) y "NACIMIENTO" es manantial/naciente — los demás valores (QUEBRADA,
  // RIO, OCEANO, CAUCE...) son captaciones de agua superficial y no interesan acá.
  //
  // OJO — bug de georreferenciación de esta capa en el servidor: su geometría propia
  // (GEOMETRIA) da coordenadas sin sentido al pedirla en EPSG:4326 (cerca de lon -88/lat 0,
  // en pleno Pacífico), así que NO se puede filtrar por bbox ni por CQL_FILTER=BBOX(...) como
  // con el resto de capas de este visor. Lo que SÍ es confiable son las columnas numéricas
  // LATITUD_CRTM05/LONGITUD_CRTM05 (la posición real, en el sistema oficial del país): se
  // filtra por esas dos columnas con una comparación numérica simple (BETWEEN), y la posición
  // de cada punto se reconstruye reproyectando esas columnas de CRTM05 a WGS84 con proj4 (la
  // misma herramienta que ya se usa arriba para las paradas del CTP, que tienen el mismo
  // problema de fuente).
  async function pozosManantialesConcesionesFC() {
    if (!cantonSel) return null;
    const [lonMin, latMin, lonMax, latMax] = bboxDe(cantonSel);
    const margen = 0.01; // ~1,1 km de holgura, por si algún punto cae justo en el borde
    const esquinas = [
      [lonMin - margen, latMin - margen], [lonMin - margen, latMax + margen],
      [lonMax + margen, latMin - margen], [lonMax + margen, latMax + margen],
    ].map(([lon, lat]) => aCRTM05(lon, lat));
    const eMin = Math.min(...esquinas.map((e) => e[0]));
    const eMax = Math.max(...esquinas.map((e) => e[0]));
    const nMin = Math.min(...esquinas.map((e) => e[1]));
    const nMax = Math.max(...esquinas.map((e) => e[1]));
    const propiedades = 'NUMERO_POZO,NOMBRE_FUENTE,RAZON_SOCIAL,ESTADO_EXPEDIENTE,'
      + 'TIPO_EXPEDIENTE,TIPO_FUENTE,ID_EXPEDIENTE,LATITUD_CRTM05,LONGITUD_CRTM05';
    const filtro = "TIPO_FUENTE IN ('ACUIFERO','NACIMIENTO') AND "
      + `LONGITUD_CRTM05 BETWEEN ${eMin} AND ${eMax} AND LATITUD_CRTM05 BETWEEN ${nMin} AND ${nMax}`;
    const params = new URLSearchParams({
      service: 'WFS', version: '2.0.0', request: 'GetFeature', outputFormat: 'application/json',
      typeName: 'Aguas:DA_Concesiones_P', propertyName: propiedades, CQL_FILTER: filtro, count: '5000',
    });
    const url = viaProxy(`https://visor.da.go.cr/geoserver/Aguas/wfs?${params.toString()}`);
    let data;
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      data = await r.json();
    } catch (e) {
      console.error('[pozos] no se pudo consultar concesiones de agua subterránea', e);
      return null;
    }
    // Estados del trámite agrupados en tres categorías simples para la simbología (vigente /
    // en trámite / cancelado o rechazado), sin perder ni un punto: todos se dibujan igual, solo
    // cambia cómo se agrupan para el símbolo.
    const ESTADO_SIMPLE = {
      OTORGADO: 'Vigente', RESUELTO: 'Vigente', INSCRITO: 'Vigente', 'INSCRITO-ARTESANAL': 'Vigente',
      'SOLICITUD NUEVA': 'En trámite',
      CANCELADO: 'Cancelado o rechazado', 'CANCELADO POR VENCIMIENTO': 'Cancelado o rechazado',
      DENEGADO: 'Cancelado o rechazado', 'MOROSO PAGO DE CANON': 'Cancelado o rechazado',
    };
    const features = [];
    ((data && data.features) || []).forEach((f) => {
      const p = f.properties || {};
      const este = Number(p.LONGITUD_CRTM05), norte = Number(p.LATITUD_CRTM05);
      if (!Number.isFinite(este) || !Number.isFinite(norte)) return;
      let coords;
      try { coords = deCRTM05aWGS84(este, norte); } catch (e) { return; }
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: coords },
        properties: {
          _tipo_fuente: p.TIPO_FUENTE === 'ACUIFERO' ? 'Pozo' : 'Manantial',
          _estado: ESTADO_SIMPLE[p.ESTADO_EXPEDIENTE] || 'Otro',
          numero_pozo: p.NUMERO_POZO || null,
          nombre_fuente: p.NOMBRE_FUENTE || null,
          razon_social: p.RAZON_SOCIAL || null,
          estado_expediente: p.ESTADO_EXPEDIENTE || null,
          id_expediente: p.ID_EXPEDIENTE || null,
        },
      });
    });
    // El filtro de arriba usa un rectángulo (con holgura) en vez del contorno real del cantón,
    // así que puede traer puntos de fuera; soloCanton() recorta al polígono exacto.
    return soloCanton({ type: 'FeatureCollection', features });
  }

  /* ---------- áreas de protección de la Ley Forestal (M1.1.08 y M1.1.09) ----------
     El artículo 33 de la Ley Forestal 7575 declara área de protección, por ley y sin que
     nadie tenga que declararlo caso por caso:
       a) un radio de 100 m alrededor de las nacientes permanentes;
       b) una franja a ambos lados de ríos, quebradas y arroyos: 15 m en zona rural si el
          terreno es plano, 50 m si el terreno es quebrado, y 10 m en zona urbana.
     Son las dos condicionantes que después se copian al Reglamento de Desarrollo Sostenible,
     así que conviene verlas dibujadas desde el EsIVA y no hasta la propuesta.

     Lo que sale de acá es un PUNTO DE PARTIDA, no el retiro definitivo: el cauce del IGN
     1:5.000 está generalizado, el nacimiento viene del registro de concesiones (no todos los
     nacimientos están concesionados) y la pendiente sale de un modelo de elevación de ~30 m.
     El retiro que se inscribe se levanta en campo. Eso se dice en la nota de cada capa y en
     la descripción de cada lámina, para que nadie lo tome por un deslinde. */

  // M1.1.09: radio de 100 m alrededor de cada naciente registrada.
  async function proteccionNacientesFC() {
    const fuentes = await pozosManantialesConcesionesFC();
    const nacientes = ((fuentes && fuentes.features) || [])
      .filter((f) => (f.properties || {})._tipo_fuente === 'Manantial');
    const features = [];
    nacientes.forEach((f) => {
      let anillo = null;
      try { anillo = turf.buffer(f, 100, { units: 'meters', steps: 24 }); } catch (e) { anillo = null; }
      if (!anillo || !anillo.geometry) return;
      const p = f.properties || {};
      anillo.properties = {
        _clase: 'Protección de naciente (100 m)',
        _retiro_m: 100,
        _regla: 'Ley Forestal 7575, art. 33 inc. a',
        nombre_fuente: p.nombre_fuente || null,
        estado_expediente: p.estado_expediente || null,
      };
      features.push(anillo);
    });
    return { type: 'FeatureCollection', features };
  }

  // M1.1.08: franja de protección a ambos lados de los cauces. El ancho lo decide la
  // pendiente del terreno en el propio cauce (Horn sobre el DEM, el mismo método del mapa de
  // pendientes): 50 m donde pasa del 40 % —"terreno quebrado" en la ley— y 15 m donde no.
  // El caso urbano de 10 m no se aplica solo: exige el límite de la zona urbana que fija el
  // plan, que es justo lo que todavía no existe cuando se arma el EsIVA.
  const PROTECCION_RIOS_MAX = 4000;   // tope de cauces a los que se les calcula la franja
  async function proteccionRiosFC() {
    const red = await obtenerDatos('Red hídrica');
    const lineas = ((red && red.features) || []).filter((f) => f.geometry
      && (f.geometry.type === 'LineString' || f.geometry.type === 'MultiLineString'));
    if (!lineas.length) return { type: 'FeatureCollection', features: [] };
    if (lineas.length > PROTECCION_RIOS_MAX) {
      console.warn(`[protección de ríos] ${lineas.length} cauces: se calculan los primeros `
        + `${PROTECCION_RIOS_MAX} para no congelar el navegador`);
    }
    const elev = cantonSel ? await elevacionDe(bboxDe(cantonSel), 64) : null;
    const features = [];
    lineas.slice(0, PROTECCION_RIOS_MAX).forEach((f) => {
      let centro = null;
      try { centro = turf.centroid(f).geometry.coordinates; } catch (e) { centro = null; }
      const pct = centro ? pendienteEnPunto(elev, centro[0], centro[1]) : null;
      const quebrado = Number.isFinite(pct) && pct >= 40;
      const retiro = quebrado ? 50 : 15;
      let banda = null;
      try { banda = turf.buffer(f, retiro, { units: 'meters', steps: 8 }); } catch (e) { banda = null; }
      if (!banda || !banda.geometry) return;
      const p = f.properties || {};
      banda.properties = {
        _clase: quebrado ? 'Protección de cauce, terreno quebrado (50 m)'
                         : 'Protección de cauce, terreno plano u ondulado (15 m)',
        _retiro_m: retiro,
        _pendiente_pct: Number.isFinite(pct) ? Math.round(pct) : null,
        _regla: 'Ley Forestal 7575, art. 33 inc. b',
        nombre: p.nom_ofi || p.NOMBRE || null,
      };
      features.push(banda);
    });
    return { type: 'FeatureCollection', features };
  }

  /* ---------- densidad de drenaje (M1.1.03) ----------
     Cuántos kilómetros de cauce hay por kilómetro cuadrado. Es uno de los factores que pide
     el Anexo 1 del DE 44710 dentro del IFA geológico: donde la red de drenaje es densa el
     terreno evacúa rápido (más escorrentía, más erosión, menos infiltración) y donde es rala
     pasa lo contrario. Se calcula por cuadrícula de 1 km², que es la unidad en la que se
     expresa el índice, y se clasifica en los cinco rangos de uso corriente.

     El cálculo se hace al revés de lo obvio —recorrer cauces y repartirlos en celdas, en vez
     de recorrer celdas preguntando por cauces— porque lo segundo es el producto de las dos
     listas (en un cantón grande, miles de celdas por miles de cauces) y cuelga el navegador. */
  const DRENAJE_MAX_CELDAS = 2500;
  async function densidadDrenajeFC() {
    if (!cantonSel) return { type: 'FeatureCollection', features: [] };
    const red = await obtenerDatos('Red hídrica');
    const lineas = ((red && red.features) || []).filter((f) => f.geometry
      && (f.geometry.type === 'LineString' || f.geometry.type === 'MultiLineString'));
    if (!lineas.length) return { type: 'FeatureCollection', features: [] };

    const [lonMin, latMin, lonMax, latMax] = bboxDe(cantonSel);
    const latMedia = (latMin + latMax) / 2;
    const porGradoLat = 110574;                                        // m en 1° de latitud
    const porGradoLon = 111320 * Math.cos(latMedia * Math.PI / 180);   // m en 1° de longitud
    // Celda de 1 km de lado; si el cantón es tan grande que se pasa del tope, se agranda la
    // celda lo justo para caber (y se dice en la propiedad _lado_km de cada celda).
    let lado = 1000;
    for (let i = 0; i < 6; i++) {
      const nx = Math.ceil(((lonMax - lonMin) * porGradoLon) / lado);
      const ny = Math.ceil(((latMax - latMin) * porGradoLat) / lado);
      if (nx * ny <= DRENAJE_MAX_CELDAS) break;
      lado *= 2;
    }
    const dLon = lado / porGradoLon, dLat = lado / porGradoLat;
    const nx = Math.max(1, Math.ceil((lonMax - lonMin) / dLon));
    const ny = Math.max(1, Math.ceil((latMax - latMin) / dLat));

    const km = new Float64Array(nx * ny);   // km de cauce acumulados por celda
    const cajaDe = (ix, iy) => [lonMin + ix * dLon, latMin + iy * dLat,
                                lonMin + (ix + 1) * dLon, latMin + (iy + 1) * dLat];
    lineas.forEach((f) => {
      let bb;
      try { bb = turf.bbox(f); } catch (e) { return; }
      const ix0 = Math.max(0, Math.floor((bb[0] - lonMin) / dLon));
      const ix1 = Math.min(nx - 1, Math.floor((bb[2] - lonMin) / dLon));
      const iy0 = Math.max(0, Math.floor((bb[1] - latMin) / dLat));
      const iy1 = Math.min(ny - 1, Math.floor((bb[3] - latMin) / dLat));
      for (let ix = ix0; ix <= ix1; ix++) {
        for (let iy = iy0; iy <= iy1; iy++) {
          let trozo;
          try { trozo = turf.bboxClip(f, cajaDe(ix, iy)); } catch (e) { continue; }
          if (!trozo || !trozo.geometry || !trozo.geometry.coordinates
              || !trozo.geometry.coordinates.length) continue;
          let largo = 0;
          try { largo = turf.length(trozo, { units: 'kilometers' }); } catch (e) { largo = 0; }
          if (largo > 0) km[iy * nx + ix] += largo;
        }
      }
    });

    const areaCelda = (lado / 1000) * (lado / 1000);   // km² de una celda
    const clase = (d) => (d < 1 ? 'Muy baja (< 1 km/km²)'
      : d < 2 ? 'Baja (1 a 2 km/km²)'
      : d < 3 ? 'Moderada (2 a 3 km/km²)'
      : d < 4 ? 'Alta (3 a 4 km/km²)' : 'Muy alta (> 4 km/km²)');
    const features = [];
    for (let ix = 0; ix < nx; ix++) {
      for (let iy = 0; iy < ny; iy++) {
        const acumulado = km[iy * nx + ix];
        if (!acumulado) continue;   // una celda sin cauces no aporta nada que dibujar
        const [x0, y0, x1, y1] = cajaDe(ix, iy);
        const d = acumulado / areaCelda;
        features.push({
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] },
          properties: {
            _clase: clase(d),
            _densidad_km_km2: Math.round(d * 100) / 100,
            _lado_km: lado / 1000,
          },
        });
      }
    }
    // La cuadrícula se arma sobre el rectángulo del cantón: soloCanton la recorta al contorno.
    return soloCanton({ type: 'FeatureCollection', features });
  }

  // Permeabilidad relativa por unidad litológica (M1.1.06, factor O del método GOD). La
  // geología general de la Dirección de Agua trae el código de unidad en ETIQUETA (p. ej.
  // "Qal", "Boc"); permeabilidad_litologica.json clasifica cada una de las 25 unidades del
  // país en 4 clases (Alta/Media-alta/Media-baja/Baja) según el tipo de roca o sedimento
  // dominante. Es sensible a mayúsculas (SCp y ScP son unidades distintas): primero se prueba
  // el código tal cual, y solo si no aparece se intenta sin distinguir mayúsculas, por si la
  // fuente trae alguna variante de tipeo que no esté en la tabla.
  async function litologiaPermeabilidadFC() {
    const base = await obtenerDatos('Geología general (Dirección de Agua)');
    const tabla = permeabilidadLitologica || {};
    const porMinuscula = {};
    Object.keys(tabla).forEach((k) => { if (k !== '_meta') porMinuscula[k.toLowerCase()] = tabla[k]; });
    const features = (base && base.features || []).map((f) => {
      const etiqueta = f.properties ? f.properties.ETIQUETA : null;
      const clave = etiqueta ? String(etiqueta).trim() : '';
      const info = tabla[clave] || porMinuscula[clave.toLowerCase()] || null;
      return {
        type: 'Feature',
        geometry: f.geometry,
        properties: Object.assign({}, f.properties, {
          _clase_permeabilidad: info ? info.clase : 'Sin clasificar',
        }),
      };
    });
    // La geología general de la Dirección de Agua (fuente nacional, sin levantamiento propio
    // por cantón) tiene huecos REALES en algunas zonas —comprobado con una rejilla de muestreo,
    // no solo contando features en el recuadro—, sobre todo dentro de parques nacionales (donde
    // ese estudio hidrogeológico no llegó a levantarse) y en algunas franjas costeras angostas.
    // No hay otra fuente pública con la que rellenar ese vacío, así que en vez de dejarlo en
    // blanco sin explicación se pinta como "Sin datos en la fuente" —una categoría más, visible
    // en la leyenda— para que se note que es un vacío real de la Dirección de Agua y no un
    // error de esta capa.
    if (cantonSel && features.length) {
      try {
        let union = null;
        features.forEach((f) => {
          try {
            union = union ? turf.union(union, f) : { type: 'Feature', properties: {}, geometry: f.geometry };
          } catch (e) { /* geometría inválida: se ignora para la unión */ }
        });
        const vacio = union ? turf.difference(cantonSel, union) : cantonSel;
        if (vacio) {
          const geoms = vacio.geometry.type === 'GeometryCollection' ? vacio.geometry.geometries : [vacio.geometry];
          geoms.forEach((g) => {
            if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
              features.push({
                type: 'Feature', geometry: g,
                properties: { _clase_permeabilidad: 'Sin datos en la fuente' },
              });
            }
          });
        }
      } catch (e) { console.warn('[M1.1.06] no se pudo calcular el vacío de la fuente', e); }
    }
    return { type: 'FeatureCollection', features };
  }

  fetch('datos/ccss_pob_serie.json').then(r => r.json()).then(d => { datosCCSS = d; siInecVisible(); }).catch(() => {});
  function cargarPiramidesCCSS() {
    datosCCSSPirError = false;
    fetch('datos/ccss_2019_2050.json').then(r => r.json()).then(d => { datosCCSSPir = d; siInecVisible(); })
      .catch(() => { datosCCSSPirError = true; siInecVisible(); });
  }
  cargarPiramidesCCSS();
  window.reintentarPiramidesCCSS = cargarPiramidesCCSS;

  // Encabezado de sección con el mismo ícono sobrio de las capas del mapa, y una línea corta
  // debajo que dice qué es el dato y de dónde sale — para que la pestaña se explique sola.
  const tituloSec = (ic, texto) => `<h3 class="inec-seccion"><span class="ico-tit">${ic}</span>${texto}</h3>`;
  const defSec = (texto) => `<div class="inec-def">${texto}</div>`;

  // Gráfico de línea en SVG: tramo histórico sólido + tramo proyectado punteado, con una marca
  // en el año actual. Recibe una lista de series (no solo una) para que más adelante se pueda
  // superponer la misma serie de otro cantón y compararlas en el mismo gráfico.
  function graficoLinea(series, opts) {
    const ancho = (opts && opts.ancho) || 640, alto = (opts && opts.alto) || 210;
    const padI = 56, padD = 12, padAr = 10, padAb = 24;
    const anioHoy = (opts && opts.anioHoy) || new Date().getFullYear();
    const todosX = series.flatMap((s) => s.puntos.map((p) => p.x));
    const todosY = series.flatMap((s) => s.puntos.map((p) => p.y));
    const xMin = Math.min(...todosX), xMax = Math.max(...todosX);
    const yMax = Math.max(...todosY, 1) * 1.08;
    const px = (x) => padI + (x - xMin) / (xMax - xMin) * (ancho - padI - padD);
    const py = (y) => (alto - padAb) - (y / yMax) * (alto - padAb - padAr);

    let svg = '';
    for (let i = 0; i <= 4; i++) {
      const y = yMax * i / 4;
      const yy = py(y);
      svg += `<line x1="${padI}" y1="${yy.toFixed(1)}" x2="${ancho - padD}" y2="${yy.toFixed(1)}" stroke="var(--line)" stroke-width="1"/>`;
      svg += `<text x="${padI - 8}" y="${(yy + 3).toFixed(1)}" text-anchor="end" font-size="9.5" fill="var(--muted)">${Math.round(y).toLocaleString('es-CR')}</text>`;
    }
    const xHoy = px(Math.min(Math.max(anioHoy, xMin), xMax));
    svg += `<line x1="${xHoy.toFixed(1)}" y1="${padAr}" x2="${xHoy.toFixed(1)}" y2="${alto - padAb}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="2 3"/>`;
    svg += `<text x="${xHoy.toFixed(1)}" y="${padAr - 1}" text-anchor="middle" font-size="9.5" fill="var(--muted)">hoy (${anioHoy})</text>`;
    for (let x = Math.ceil(xMin / 5) * 5; x <= xMax; x += 5) {
      svg += `<text x="${px(x).toFixed(1)}" y="${alto - padAb + 14}" text-anchor="middle" font-size="9.5" fill="var(--muted)">${x}</text>`;
    }

    series.forEach((s) => {
      const hist = s.puntos.filter((p) => p.x <= anioHoy);
      const proy = s.puntos.filter((p) => p.x >= anioHoy);
      const linea = (pts) => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join(' ');
      if (hist.length > 1) svg += `<path d="${linea(hist)}" fill="none" stroke="${s.color}" stroke-width="2"/>`;
      if (proy.length > 1) svg += `<path d="${linea(proy)}" fill="none" stroke="${s.color}" stroke-width="2" stroke-dasharray="5 3"/>`;
      (s.marcas || []).forEach((x) => {
        const p = s.puntos.find((pp) => pp.x === x);
        if (!p) return;
        svg += `<circle cx="${px(p.x).toFixed(1)}" cy="${py(p.y).toFixed(1)}" r="2.6" fill="${s.color}">` +
               `<title>${s.nombre} · ${x}: ${Math.round(p.y).toLocaleString('es-CR')}</title></circle>`;
      });
    });
    return `<div class="inec-chart"><svg viewBox="0 0 ${ancho} ${alto}" xmlns="http://www.w3.org/2000/svg">${svg}</svg></div>`;
  }

  function construirDatosInec() {
    const cuerpo = $('inecCuerpo');
    if (!cuerpo) return;
    const nombre = $('selCanton') ? $('selCanton').value : '';
    if (!nombre || !datosInec) {
      cuerpo.innerHTML = '<div class="vacia">Elegí un cantón para ver sus datos.</div>';
      return;
    }
    const regs = datosInec.registros;
    const canton = regs.find(r => r.nivel === 'canton' && r.canton === nombre);
    const distritos = regs.filter(r => r.nivel === 'distrito' && r.canton === nombre);
    if (!canton) {
      cuerpo.innerHTML = '<div class="vacia">No hay datos INEC para este cantón.</div>';
      return;
    }

    // helpers
    const fmt = (v, dec) => v == null ? '—' : Number(v).toLocaleString('es-CR', { maximumFractionDigits: dec ?? 0 });
    const pct = (v) => v == null ? '—' : v.toFixed(1) + ' %';
    const barra = (v, max) => {
      const w = max ? Math.min(100, (v / max) * 100) : 0;
      return `<div class="inec-bar"><div style="width:${w.toFixed(0)}%"></div></div>`;
    };

    // ── Tarjetas resumen del cantón ──
    const p = canton.poblacion || {};
    const e = canton.empleo || {};
    const n = canton.nbi || {};
    const v = canton.vivienda || {};
    const ind = canton.indicadores || {};
    const def = canton.deficit || {};

    let html = tituloSec(IC.gente, `Resumen del cantón: ${nombre}`);
    html += defSec('Fuente: INEC — Estimaciones y Proyecciones de Población 2022. Es una estimación estadística ' +
      '(Censo 2011 + registros administrativos), no un censo completo.');
    html += `<div class="inec-grid">`;

    // Población
    html += `<div class="inec-card">
      <div class="inec-val">${fmt(p.pob_total)}</div><div class="inec-label">Población total</div>
      <div class="inec-sub">
        ♂ ${fmt(p.hombres)} · ♀ ${fmt(p.mujeres)}
      </div>
    </div>`;

    // Grupos etarios
    html += `<div class="inec-card">
      <div class="inec-val" style="font-size:1.2em">0-14: ${fmt(p.pob_0_14)} · 15-64: ${fmt(p.pob_15_64)} · 65+: ${fmt(p.pob_65_mas)}</div>
      <div class="inec-label">Grupos de edad</div>
    </div>`;

    // NBI
    html += `<div class="inec-card">
      <div class="inec-val" style="color:var(--bad)">${pct(n.pct_1mas_carencia)}</div>
      <div class="inec-label">Con al menos 1 carencia (NBI)</div>
      ${barra(n.pct_1mas_carencia, 60)}
    </div>`;

    // Empleo
    html += `<div class="inec-card">
      <div class="inec-val">${pct(e.pct_ocupada)}</div>
      <div class="inec-label">Población ocupada</div>
      <div class="inec-sub">
        Desocupada: ${pct(e.pct_desocupada)} · Fuera fuerza: ${pct(e.pct_fuera_fuerza)}
      </div>
    </div>`;

    // Vivienda
    html += `<div class="inec-card">
      <div class="inec-val">${fmt(v.viv_total)}</div>
      <div class="inec-label">Viviendas totales</div>
      <div class="inec-sub">
        Ocupadas: ${fmt(v.viv_ocupadas)} · Desocupadas: ${fmt(v.viv_desocupadas)} · Prom. ocupantes: ${fmt(v.prom_ocupantes, 2)}
      </div>
    </div>`;

    // Indicadores
    html += `<div class="inec-card">
      <div class="inec-val">${pct(ind.pct_extranjeros)}</div>
      <div class="inec-label">Población extranjera</div>
      <div class="inec-sub">
        Asegurados: ${pct(ind.pct_asegurados)} · Dep. demográfica: ${fmt(ind.dep_demografica, 1)}
      </div>
    </div>`;

    html += `</div>`; // cierra .inec-grid

    // ── Tabla comparativa de distritos ──
    if (distritos.length) {
      const maxPob = Math.max(...distritos.map(d => (d.poblacion || {}).pob_total || 0));

      html += tituloSec(IC.estadist, `Distritos de ${nombre} — comparativa`);
      html += defSec('Mismos indicadores del resumen de arriba, desglosados por distrito.');
      html += `<div style="overflow-x:auto">`;
      html += `<table class="inec-tabla">
        <thead><tr>
          <th>Distrito</th>
          <th>Población</th>
          <th></th>
          <th>NBI %</th>
          <th>Ocupada %</th>
          <th>Desocup. %</th>
          <th>Terciario %</th>
          <th>Viviendas</th>
          <th>Déficit</th>
        </tr></thead><tbody>`;

      distritos.sort((a, b) => ((b.poblacion || {}).pob_total || 0) - ((a.poblacion || {}).pob_total || 0));
      for (const d of distritos) {
        const dp = d.poblacion || {};
        const de = d.empleo || {};
        const dn = d.nbi || {};
        const dv = d.vivienda || {};
        const dd = d.deficit || {};
        const barW = maxPob ? ((dp.pob_total || 0) / maxPob * 100).toFixed(0) : 0;
        html += `<tr>
          <td><strong>${d.distrito}</strong></td>
          <td style="text-align:right">${fmt(dp.pob_total)}</td>
          <td style="width:80px"><div class="inec-bar"><div style="width:${barW}%"></div></div></td>
          <td style="text-align:right;color:${(dn.pct_1mas_carencia || 0) > 25 ? 'var(--bad)' : 'inherit'}">${pct(dn.pct_1mas_carencia)}</td>
          <td style="text-align:right">${pct(de.pct_ocupada)}</td>
          <td style="text-align:right">${pct(de.pct_desocupada)}</td>
          <td style="text-align:right">${pct(de.pct_terciario)}</td>
          <td style="text-align:right">${fmt(dv.viv_total)}</td>
          <td style="text-align:right">${fmt(dd.deficit_cualitativo)}</td>
        </tr>`;
      }
      html += `</tbody></table></div>`;

      // ── Densidad habitacional y territorio ──
      const distsConTerritorio = distritos.filter(d => d.territorio);
      if (distsConTerritorio.length) {
        html += tituloSec(IC.urbano, `Densidad habitacional y uso del territorio — ${nombre}`);
        html += defSec('Área, densidad de habitantes por km² y tasas de crecimiento anual, según INEC ' +
          'Estimaciones 2022 (Cuadro 12).');

        const maxDens = Math.max(...distsConTerritorio.map(d => d.territorio.densidad || 0));
        html += `<div style="overflow-x:auto"><table class="inec-tabla">
          <thead><tr>
            <th>Distrito</th>
            <th style="text-align:right">Área km²</th>
            <th style="text-align:right">Hab/km²</th>
            <th style="width:80px"></th>
            <th style="text-align:right">Crec. pob. anual</th>
            <th style="text-align:right">Crec. viv. anual</th>
          </tr></thead><tbody>`;
        distsConTerritorio.sort((a, b) => (b.territorio.densidad || 0) - (a.territorio.densidad || 0));
        let areaTotal = 0;
        for (const d of distsConTerritorio) {
          const t = d.territorio;
          areaTotal += t.area_km2 || 0;
          const densW = maxDens ? ((t.densidad || 0) / maxDens * 100).toFixed(0) : 0;
          const crecColor = (t.tasa_crec_pob || 0) < 0 ? 'var(--bad)' : (t.tasa_crec_pob || 0) > 1.5 ? 'var(--ok)' : 'inherit';
          html += `<tr>
            <td><strong>${d.distrito}</strong></td>
            <td style="text-align:right">${fmt(t.area_km2, 1)}</td>
            <td style="text-align:right"><strong>${fmt(t.densidad, 0)}</strong></td>
            <td><div class="inec-bar"><div style="width:${densW}%"></div></div></td>
            <td style="text-align:right;color:${crecColor}">${t.tasa_crec_pob != null ? (t.tasa_crec_pob > 0 ? '+' : '') + t.tasa_crec_pob.toFixed(2) + ' %' : '—'}</td>
            <td style="text-align:right">${t.tasa_crec_viv != null ? (t.tasa_crec_viv > 0 ? '+' : '') + t.tasa_crec_viv.toFixed(2) + ' %' : '—'}</td>
          </tr>`;
        }
        // Fila total cantón
        const densCantonProm = p.pob_total && areaTotal ? (p.pob_total / areaTotal) : null;
        html += `<tr style="font-weight:700;border-top:2px solid var(--line)">
          <td>${nombre} (total)</td>
          <td style="text-align:right">${fmt(areaTotal, 1)}</td>
          <td style="text-align:right">${densCantonProm ? fmt(densCantonProm, 0) : '—'}</td>
          <td></td><td></td><td></td>
        </tr>`;
        html += `</tbody></table></div>`;
      }

      // ── NBI por tipo de carencia ──
      html += tituloSec(IC.suelo, `NBI por tipo de carencia — ${nombre}`);
      html += defSec('NBI = Necesidades Básicas Insatisfechas: hogares con al menos una carencia en albergue digno, ' +
        'vida saludable, acceso al conocimiento u otros bienes y servicios. Fuente: INEC, Estimaciones 2022.');
      html += `<div style="overflow-x:auto">`;
      html += `<table class="inec-tabla">
        <thead><tr>
          <th>Distrito</th>
          <th>1+ carencia</th>
          <th>Albergue digno</th>
          <th>Vida saludable</th>
          <th>Conocimiento</th>
          <th>Otros bienes</th>
        </tr></thead><tbody>`;
      for (const d of distritos) {
        const dn = d.nbi || {};
        html += `<tr>
          <td><strong>${d.distrito}</strong></td>
          <td style="text-align:right">${pct(dn.pct_1mas_carencia)}</td>
          <td style="text-align:right">${pct(dn.carencia_albergue)}</td>
          <td style="text-align:right">${pct(dn.carencia_salud)}</td>
          <td style="text-align:right">${pct(dn.carencia_conocimiento)}</td>
          <td style="text-align:right">${pct(dn.carencia_otros)}</td>
        </tr>`;
      }
      html += `</tbody></table></div>`;

      // ── Estructura económica ──
      html += tituloSec(IC.estadist, `Estructura económica — ${nombre}`);
      html += defSec('Distribución de la población ocupada por sector: primario (agro, pesca, extracción), ' +
        'secundario (industria, construcción) y terciario (comercio, servicios). Fuente: INEC, Estimaciones 2022.');
      html += `<div style="overflow-x:auto">`;
      html += `<table class="inec-tabla">
        <thead><tr>
          <th>Distrito</th>
          <th>% Primario</th>
          <th>% Secundario</th>
          <th>% Terciario</th>
          <th>% Ocupada</th>
          <th>% Desocupada</th>
          <th>% Fuera fuerza</th>
        </tr></thead><tbody>`;
      for (const d of distritos) {
        const de = d.empleo || {};
        html += `<tr>
          <td><strong>${d.distrito}</strong></td>
          <td style="text-align:right">${pct(de.pct_primario)}</td>
          <td style="text-align:right">${pct(de.pct_secundario)}</td>
          <td style="text-align:right">${pct(de.pct_terciario)}</td>
          <td style="text-align:right">${pct(de.pct_ocupada)}</td>
          <td style="text-align:right">${pct(de.pct_desocupada)}</td>
          <td style="text-align:right">${pct(de.pct_fuera_fuerza)}</td>
        </tr>`;
      }
      html += `</tbody></table></div>`;
    }

    // ── Serie histórica y proyección CCSS ──
    if (datosCCSS) {
      const distsCCSS = datosCCSS.distritos.filter(d => d.c === nombre);
      if (distsCCSS.length) {
        const anios = datosCCSS.anios;
        const hoy = new Date().getFullYear();
        // Totales del cantón por año (sumar distritos)
        const totCanton = {};
        for (const yr of anios) {
          totCanton[yr] = distsCCSS.reduce((s, d) => s + (d.s[yr] || 0), 0);
        }

        html += tituloSec(IC.grafico, `Población adscrita CCSS · ${nombre} (2019 – 2050)`);
        html += defSec('Personas registradas según su domicilio en el EBAIS correspondiente — no es la población ' +
          'total del censo, es a quién atiende la CCSS en ese territorio. La línea punteada, desde ' + hoy +
          ', es la proyección oficial de la CCSS. Fuente: CCSS — Dashboard de Población Adscrita 2019–2050.');

        // Tarjetas años clave (antes, hoy, 2050) + gráfico de línea con todo el histórico 2019-2050
        const clave = [2019, 2022, 2025, 2030, 2035, 2040, 2045, 2050];
        const anioResumen = clave.filter((y) => y <= hoy).pop() || clave[0];
        html += `<div class="inec-grid">`;
        [clave[0], anioResumen, clave[clave.length - 1]].forEach((yr) => {
          const v = totCanton[yr];
          if (v == null) return;
          const esProyeccion = yr > hoy;
          html += `<div class="inec-card${esProyeccion ? ' proy' : ''}">
            <div class="inec-val" style="font-size:1.3em">${fmt(Math.round(v))}</div>
            <div class="inec-label">${yr}${esProyeccion ? ' (proyección CCSS)' : ''}</div>
          </div>`;
        });
        html += `</div>`;

        html += graficoLinea(
          [{ nombre, color: '#4f8cff', puntos: anios.map((yr) => ({ x: yr, y: totCanton[yr] || 0 })), marcas: clave }],
          { anioHoy: hoy }
        );

        // Tasas de crecimiento
        const tasa = (a, b, n) => n > 0 && a > 0 ? ((Math.pow(b / a, 1 / n) - 1) * 100).toFixed(2) : '—';
        const t19 = totCanton[2019], t25 = totCanton[2025], t30 = totCanton[2030], t50 = totCanton[2050];
        if (t19 && t25 && t30 && t50) {
          html += `<div class="inec-sub" style="margin:10px 0;font-size:.9em">
            Tasa de crecimiento anual: 2019→2025: <strong>${tasa(t19, t25, 6)}%</strong> ·
            2025→2030: <strong>${tasa(t25, t30, 5)}%</strong> ·
            2030→2050: <strong>${tasa(t30, t50, 20)}%</strong>
          </div>`;
        }

        // Tabla distritos CCSS
        html += defSec('El mismo total, desglosado por distrito.');
        html += `<div style="overflow-x:auto"><table class="inec-tabla"><thead><tr><th>Distrito</th>`;
        for (const yr of clave) html += `<th style="text-align:right">${yr}</th>`;
        html += `<th style="text-align:right">Cambio 2019–2050</th></tr></thead><tbody>`;

        distsCCSS.sort((a, b) => (b.s[2025] || 0) - (a.s[2025] || 0));
        for (const d of distsCCSS) {
          html += `<tr><td><strong>${d.d}</strong></td>`;
          for (const yr of clave) {
            const v = d.s[yr];
            html += `<td style="text-align:right">${v != null ? fmt(Math.round(v)) : '—'}</td>`;
          }
          const v19 = d.s[2019], v50 = d.s[2050];
          if (v19 && v50) {
            const cambio = ((v50 - v19) / v19 * 100).toFixed(1);
            const color = cambio >= 0 ? 'var(--ok)' : 'var(--bad)';
            html += `<td style="text-align:right;color:${color};font-weight:600">${cambio > 0 ? '+' : ''}${cambio}%</td>`;
          } else {
            html += `<td style="text-align:right">—</td>`;
          }
          html += `</tr>`;
        }
        // Fila total cantón
        html += `<tr style="font-weight:700;border-top:2px solid var(--line)"><td>${nombre}</td>`;
        for (const yr of clave) html += `<td style="text-align:right">${fmt(Math.round(totCanton[yr] || 0))}</td>`;
        if (t19 && t50) {
          const cambio = ((t50 - t19) / t19 * 100).toFixed(1);
          html += `<td style="text-align:right">${cambio > 0 ? '+' : ''}${cambio}%</td>`;
        }
        html += `</tr></tbody></table></div>`;
      }
    }

    // ── Proyecciones de demanda para planificación (requiere pirámides CCSS) ──
    // Esta fuente se pide siempre desde que carga la página (ver arriba); normalmente ya está
    // lista, y si no, llega sola en un momento y la sección se completa sin que el usuario haga nada.
    if (!datosCCSSPir) {
      html += tituloSec(IC.plan, 'Proyecciones de demanda para planificación');
      html += defSec('Demanda proyectada de servicios según la pirámide de edad: escuelas, salud, vivienda nueva ' +
        'y ratio de dependencia. Fuente: CCSS — Dashboard de Población Adscrita 2019–2050.');
      if (datosCCSSPirError) {
        html += `<div class="inec-cargando">
          <span class="ico-tit" style="color:var(--bad)">${IC.carga}</span>
          No se pudo cargar esta sección. <a href="#" onclick="reintentarPiramidesCCSS();return false" style="color:var(--accent)">Reintentar</a>
        </div>`;
      } else {
        html += `<div class="inec-cargando"><span class="ico-tit">${IC.carga}</span> Cargando proyecciones de demanda…</div>`;
      }
    }

    html += defSec('Fuentes generales de esta pestaña: INEC — Estimaciones y Proyecciones 2022 ' +
      '(Cuadro 1, 3, 7, 10, 11, 12); CCSS — Dashboard Población Adscrita 2019–2050.');

    cuerpo.innerHTML = html;

    // Si ya hay pirámides cargadas, renderizar demanda
    if (datosCCSSPir) {
      _renderDemandaFutura(nombre);
    }
  }

  // Renderiza la sección de proyecciones de demanda directamente en el DOM
  function _renderDemandaFutura(nombreCanton) {
    if (!datosCCSSPir) return;

    // Grupos de la pirámide: ['0-4','5-9','10-14',...,'90+'] → índices 0-18
    // Niños 0-14: índices 0,1,2  |  Jóvenes 15-24: índices 3,4
    // Adultos formación hogar 25-39: índices 5,6,7  |  Adultos mayores 65+: índices 13-18
    const GRP = datosCCSSPir.grupos; // ['0-4','5-9',...]
    const idx014 = [0, 1, 2];
    const idx1524 = [3, 4];
    const idx2539 = [5, 6, 7];
    const idx65p = GRP.reduce((acc, g, i) => { const a = parseInt(g); if (a >= 65) acc.push(i); return acc; }, []);
    const idxActivo = GRP.reduce((acc, g, i) => { const a = parseInt(g); if (a >= 15 && a < 65) acc.push(i); return acc; }, []);

    const distsCCSSPir = datosCCSSPir.distritos.filter(d => d.canton === nombreCanton);
    if (!distsCCSSPir.length) return;

    // Sumar pirámide del cantón para años clave
    const aniosDem = [2025, 2030, 2035, 2040, 2045, 2050];
    const pirCanton = {}; // { 2025: [sum0, sum1, ...sum18], ... }
    const totalesAnio = {};
    for (const yr of aniosDem) {
      const yrStr = String(yr);
      const sumGrupos = new Array(GRP.length).fill(0);
      let tot = 0;
      for (const d of distsCCSSPir) {
        const serie = d.series && d.series[yrStr];
        if (!serie || !serie.pir) continue;
        for (let i = 0; i < GRP.length; i++) sumGrupos[i] += (serie.pir[i] || 0);
        tot += serie.pob || 0;
      }
      pirCanton[yr] = sumGrupos;
      totalesAnio[yr] = tot || sumGrupos.reduce((s, x) => s + x, 0);
    }

    // Calcular indicadores por año
    const sumIdx = (arr, idxList) => idxList.reduce((s, i) => s + (arr[i] || 0), 0);
    const demanda = {};
    for (const yr of aniosDem) {
      const pir = pirCanton[yr];
      const tot = totalesAnio[yr] || 1;
      const ninos = sumIdx(pir, idx014);
      const jovenes = sumIdx(pir, idx1524);
      const form = sumIdx(pir, idx2539);     // cohorte formación de hogar
      const adultosMay = sumIdx(pir, idx65p);
      const activos = sumIdx(pir, idxActivo);
      const dependientes = ninos + adultosMay;
      demanda[yr] = {
        pob: tot,
        ninos,         // demanda educación + cuido
        jovenes,       // demanda educación superior + empleo inicial
        form,          // demanda vivienda nueva
        adultosMay,    // demanda servicios salud + vivienda asistida
        activos,
        dependientes,
        ratio_dep: activos > 0 ? (dependientes / activos * 100) : 0,
        pct_014: tot > 0 ? (ninos / tot * 100) : 0,
        pct_65p: tot > 0 ? (adultosMay / tot * 100) : 0,
        pct_form: tot > 0 ? (form / tot * 100) : 0,
      };
    }

    const hoy = new Date().getFullYear();
    const fmt2 = (v, dec) => v == null ? '—' : Number(v).toLocaleString('es-CR', { maximumFractionDigits: dec ?? 0 });

    let bloque = tituloSec(IC.plan, `Proyecciones de demanda para planificación · ${nombreCanton}`);
    bloque += defSec('Calculado repartiendo la pirámide de edad CCSS 2019–2050 en los grupos que más pesan para ' +
      'servicios públicos (escuelas, vivienda nueva, salud). <strong>Años con borde de color</strong> = proyección CCSS.');

    // Tarjetas del ratio de dependencia (dependientes por cada 100 personas en edad activa)
    bloque += `<div class="inec-grid">`;
    for (const yr of aniosDem) {
      const d = demanda[yr];
      if (!d) continue;
      const esProy = yr > hoy;
      const ratioColor = d.ratio_dep > 55 ? 'var(--bad)' : d.ratio_dep > 42 ? 'var(--warn)' : 'var(--ok)';
      bloque += `<div class="inec-card${esProy ? ' proy' : ''}">
        <div class="inec-val" style="font-size:1.4em;color:${ratioColor}">${d.ratio_dep.toFixed(1)}</div>
        <div class="inec-label">Ratio depend. ${yr}${esProy ? ' (proy.)' : ''}</div>
        <div class="inec-sub" style="font-size:.8em;margin-top:3px">
          Dependientes por cada 100 activos
        </div>
      </div>`;
    }
    bloque += `</div>`;
    bloque += `<div class="inec-leyenda">
      <span class="pt"><i style="background:var(--ok)"></i>&lt;42 sostenible</span>
      <span class="pt"><i style="background:var(--warn)"></i>42–55 en transición</span>
      <span class="pt"><i style="background:var(--bad)"></i>&gt;55 presión alta sobre servicios públicos</span>
    </div>`;

    // Tabla principal de indicadores — cada grupo en una sola fila (el % va como línea
    // secundaria dentro de la misma celda, no como una fila aparte que antes quedaba suelta).
    bloque += `<div style="overflow-x:auto"><table class="inec-tabla">
      <thead><tr>
        <th>Indicador</th>`;
    for (const yr of aniosDem) bloque += `<th style="text-align:right">${yr}${yr > hoy ? ' ★' : ''}</th>`;
    bloque += `</tr></thead><tbody>`;

    const filas = [
      { ic: IC.nino, label: 'Niños 0–14', nota: 'demanda de cuido y escuela', key: 'ninos', pctKey: 'pct_014' },
      { ic: IC.grad, label: 'Jóvenes 15–24', nota: 'empleo y educación superior', key: 'jovenes' },
      { ic: IC.edif, label: 'Cohorte 25–39', nota: 'formación de hogar, vivienda nueva', key: 'form', pctKey: 'pct_form' },
      { ic: IC.mayor, label: 'Adultos mayores 65+', nota: 'salud y vivienda asistida', key: 'adultosMay', pctKey: 'pct_65p' },
      { ic: IC.balanza, label: 'Ratio de dependencia', nota: 'dependientes / activos × 100', key: 'ratio_dep', dec: 1 },
    ];

    for (const fila of filas) {
      bloque += `<tr><td><span class="fila-ico"><span class="ico-tit">${fila.ic}</span>` +
        `<span>${fila.label}<br><span class="sub">${fila.nota}</span></span></span></td>`;
      let prev = null;
      for (const yr of aniosDem) {
        const val = demanda[yr] ? demanda[yr][fila.key] : null;
        const valPct = fila.pctKey && demanda[yr] ? demanda[yr][fila.pctKey] : null;
        let arrow = '';
        if (prev != null && val != null) {
          arrow = val > prev * 1.02 ? ' <span style="color:var(--ok)">↑</span>' :
                  val < prev * 0.98 ? ' <span style="color:var(--bad)">↓</span>' : '';
        }
        const str = val == null ? '—' : fila.key === 'ratio_dep' ? val.toFixed(fila.dec || 1) : fmt2(Math.round(val));
        bloque += `<td style="text-align:right">${str}${arrow}` +
          (valPct != null ? `<div class="sub">${valPct.toFixed(1)} % de la población</div>` : '') + `</td>`;
        prev = val;
      }
      bloque += `</tr>`;
    }
    bloque += `</tbody></table></div>`;
    bloque += `<div class="inec-def">★ = año proyectado por CCSS.</div>`;

    // Interpretación automática
    const d25 = demanda[2025], d50 = demanda[2050];
    if (d25 && d50) {
      const cambNinos = ((d50.ninos - d25.ninos) / d25.ninos * 100).toFixed(1);
      const cambMay   = ((d50.adultosMay - d25.adultosMay) / d25.adultosMay * 100).toFixed(1);
      const cambForm  = ((d50.form - d25.form) / d25.form * 100).toFixed(1);
      bloque += `<div class="inec-nota">
        <div class="tit"><span class="ico-tit">${IC.lupa}</span>Lectura para planificación territorial (2025 → 2050)</div>
        <ul>
          <li>Niños 0–14: <strong>${d25.ninos.toLocaleString('es-CR')} → ${d50.ninos.toLocaleString('es-CR')}</strong> (${cambNinos > 0 ? '+' : ''}${cambNinos}%) —
            ${parseFloat(cambNinos) < -15 ? 'se libera capacidad en escuelas; oportunidad de reconvertir instalaciones educativas' :
              parseFloat(cambNinos) > 15 ? 'crecimiento de demanda escolar; prever nuevos centros y cuido' : 'demanda escolar relativamente estable'}.
          </li>
          <li>Adultos mayores 65+: <strong>${d25.adultosMay.toLocaleString('es-CR')} → ${d50.adultosMay.toLocaleString('es-CR')}</strong> (${cambMay > 0 ? '+' : ''}${cambMay}%) —
            ${parseFloat(cambMay) > 50 ? 'envejecimiento acelerado; prever EBAIS reforzados, hogares diurnos y vivienda accesible' :
              parseFloat(cambMay) > 20 ? 'crecimiento moderado de adultos mayores; reforzar servicios de salud preventiva' : 'presión baja sobre servicios para adultos mayores'}.
          </li>
          <li>Cohorte de vivienda 25–39: <strong>${d25.form.toLocaleString('es-CR')} → ${d50.form.toLocaleString('es-CR')}</strong> (${cambForm > 0 ? '+' : ''}${cambForm}%) —
            ${parseFloat(cambForm) < -20 ? 'contracción fuerte de la demanda de vivienda nueva; revisar cuotas de densificación' :
              parseFloat(cambForm) > 10 ? 'presión sostenida sobre mercado de vivienda nueva' : 'demanda de vivienda relativamente estable'}.
          </li>
          <li>Ratio de dependencia: <strong>${d25.ratio_dep.toFixed(1)} → ${d50.ratio_dep.toFixed(1)}</strong> —
            ${d50.ratio_dep > 55 ? 'presión fiscal alta; más personas dependientes por cada contribuyente activo' :
              d50.ratio_dep > d25.ratio_dep ? 'tendencia al envejecimiento, aunque manejable' : 'estructura demográfica mejora en el período'}.
          </li>
        </ul>
      </div>`;
    }

    // Insertar bloque en el DOM después del último hijo del cuerpo
    const cuerpo = $('inecCuerpo');
    if (cuerpo) {
      const temp = document.createElement('div');
      temp.innerHTML = bloque;
      while (temp.firstChild) cuerpo.appendChild(temp.firstChild);
    }
  }

  $('btnAtlas').addEventListener('click', async () => {
    if (!cantonSel) { avisar('Elegí un cantón primero.'); return; }
    // Seleccionar automáticamente TODOS los mapas imprimibles
    seleccion.clear();
    catalogo.instituciones.forEach((inst) => inst.mapas.forEach((m) => {
      if (sePuedeImprimir(m)) seleccion.add(m.id);
    }));
    if (!seleccion.size) { avisar('No hay mapas disponibles para generar.'); return; }
    const canton = $('selCanton').value;
    const papel = papelActual().nombre;
    document.title = `Atlas Cartográfico — Plan Regulador ${canton} ${papel}`;
    $('btnAtlas').disabled = true;
    avisar(`Preparando atlas completo: ${seleccion.size} láminas en ${papel}…`);
    await construirLaminas();
    window.print();
    $('btnAtlas').disabled = false;
  });

  $('btnImprimirVisor').addEventListener('click', imprimirVisorActual);

  $('btnAtlasPNG').addEventListener('click', async () => {
    if (!cantonSel) { avisar('Elegí un cantón primero.'); return; }
    seleccion.clear();
    catalogo.instituciones.forEach((inst) => inst.mapas.forEach((m) => {
      if (sePuedeImprimir(m)) seleccion.add(m.id);
    }));
    if (!seleccion.size) { avisar('No hay mapas disponibles para generar.'); return; }
    const canton = $('selCanton').value;
    const papel = papelActual().nombre;
    const nombreArchivo = nombreArchivoLamina('', 'Atlas ' + canton, identificadorCanton());
    $('btnAtlasPNG').disabled = true;
    // Un solo panel de progreso para todo el atlas: primero se arman las láminas (bajando
    // capas, relieve y escudos) y después se pasan a imagen. Son varios minutos, así que lo
    // importante es que en pantalla siempre se vea en qué va.
    const prog = mostrarProgreso(`Atlas completo en PNG · ${seleccion.size} láminas · ${papel}`);
    prog.paso(`Armando ${seleccion.size} láminas para ${canton}…`, '📚');
    await respirar();
    await construirLaminas(null, prog);
    await capturarLaminasPNG(nombreArchivo, prog, true); // true = empaqueta el atlas en .zip
    $('btnAtlasPNG').disabled = false;
  });

  $('btnVisorPNG').addEventListener('click', exportarVisorPNG);

  // La Matriz PR (inventario normativo: bloques/mapas, insumos I01-I32, geoservicios) ya
  // no vive aquí — se mudó al admin de toda la familia (planoexactocr.com/admin.html), que
  // la lee de /api/matriz y se sincroniza sola con el índice maestro (ver
  // scripts/sincronizar_matriz_pr.py). Lo que hacía este módulo (construirMatrizPr,
  // pintarResumenMatriz, mprEsc, mprPill, vistaMatrizMapas/Insumos/Visores) quedó portado
  // ahí, en el commit que lo quitó de acá.

  // Última línea a propósito: acá ya existen TODAS las constantes del archivo, así que la
  // vista de arranque puede dibujarse sin toparse con una a medio declarar (ver scriptListo).
  marcarScriptListo();
})();
