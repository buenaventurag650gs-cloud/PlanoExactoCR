/* pe-base.js — lector compartido de la información base de PlanoExactoCR.

   PARA QUÉ SIRVE

   Las apps de planoexactocr.com (el atlas, el calibrador de planes reguladores y escucha)
   necesitan lo mismo una y otra vez: "dame los datos de tal tema, recortados a tal cantón".
   Antes eso se programaba a mano en cada app y para cada fuente. Acá se hace una sola vez:

     - cantones.json  dice cómo se llama y se numera cada cantón (la "cédula del cantón"),
     - fuentes.json   dice de dónde sale cada dato y cómo se le pide el cantón a ese servicio,
     - este archivo   sabe hablar con los dos tipos de servicio que usan las instituciones
                      (ArcGIS y WFS) y devuelve siempre la misma forma de respuesta.

   Agregar una fuente nueva = agregar una entrada en fuentes.json. No se programa nada más.

   CÓMO SE USA

     PEBase.config({ base: '/api/base', proxy: '/api/fuente' });   // ver nota abajo
     const canton = await PEBase.canton('Santa Cruz');
     const r = await PEBase.consultar('mopt-red-vial-nacional', canton);
     // r = { ok, columnas, filas, resumen, agrupado, fuente, alcance, fecha }

   "base" es de dónde se leen cantones.json y fuentes.json. En el atlas, que vive en el mismo
   dominio, es '/data/base'. En el calibrador y en escucha, que viven en otro subdominio, es el
   endpoint propio que los reenvía ('/api/base'), para no depender de cabeceras CORS.

   "proxy" es el endpoint propio que consulta del lado del servidor las fuentes marcadas como
   acceso "proxy": las que bloquean al navegador o las que tardan tanto que conviene guardar la
   respuesta en caché. Si una app no tiene proxy, esas fuentes simplemente se reportan como no
   disponibles en vez de romper. */
(function (global) {
  'use strict';

  var cfg = { base: '/data/base', proxy: null, timeout: 15000 };
  var cache = {};           // archivos base ya cargados
  var cacheConsulta = {};   // respuestas por fuente+cantón, mientras dure la página

  function config(o) { for (var k in (o || {})) cfg[k] = o[k]; return cfg; }

  function clave(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toUpperCase().trim().replace(/\s+/g, ' ');
  }

  function conTope(url, ms) {
    var ctrl = new AbortController();
    var t = setTimeout(function () { ctrl.abort(); }, ms || cfg.timeout);
    return fetch(url, { signal: ctrl.signal }).finally(function () { clearTimeout(t); });
  }

  function archivo(nombre) {
    if (cache[nombre]) return cache[nombre];
    cache[nombre] = conTope(cfg.base + '/' + nombre + '.json')
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .catch(function (e) { delete cache[nombre]; throw e; });
    return cache[nombre];
  }

  function cantones() { return archivo('cantones').then(function (d) { return d.cantones || []; }); }
  function fuentes() { return archivo('fuentes').then(function (d) { return d.fuentes || []; }); }

  /* Mapas del atlas ligados a los entregables del MAPRIOT. Es el puente entre las láminas
     que el atlas ya dibuja por cantón y los sub-temas del diagnóstico: cada app puede
     preguntar qué mapa ilustra un punto y con qué enlace se abre centrado en el cantón. */
  function mapas() { return archivo('mapas').then(function (d) { return d.mapas || []; }); }
  function atlasURL() { return archivo('mapas').then(function (d) { return d.atlas || ''; }); }
  function mapasDe(ref) {
    // 'DAE-006.2' trae los mapas de ese punto y también los del entregable completo.
    var ent = String(ref || '').split('.')[0];
    return mapas().then(function (ms) {
      return ms.filter(function (m) {
        return (m.dae || []).some(function (d) { return d === ref || d === ent; });
      });
    });
  }
  function enlaceMapa(m, nombreCanton) {
    return archivo('mapas').then(function (d) {
      return (d.atlas || '') + '?canton=' + encodeURIComponent(nombreCanton || '')
        + '&mapa=' + encodeURIComponent((m && m.id) || m);
    });
  }

  // Devuelve la cédula de un cantón, aceptando el nombre escrito de cualquier forma o el código.
  function canton(nombreOcodigo) {
    var q = clave(nombreOcodigo);
    return cantones().then(function (lista) {
      for (var i = 0; i < lista.length; i++) {
        var c = lista[i];
        if (c.cod === String(nombreOcodigo).trim() || c.clave === q) return c;
        if ((c.alias || []).some(function (a) { return clave(a) === q; })) return c;
      }
      return null;
    });
  }

  function fuente(id) {
    return fuentes().then(function (lista) {
      for (var i = 0; i < lista.length; i++) if (lista[i].id === id) return lista[i];
      return null;
    });
  }

  // Fuentes que alimentan un entregable ('DAE-006') o un punto suyo ('DAE-006.2').
  function fuentesDe(ref) {
    return fuentes().then(function (lista) {
      return lista.filter(function (f) {
        return (f.dae || []).some(function (d) { return d === ref || d.indexOf(ref + '.') === 0; });
      });
    });
  }

  // El valor con el que hay que nombrar al cantón ante cada servicio.
  function valorFiltro(forma, ficha) {
    if (forma === 'cod' || forma === 'codTexto') return ficha.cod;
    if (forma === 'clave') return ficha.clave;
    if (forma === 'nombre') return ficha.nombre;
    // "mayusculas_sin_tilde": alguna capa de la ARESEP guarda el cantón en mayúsculas pero
    // SIN tildes (p. ej. "BELEN", no "BELÉN"); clave() ya hace exactamente esa limpieza.
    if (forma === 'mayusculas_sin_tilde') return clave(ficha.nombre);
    return ficha.nombre.toUpperCase();   // "mayusculas": con tildes, como lo guarda ARESEP
  }

  // ---- lectores, uno por tipo de servicio ----

  function leerArcgis(f, ficha) {
    var s = f.servicio, campos = (f.columnas || []).map(function (c) { return c.k; });
    var where = '1=1', extra = '';
    if (s.filtro && s.filtro.tipo === 'bbox') {
      /* Capas sin campo de cantón (los territorios indígenas, por ejemplo): se le pide al
         servicio lo que cruza el recuadro del cantón. Trae de más —lo que toca el recuadro
         sin estar en el cantón—, y eso se advierte en el alcance de la fuente. */
      if (!ficha.bbox) throw new Error('el cantón no tiene recuadro en la base');
      extra = '&geometry=' + encodeURIComponent(ficha.bbox.join(','))
        + '&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects';
    } else if (s.filtro) {
      var v = valorFiltro(s.filtro.forma, ficha);
      var lit = s.filtro.forma === 'cod' ? v : "'" + String(v).replace(/'/g, "''") + "'";
      where = s.filtro.campos.map(function (c) { return c + '=' + lit; }).join(' OR ') || '1=1';
    }
    var url = s.url + '?where=' + encodeURIComponent(where) + extra
      + '&outFields=' + encodeURIComponent(campos.length ? campos.join(',') : '*')
      + '&returnGeometry=false&f=json';
    return conTope(url).then(function (r) { return r.json(); }).then(function (j) {
      if (j.error) throw new Error(j.error.message || 'error del servicio');
      return (j.features || []).map(function (x) { return x.attributes; });
    });
  }

  function leerWfs(f, ficha) {
    var s = f.servicio, url = s.url + '?service=WFS&version=2.0.0&request=GetFeature'
      + '&typeName=' + encodeURIComponent(s.capa) + '&outputFormat=geojson';
    if (s.filtro && s.filtro.tipo === 'bbox') {
      /* Capas sin campo de cantón (áreas silvestres protegidas, por ejemplo): se pide por el
         recuadro del cantón, igual que el modo bbox de leerArcgis. GeoServer acepta el
         parámetro simplificado bbox=minx,miny,maxx,maxy,EPSG:4326 en vez de un <Filter> XML.
         Trae de más —lo que toca el recuadro sin estar en el cantón—, y eso se advierte en
         el alcance de la fuente. */
      if (!ficha.bbox) throw new Error('el cantón no tiene recuadro en la base');
      url += '&bbox=' + ficha.bbox.join(',') + ',EPSG:4326';
    } else {
      var v = valorFiltro(s.filtro.forma, ficha);
      var filtro = '<Filter>' + s.filtro.campos.map(function (c) {
        return '<PropertyIsEqualTo><ValueReference>' + c + '</ValueReference><Literal>' + v + '</Literal></PropertyIsEqualTo>';
      }).join('') + '</Filter>';
      if (s.filtro.campos.length > 1) filtro = '<Filter><Or>' + filtro.slice(8, -9) + '</Or></Filter>';
      url += '&filter=' + encodeURIComponent(filtro);
    }
    return conTope(url).then(function (r) { return r.json(); }).then(function (j) {
      if (j.exceptions) throw new Error('error del servicio');
      return (j.features || []).map(function (x) { return x.properties; });
    });
  }

  /* Fuente "overpass": igual que en el atlas (atlas/app.js), consultada DIRECTO desde el
     navegador y no por el worker — Overpass limita cuántas consultas concurrentes acepta
     por IP, y si todas las personas del sitio compartieran la IP del worker, el límite de
     una sola persona se repartiría entre todas. s.selectores es la misma sintaxis Overpass
     QL que usa el atlas (selectores separados por ";", sin el recuadro, que se agrega acá).
     Cada elemento se clasifica por la primera etiqueta que calce (comercio, oficina, taller,
     servicio o turismo) para poder agruparlos; "cnt":1 es un truco para que agrupar() (que
     solo sabe sumar un campo numérico) pueda devolver un conteo por categoría. */
  function leerOverpass(f, ficha) {
    var s = f.servicio;
    if (!ficha.bbox) throw new Error('el cantón no tiene recuadro en la base');
    var bbox = ficha.bbox, sw = bbox[1], w = bbox[0], n = bbox[3], e = bbox[2];
    var cuerpo = String(s.selectores || '').split(';').map(function (x) { return x.trim(); }).filter(Boolean)
      .map(function (sel) { return sel + '(' + sw + ',' + w + ',' + n + ',' + e + ');'; }).join('');
    var ql = '[out:json][timeout:40];(' + cuerpo + ');out tags;';
    var url = 'https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(ql);
    // Dos clasificaciones posibles según qué etiquetas trae el selector: la económica
    // (comercios, oficinas, talleres, servicios, hospedaje — la de siempre) y la de
    // facilidades comunales (deporte, salones comunales, cultura, mercados). Se elige
    // con s.clasificar para no tocar el resultado de las fuentes que ya usan esto.
    var clasificar = s.clasificar === 'comunal' ? function (t) {
      // El orden importa: "park" cae también bajo la etiqueta genérica leisure=*, así que se
      // revisa aparte y primero para no mezclarlo con canchas/gimnasios ("Deportivo"). Lo
      // mismo con las terminales: bus_station es un amenity más, pero se separa de "Servicio".
      var categoria = t.leisure === 'park' ? 'Parque'
        : t.leisure ? 'Deportivo'
          : (t.amenity === 'bus_station' || t.public_transport === 'station') ? 'Terminal de transporte'
            : t.amenity === 'marketplace' ? 'Mercado'
              : t.amenity === 'parking' ? 'Estacionamiento'
                : (t.amenity === 'community_centre' || t.amenity === 'social_facility' || t.amenity === 'townhall') ? 'Comunal'
                  : (t.amenity === 'arts_centre' || t.amenity === 'theatre' || t.amenity === 'cinema') ? 'Cultural'
                    : t.tourism === 'museum' ? 'Cultural'
                      : 'Otro';
      var subtipo = t.leisure || t.amenity || t.public_transport || t.tourism || '';
      return { categoria: categoria, subtipo: subtipo };
    } : function (t) {
      var categoria = t.shop ? 'Comercio'
        : t.office ? 'Oficina o servicio profesional'
          : t.craft ? 'Taller o pequeña industria'
            : t.amenity ? 'Servicio (restaurante, banco, combustible…)'
              : t.tourism ? 'Hospedaje'
                : 'Otro';
      var subtipo = t.shop || t.office || t.craft || t.amenity || t.tourism || '';
      return { categoria: categoria, subtipo: subtipo };
    };
    return conTope(url, 45000).then(function (r) { return r.json(); }).then(function (j) {
      return (j.elements || []).map(function (el) {
        var t = el.tags || {};
        var c = clasificar(t);
        return { categoria: c.categoria, subtipo: c.subtipo, nombre: t.name || '', cnt: 1 };
      });
    });
  }

  /* Fuente "archivo": datos ya repartidos por cantón en un archivo propio de la base
     (d-<nombre>.json, con una clave por código de cantón). Sirve para lo que no tiene un
     servicio en vivo que consultar —las sedes de la CCSS, el censo del INEC— y se regenera
     con un script del repositorio. */
  function leerArchivo(f, ficha) {
    return archivo(f.servicio.archivo).then(function (d) {
      var x = d.por_canton && d.por_canton[ficha.cod];
      // El valor puede ser la lista de filas, o { filas, resumen } cuando el archivo trae
      // también sus propios totales ya calculados (población, estructura por edad).
      return x || [];
    });
  }

  // ---- armado de la respuesta ----

  function num(v) { var n = typeof v === 'number' ? v : parseFloat(v); return isFinite(n) ? n : null; }

  function armar(f, filas, resumenPropio) {
    var cols = f.columnas || [];
    if (f.orden && f.orden.k) {
      var k = f.orden.k, desc = f.orden.dir === 'desc';
      filas = filas.slice().sort(function (a, b) {
        var x = num(a[k]), y = num(b[k]);
        if (x != null && y != null) return desc ? y - x : x - y;
        return String(a[k] || '').localeCompare(String(b[k] || ''), 'es') * (desc ? -1 : 1);
      });
    }
    var resumen = (f.resumen || []).map(function (r) {
      if (r.op === 'conteo') return { t: r.t, v: filas.length };
      if (r.op === 'distintos') {
        var s = {}; filas.forEach(function (x) { if (x[r.k]) s[String(x[r.k]).trim()] = 1; });
        return { t: r.t, v: Object.keys(s).length };
      }
      if (r.op === 'contar') {
        return { t: r.t, v: filas.filter(function (x) { return x[r.k] === r.v; }).length };
      }
      if (r.op === 'max' || r.op === 'min') {
        var vals = filas.map(function (x) { return num(x[r.k]); }).filter(function (n) { return n != null; });
        if (!vals.length) return { t: r.t, v: '—' };
        var v = r.op === 'max' ? Math.max.apply(null, vals) : Math.min.apply(null, vals);
        return { t: r.t, v: v.toFixed(r.dec == null ? 2 : r.dec) };
      }
      if (r.op === 'suma') {
        var tot = filas.reduce(function (a, x) { return a + (num(x[r.k]) || 0); }, 0);
        return { t: r.t, v: tot.toFixed(r.dec == null ? 2 : r.dec) };
      }
      return { t: r.t, v: '—' };
    });
    if (resumenPropio) resumen = resumen.concat(resumenPropio.map(function (r) { return { t: r.t, v: r.v }; }));
    var agrupado = null;
    if (f.agrupar && f.agrupar.k) {
      var g = {};
      filas.forEach(function (x) {
        var key = String(x[f.agrupar.k] == null || x[f.agrupar.k] === '' ? 'Sin dato' : x[f.agrupar.k]).trim();
        if (!g[key]) g[key] = { n: 0, suma: 0 };
        g[key].n++; g[key].suma += num(x[f.agrupar.suma]) || 0;
      });
      agrupado = {
        t: f.agrupar.t || '', etiqueta: f.agrupar.k,
        filas: Object.keys(g).sort(function (a, b) { return g[b].suma - g[a].suma; })
          .map(function (k2) { return { k: k2, n: g[k2].n, suma: g[k2].suma.toFixed(f.agrupar.dec == null ? 2 : f.agrupar.dec) }; })
      };
    }
    return {
      ok: true, id: f.id, titulo: f.titulo, columnas: cols, filas: filas,
      resumen: resumen, agrupado: agrupado, fuente: f.fuenteTexto,
      alcance: f.alcance || '', fecha: Date.now()
    };
  }

  /* Consulta una fuente para un cantón. Nunca lanza: si algo falla devuelve
     { ok:false, error } para que la app pueda mostrarlo y ofrecer reintentar. */
  function consultar(fuenteId, ficha, opciones) {
    var op = opciones || {};
    var ck = fuenteId + '|' + (ficha && ficha.cod);
    if (!op.refrescar && cacheConsulta[ck]) return Promise.resolve(cacheConsulta[ck]);
    return fuente(fuenteId).then(function (f) {
      if (!f) throw new Error('fuente no catalogada: ' + fuenteId);
      if (!ficha) throw new Error('falta el cantón');
      if (f.estado === 'pendiente') throw new Error('fuente declarada pero todavía no verificada');
      var p;
      if (f.acceso === 'proxy') {
        if (!cfg.proxy) throw new Error('esta fuente necesita el consultor propio de la app');
        p = conTope(cfg.proxy + '?id=' + encodeURIComponent(fuenteId) + '&canton=' + encodeURIComponent(ficha.cod), op.timeout || 45000)
          .then(function (r) { return r.json(); })
          .then(function (j) { if (j.error) throw new Error(j.error); return j.filas || []; });
      } else {
        p = (f.servicio.tipo === 'archivo' ? leerArchivo
          : f.servicio.tipo === 'wfs' ? leerWfs
            : f.servicio.tipo === 'overpass' ? leerOverpass
              : leerArcgis)(f, ficha);
      }
      return p.then(function (r) {
        return Array.isArray(r) ? armar(f, r) : armar(f, r.filas || [], r.resumen);
      });
    }).then(function (res) { cacheConsulta[ck] = res; return res; })
      .catch(function (e) {
        var res = { ok: false, id: fuenteId, error: String((e && e.message) || e), fecha: Date.now() };
        return res;
      });
  }

  global.PEBase = {
    config: config, clave: clave,
    cantones: cantones, canton: canton,
    fuentes: fuentes, fuente: fuente, fuentesDe: fuentesDe,
    mapas: mapas, mapasDe: mapasDe, enlaceMapa: enlaceMapa, atlasURL: atlasURL,
    consultar: consultar
  };
})(typeof window !== 'undefined' ? window : globalThis);
