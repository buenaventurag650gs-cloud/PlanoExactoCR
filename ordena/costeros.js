/* ORDENA — índice buscable de planes reguladores costeros.
 *
 * Los datos salen de datos/costeros.json, que es el inventario leído del sitio del ICT. La
 * página existe porque esa información hoy está viva pero inservible: para saber si Tamarindo
 * tiene plan hay que abrir un acordeón por provincia, otro por cantón y una pestaña por sector.
 *
 * Igual que en el resto de ORDENA, acá no se afirma vigencia que no se haya confirmado. Un
 * sector que el ICT publica sin decir desde cuándo rige se muestra como "sin confirmar", no
 * como vigente.
 */
(function () {
  "use strict";

  var DATOS = null, PLANOS = [];
  // El mapa y sus marcadores (por clave de búsqueda r.k) quedan a mano del módulo para que
  // cada tarjeta de resultado pueda abrir "Ver en el mapa" sin rehacer el mapa.
  var MAPA = null, MARCADORES = {};

  function texto(el, t) { el.appendChild(document.createTextNode(t)); }

  // Quita tildes y signos para que "Sámara" encuentre a "Samara" y al revés.
  // Los cantones vienen en mayúsculas desde el inventario (SANTA CRUZ). Capitalizar solo la
  // primera letra daba "Santa cruz": hay que hacerlo palabra por palabra, dejando en minúscula
  // las partículas que van así en los nombres propios ("La Cruz", "Montes de Oca").
  var MINUSCULAS = ["de", "del", "la", "las", "los", "y"];
  // Dos cantones están guardados sin tilde en el inventario y no hay forma de reponérsela
  // por regla: se corrigen a mano.
  var CON_TILDE = { "POCOCI": "Pococí", "LIMON": "Limón" };
  function bonito(s) {
    if (CON_TILDE[s]) return CON_TILDE[s];
    return String(s || "").toLowerCase().split(/\s+/).map(function (w, i) {
      if (i > 0 && MINUSCULAS.indexOf(w) !== -1) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join(" ");
  }

  function clave(s) {
    return (s || "").toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ").trim();
  }

  var ESTADOS = {
    vigente:                  { etq: "Vigente",                  cls: "ok",   ayuda: "Se confirmó que rige, con su publicación." },
    vigente_segun_ict:        { etq: "Publicado en La Gaceta",    cls: "ok",   ayuda: "El ICT publica su Gaceta, así que está publicado; falta leerla para sacar número y fecha." },
    propuesta:                { etq: "Propuesta",                 cls: "warn", ayuda: "El ICT lo publica como propuesta: todavía no es un plan aprobado." },
    revisar_si_fue_derogado:  { etq: "Puede estar sustituido",    cls: "warn", ayuda: "Hay un plan posterior que pudo haberlo reemplazado." },
    derogado:                 { etq: "Derogado",                  cls: "bad",  ayuda: "Se confirmó contra SINALEVI que fue derogado o anulado: ya no rige." },
    sin_confirmar:            { etq: "Sin confirmar",             cls: "mut",  ayuda: "El ICT publica el documento pero no aclara desde cuándo rige." }
  };

  function aplanar(d) {
    var out = [];
    Object.keys(d.cantones || {}).forEach(function (canton) {
      var c = d.cantones[canton];
      (c.sectores || []).forEach(function (s) {
        out.push({
          canton: canton,
          cantonCod: c.cantonCod,
          sector: s.sector,
          nombreICT: s.nombreICT || null,
          integral: !!s.integral,
          estado: s.estado,
          gaceta: s.gaceta,
          docs: s.documentosICT || [],
          enlaces: s.documentos || [],
          // la bitácora interna de verificación va después de "||" y no se muestra
          nota: (s.nota || "").split("||")[0].trim(),
          ubicacion: s.ubicacion || null,
          k: clave(canton + " " + s.sector + " " + (s.nombreICT || "") + " " + (s.documentosICT || []).join(" "))
        });
      });
    });
    return out;
  }

  function tarjeta(r) {
    var li = document.createElement("li");
    li.className = "cos-item";

    var cab = document.createElement("div");
    cab.className = "cos-cab";
    var b = document.createElement("b");
    texto(b, r.sector);
    cab.appendChild(b);

    var est = ESTADOS[r.estado] || ESTADOS.sin_confirmar;
    var chip = document.createElement("span");
    chip.className = "cos-chip " + est.cls;
    chip.title = est.ayuda;
    texto(chip, est.etq);
    cab.appendChild(chip);

    if (r.integral) {
      var pri = document.createElement("span");
      pri.className = "cos-chip pri";
      pri.title = "Plan regulador integral: cubre varias playas de un mismo tramo de costa.";
      texto(pri, "Integral");
      cab.appendChild(pri);
    }
    li.appendChild(cab);

    var don = document.createElement("p");
    don.className = "mut cos-donde";
    texto(don, "Cantón de " + bonito(r.canton));
    li.appendChild(don);

    if (r.gaceta) {
      var g = document.createElement("p");
      g.className = "cos-gaceta";
      texto(g, r.gaceta);
      li.appendChild(g);
    }
    if (r.nota) {
      var n = document.createElement("p");
      n.className = "mut";
      texto(n, r.nota);
      li.appendChild(n);
    }
    if (r.docs.length) {
      var d = document.createElement("p");
      d.className = "mut cos-docs";
      texto(d, "El ICT publica: " + r.docs.join("; ") + ".");
      li.appendChild(d);
    }
    r.enlaces.forEach(function (e) {
      var a = document.createElement("a");
      a.href = e.url; a.target = "_blank"; a.rel = "noopener";
      a.className = "cos-enlace";
      texto(a, e.titulo + " →");
      li.appendChild(a);
    });

    // Dónde está: no hay polígono de ningún PRC todavía, pero si el sector ya tiene un punto
    // (aunque sea aproximado, por nombre) se puede decir dónde, no solo listarlo sin ubicar.
    var loc = document.createElement("p");
    loc.className = "mut cos-ubicacion";
    if (r.ubicacion) {
      var aproxLoc = r.ubicacion.precision !== "playa";
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cos-ver-mapa";
      btn.innerHTML = '<span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-7.6 7-12.5A7 7 0 1 0 5 8.5C5 13.4 12 21 12 21z"/><circle cx="12" cy="8.5" r="2.4"/></svg></span>';
      btn.appendChild(document.createTextNode(aproxLoc ? "Ver ubicación aproximada en el mapa" : "Ver en el mapa"));
      btn.addEventListener("click", function () { verEnMapa(r); });
      loc.appendChild(btn);
      if (aproxLoc) {
        var nota2 = document.createElement("span");
        texto(nota2, " — aproximada: no se encontró el nombre exacto, se usó el centro del cantón.");
        loc.appendChild(nota2);
      }
    } else {
      texto(loc, "Todavía no se pudo ubicar este sector en el mapa.");
    }
    li.appendChild(loc);

    return li;
  }

  // Centra el mapa en el punto del sector y abre su popup: para que "decir dónde está" sea
  // un clic desde la tarjeta, no solo un punto de color que hay que encontrar en el mapa de
  // arriba a simple vista.
  function verEnMapa(r) {
    if (!r.ubicacion) return;
    var seccion = document.querySelector(".mapa-costero");
    if (seccion) seccion.scrollIntoView({ behavior: "smooth", block: "center" });
    if (!MAPA) return;
    MAPA.setView([r.ubicacion.lat, r.ubicacion.lon], 13);
    var m = MARCADORES[r.k];
    if (m) setTimeout(function () { m.openPopup(); }, 380);
  }

  function buscar(q) {
    var res = document.getElementById("resultados");
    var todos = document.getElementById("todos");
    var cont = document.getElementById("contador");
    res.innerHTML = "";

    var k = clave(q);
    if (!k) {
      todos.hidden = false;
      cont.textContent = PLANOS.length + " sectores con plan regulador costero, en " +
        Object.keys(DATOS.cantones).length + " cantones.";
      return;
    }
    todos.hidden = true;

    var hits = PLANOS.filter(function (r) { return r.k.indexOf(k) !== -1; });
    cont.textContent = hits.length === 0 ? "" :
      hits.length === 1 ? "1 sector encontrado." : hits.length + " sectores encontrados.";

    if (!hits.length) {
      var vacio = document.createElement("div");
      vacio.className = "cos-vacio";
      var p1 = document.createElement("p");
      p1.innerHTML = '<span class="ic" aria-hidden="true" style="margin-right:6px;vertical-align:-3px">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
        '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg></span>';
      p1.appendChild(document.createTextNode("No aparece ningún sector con ese nombre."));
      vacio.appendChild(p1);

      var vc = vacioConocido(q);
      if (vc) {
        var p2b = document.createElement("p");
        texto(p2b, "Se investigó, y no es que falte el dato: " + vc.porQue);
        vacio.appendChild(p2b);
      } else {
        var p2 = document.createElement("p");
        p2.className = "mut";
        texto(p2, "Que no aparezca puede querer decir dos cosas muy distintas: que esa playa no " +
          "tiene plan regulador costero, o que lo tiene con otro nombre. El ICT nombra los sectores " +
          "por tramo de costa y no siempre por la playa más conocida: Cabuya y Montezuma van juntas, " +
          "y Zancudo aparece como Punta Zancudo. Pruebe con el cantón o con una playa vecina.");
        vacio.appendChild(p2);
      }
      res.appendChild(vacio);
      return;
    }

    var ul = document.createElement("ul");
    ul.className = "cos-lista";
    hits.forEach(function (r) { ul.appendChild(tarjeta(r)); });
    res.appendChild(ul);
  }

  function pintarTodos() {
    var cont = document.getElementById("todos");
    cont.innerHTML = "";
    var h2 = document.createElement("h2");
    h2.innerHTML = '<span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M2 17c1.5-2 3.5-2 5 0s3.5 2 5 0 3.5-2 5 0 3.5 2 5 0"/><path d="M2 11.5c1.5-2 3.5-2 5 0s3.5 2 5 0 3.5-2 5 0 3.5 2 5 0"/></svg></span>';
    h2.appendChild(document.createTextNode("Todos los sectores, por cantón"));
    cont.appendChild(h2);

    Object.keys(DATOS.cantones).sort().forEach(function (canton) {
      var secs = PLANOS.filter(function (r) { return r.canton === canton; });
      if (!secs.length) return;
      var det = document.createElement("details");
      det.className = "cos-canton";
      var sum = document.createElement("summary");
      var b = document.createElement("b");
      texto(b, bonito(canton));
      sum.appendChild(b);
      var n = document.createElement("span");
      n.className = "mut";
      texto(n, " — " + secs.length + (secs.length === 1 ? " sector" : " sectores"));
      sum.appendChild(n);
      det.appendChild(sum);
      var ul = document.createElement("ul");
      ul.className = "cos-lista";
      secs.forEach(function (r) { ul.appendChild(tarjeta(r)); });
      det.appendChild(ul);
      cont.appendChild(det);
    });
  }

  var COLOR_ESTADO = { ok: "#3f6b36", warn: "#9a6a1f", bad: "#9a4a2f", mut: "#7a7467" };

  // Búsquedas que no dan resultado a propósito: no falta el dato, se investigó y no hay PRC
  // (o lo suyo es otro instrumento legal distinto). Ver vaciosConocidos en costeros.json.
  var VACIOS_CONOCIDOS = [
    { patrones: ["jaco", "jacó"], clave: "jaco" },
    { patrones: ["papagayo", "culebra", "panama guanacaste", "bahia culebra", "bahía culebra"], clave: "papagayoLiberia" }
  ];
  function vacioConocido(q) {
    var qk = clave(q);
    if (!qk) return null;
    var match = VACIOS_CONOCIDOS.find(function (v) {
      return v.patrones.some(function (p) { return clave(p) === qk || qk.indexOf(clave(p)) !== -1; });
    });
    if (!match) return null;
    var v = (DATOS.vaciosConocidos || {})[match.clave];
    return v || null;
  }

  function esc(s) { return String(s == null ? "" : s).replace(/[<>&]/g, function (c) { return c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&amp;"; }); }

  // Contenido del popup de un punto: el nombre, el estado y, si se tienen, los enlaces
  // directos a la cartografía y el texto normativo de ESE sector (r.enlaces, del campo
  // "documentos" de costeros.json). Cuando no hay enlace directo pero el ICT sí dice qué
  // publica (r.docs), se muestra el título igual, sin inventar un enlace que no se tiene.
  function popupSector(r, aprox) {
    var html = "<b>" + esc(r.sector) + "</b><br>" + esc(bonito(r.canton).trim());
    var e = ESTADOS[r.estado] || ESTADOS.sin_confirmar;
    html += " · " + esc(e.etq);
    if (aprox) html += "<br><span style=\"opacity:.7\">Ubicación aproximada (centro del cantón)</span>";
    if (r.enlaces && r.enlaces.length) {
      html += "<br>" + r.enlaces.map(function (en) {
        return "<a href=\"" + esc(en.url) + "\" target=\"_blank\" rel=\"noopener\">" + esc(en.titulo) + " →</a>";
      }).join("<br>");
    } else if (r.docs && r.docs.length) {
      html += "<br><span class=\"mut\">Publica el ICT: " + esc(r.docs.join("; ")) + " (sin enlace directo propio; ver ficha).</span>";
    }
    return html;
  }

  // Al hacer clic en un punto, además de abrir el popup con los enlaces que haya, se lleva
  // la búsqueda a ese sector y se desplaza a su ficha completa: así un clic en el mapa
  // siempre termina en el detalle (nota, documentos, gaceta), no solo en el punto.
  function irAFicha(r) {
    var caja = document.getElementById("q");
    if (!caja) return;
    caja.value = r.sector;
    buscar(r.sector);
    var res = document.getElementById("resultados");
    if (res) res.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function pintarMapa(filas) {
    var cont = document.getElementById("mapaCostero");
    if (!cont || typeof L === "undefined") return;

    // Zoom arriba a la derecha, igual que en el mapa nacional (index.html): mismo lenguaje de
    // controles en las dos páginas, no solo el mismo color de punto.
    var mapa = L.map(cont, { scrollWheelZoom: false, zoomControl: false, attributionControl: true });
    MAPA = mapa;
    L.control.zoom({ position: "topright" }).addTo(mapa);
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
      attribution: "&copy; Esri · Ubicaciones: OpenStreetMap (Nominatim) · Estado: ICT / SINALEVI",
      maxZoom: 16,
      maxNativeZoom: 16
    }).addTo(mapa);

    var puntos = [];
    filas.forEach(function (r) {
      if (!r.ubicacion) return;
      var e = ESTADOS[r.estado] || ESTADOS.sin_confirmar;
      var color = COLOR_ESTADO[e.cls] || COLOR_ESTADO.mut;
      var aprox = r.ubicacion.precision !== "playa";
      var marcador = L.circleMarker([r.ubicacion.lat, r.ubicacion.lon], {
        radius: aprox ? 6 : 7,
        color: aprox ? "rgba(0,0,0,.45)" : "#24201b",
        weight: aprox ? 1.5 : 1,
        dashArray: aprox ? "3 2" : null,
        fillColor: color,
        fillOpacity: aprox ? 0.45 : 0.9
      });
      marcador.bindPopup(popupSector(r, aprox));
      marcador.on("click", function () { irAFicha(r); });
      marcador.addTo(mapa);
      MARCADORES[r.k] = marcador;
      puntos.push([r.ubicacion.lat, r.ubicacion.lon]);
    });

    if (puntos.length) {
      try { mapa.fitBounds(puntos, { padding: [18, 18], maxZoom: 11 }); }
      catch (e) { mapa.setView([9.9, -84.5], 7); }
    } else {
      mapa.setView([9.9, -84.5], 7);
    }
  }

  function pintarRegimenes() {
    var cont = document.getElementById("regimenes");
    if (!cont) return;
    cont.innerHTML = "";
    var reg = DATOS.regimenesEspeciales;
    if (!reg) return;

    var h2 = document.createElement("h2");
    h2.innerHTML = '<span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M12 3v18"/><path d="M5 7h14"/><path d="M5 7 2 13a3 3 0 0 0 6 0z"/><path d="M19 7l-3 6a3 3 0 0 0 6 0z"/><path d="M8 21h8"/></svg></span>';
    h2.appendChild(document.createTextNode("Otras leyes especiales de la ZMT"));
    cont.appendChild(h2);

    var p = document.createElement("p");
    texto(p, "No toda la costa que no aparece en esta página es un vacío de datos. Estas franjas tienen " +
      "su propia ley, aparte del plan regulador costero de la Ley 6043, así que ORDENA no las mezcla con " +
      "un PRC ni las muestra como si les faltara uno.");
    cont.appendChild(p);

    var ul = document.createElement("ul");
    var claves = ["ciudadesCosteras", "poloTuristicoPapagayo", "zonaUrbanaLitoral", "patrimonioNaturalDelEstado",
      "dominioPortuario", "marinasTuristicas", "reservasIndigenas", "propiedadesInscritas"];
    claves.forEach(function (clavex) {
      var r = reg[clavex];
      if (!r) return;
      var li = document.createElement("li");
      var b = document.createElement("b");
      texto(b, r.nombre);
      li.appendChild(b);
      if (r.lugares && r.lugares.length) {
        li.appendChild(document.createTextNode(" — " + r.lugares.join("; ")));
      }
      var pComo = document.createElement("p");
      pComo.className = "mut";
      texto(pComo, r.comoFunciona + (r.base ? " (" + r.base + ")" : ""));
      li.appendChild(pComo);
      ul.appendChild(li);
    });
    cont.appendChild(ul);
  }

  // Catálogo de tipos de zona de un PRC (datos/costeros.json, zonificacionPRC): lo fija el
  // Manual ICT+INVU para todo el país, no cada sector — por eso se muestra una sola vez, aparte
  // del detalle sector por sector, que todavía no dice qué zonas tiene cada PRC en concreto.
  function pintarZonificacion() {
    var cont = document.getElementById("zonificacion");
    if (!cont) return;
    cont.innerHTML = "";
    var z = DATOS.zonificacionPRC;
    if (!z) return;

    var h2 = document.createElement("h2");
    h2.innerHTML = '<span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M3 3h7v7H3z"/><path d="M14 3h7v7h-7z"/><path d="M14 14h7v7h-7z"/><path d="M3 14h7v7H3z"/></svg></span>';
    h2.appendChild(document.createTextNode("Qué significan los códigos de zona"));
    cont.appendChild(h2);

    var p = document.createElement("p");
    texto(p, "Estos son los únicos tipos de zona que puede tener un plan regulador costero: los fija, " +
      "para todo el país, el Manual para la Elaboración de Planes Reguladores Costeros del ICT e INVU. " +
      "Cada PRC elige cuáles usar y dónde, pero no inventa códigos nuevos. Todavía no tenemos, sector por " +
      "sector, cuáles de estas zonas usa cada PRC en concreto.");
    cont.appendChild(p);

    var detZ = document.createElement("details");
    var sumZ = document.createElement("summary");
    texto(sumZ, "Ver el catálogo completo (" + z.aptitudTuristica.length + " zonas de aptitud turística)");
    detZ.appendChild(sumZ);

    var ulZ = document.createElement("ul");
    ulZ.className = "gacetas-lista";
    z.aptitudTuristica.forEach(function (zz) {
      var li = document.createElement("li");
      var b = document.createElement("b");
      texto(b, zz.codigo + " — " + zz.nombre);
      li.appendChild(b);
      var pz = document.createElement("p");
      pz.className = "mut";
      texto(pz, zz.descripcion + " (" + zz.grupo + ")");
      li.appendChild(pz);
      ulZ.appendChild(li);
    });
    detZ.appendChild(ulZ);
    cont.appendChild(detZ);

    if (z.inconsistenciaDelManual) {
      var avisoZ = document.createElement("p");
      avisoZ.className = "mut";
      texto(avisoZ, z.inconsistenciaDelManual);
      cont.appendChild(avisoZ);
    }
  }

  function pintarFuentes() {
    var cont = document.getElementById("fuentes");
    cont.innerHTML = "";
    var h2 = document.createElement("h2");
    h2.innerHTML = '<span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/></svg></span>';
    h2.appendChild(document.createTextNode("De dónde sale"));
    cont.appendChild(h2);
    var p = document.createElement("p");
    p.className = "mut";
    texto(p, "Inventario leído de la página de Zona Marítimo Terrestre del Instituto Costarricense " +
      "de Turismo" + (DATOS.actualizado ? ", al " + DATOS.actualizado : "") + ", complementado con los " +
      "reglamentos municipales publicados en el SINALEVI de la Procuraduría General de la República, " +
      "que recoge varios planes que el ICT no lista. Los documentos enlazados son del ICT.");
    cont.appendChild(p);
    var p2 = document.createElement("p");
    p2.className = "mut";
    texto(p2, "El ICT no publica la cartografía en formato SIG: solo PDF y láminas en imagen. Por eso " +
      "el mapa de arriba ubica cada sector con un punto aproximado (buscado por su nombre en " +
      "OpenStreetMap, o el centro del cantón cuando no se encontró), pero todavía no dibuja el " +
      "polígono real de ningún plan.");
    cont.appendChild(p2);
  }

  fetch("datos/costeros.json", { cache: "no-store" })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      DATOS = d;
      PLANOS = aplanar(d);
      pintarTodos();
      pintarRegimenes();
      pintarZonificacion();
      pintarFuentes();
      pintarMapa(PLANOS);
      var caja = document.getElementById("q");
      var t = null;
      caja.addEventListener("input", function () {
        clearTimeout(t);
        t = setTimeout(function () { buscar(caja.value); }, 120);
      });
      // permite llegar con ?q=tamarindo desde fuera
      var q = new URLSearchParams(location.search).get("q");
      if (q) { caja.value = q; }
      buscar(caja.value);
    })
    .catch(function (e) {
      var res = document.getElementById("resultados");
      var p = document.createElement("p");
      p.className = "mut";
      texto(p, "No se pudo cargar el inventario costero: " + e.message);
      res.appendChild(p);
    });
})();
