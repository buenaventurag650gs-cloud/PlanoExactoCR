/* ORDENA — visor normativo (un cantón a la vez).

   Qué hace:
     1. lee la escala (datos/transecto.json), el catálogo de planes (datos/planes.json) y la
        tabla de zonas con sus equivalencias (datos/zonas.json);
     2. pinta una barra con los cantones de los que ya hay información, y un solo panel con
        el plan regulador del cantón elegido: mapa, barra de transecto y tabla;
     3. pide la geometría al Worker (/api/capa), que la consulta del lado del servidor contra
        el servidor de la municipalidad y la guarda un rato en caché.

   Reglas que el visor respeta siempre:
     - el código y el nombre originales se muestran primero y nunca se reemplazan;
     - una zona puede quedar SIN equivalencia, y se dibuja de un color propio;
     - un parámetro que el plan no fija dice "no determinado", nunca cero;
     - las equivalencias sin revisar por una persona se marcan con borde punteado. */
(function () {
  "use strict";

  var D = { transecto: null, planes: null, zonas: null };
  var paneles = {};
  var CACHE_INDIC = {};     // plan.id -> indicadores ya calculados, para no repetir consultas al comparar cantones

  function clave(s) {
    return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
  }

  function pedir(ruta) {
    return fetch(ruta, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status + " al leer " + ruta);
      return r.json();
    });
  }

  function texto(el, s) { el.textContent = s == null ? "" : String(s); }

  function escalonDe(id) {
    if (id == null) return D.transecto.sinEquivalencia;
    var z = D.transecto.zonas.filter(function (x) { return x.id === id; })[0];
    return z || D.transecto.sinEquivalencia;
  }

  // ---------- Área aproximada de un polígono en WGS84 ----------
  // Se convierte a metros con una aproximación plana en la latitud media del polígono. Alcanza
  // de sobra para repartir porcentajes de área dentro de un cantón; NO sirve para medir una
  // finca. Por eso en la interfaz los porcentajes van siempre con la palabra "aprox.".
  function areaAnillo(anillo, latMedia) {
    var kx = 111320 * Math.cos(latMedia * Math.PI / 180);
    var ky = 110540;
    var s = 0;
    for (var i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
      var x1 = anillo[i][0] * kx, y1 = anillo[i][1] * ky;
      var x2 = anillo[j][0] * kx, y2 = anillo[j][1] * ky;
      s += (x2 + x1) * (y2 - y1);
    }
    return Math.abs(s / 2);
  }

  function areaGeometria(g) {
    if (!g) return 0;
    var polis = g.type === "Polygon" ? [g.coordinates] : (g.type === "MultiPolygon" ? g.coordinates : []);
    var total = 0;
    polis.forEach(function (poli) {
      if (!poli.length) return;
      var lats = poli[0].map(function (c) { return c[1]; });
      var latMedia = lats.reduce(function (a, b) { return a + b; }, 0) / lats.length;
      total += areaAnillo(poli[0], latMedia);                      // contorno
      for (var k = 1; k < poli.length; k++) total -= areaAnillo(poli[k], latMedia); // huecos
    });
    return total; // m²
  }

  // ---------- Parámetros ----------
  function valorParametro(p) {
    if (!p) return { txt: "—", nd: true };
    if (p.estado === "ok" && p.v != null) return { txt: p.v + (p.u ? " " + p.u : ""), duda: !!p.duda };
    if (p.estado === "no_regula") return { txt: "el plan no lo regula", nd: true };
    if (p.estado === "remite") return { txt: p.txt ? "remite (" + p.txt + ")" : "remite a otro texto", nd: true };
    return { txt: "no determinado" + (p.txt ? " (" + p.txt + ")" : ""), nd: true };
  }

  function celdaParametro(tr, p) {
    var td = document.createElement("td");
    td.className = "num";
    var v = valorParametro(p);
    if (v.nd) td.className += " nd";
    texto(td, v.txt);
    if (v.duda) { td.title = "Valor dudoso: revisar contra el reglamento."; texto(td, v.txt + " ⚠"); }
    tr.appendChild(td);
    return td;
  }

  // ---------- Escala de arriba ----------
  function pintarEscala() {
    var barra = document.getElementById("escala");
    var nombres = document.getElementById("escalaNombres");
    barra.innerHTML = ""; nombres.innerHTML = "";
    D.transecto.zonas.forEach(function (z) {
      var d = document.createElement("div");
      d.className = "paso";
      d.style.background = z.color;
      d.title = z.nombre + " — estrategia: " + z.estrategia;
      texto(d, z.id);
      barra.appendChild(d);
      var s = document.createElement("span");
      s.title = z.nombre;
      texto(s, z.nombre);
      nombres.appendChild(s);
    });
  }

  // ---------- Un panel ----------
  function crearPanel(lado) {
    var sec = document.querySelector('.panel-canton[data-lado="' + lado + '"]');
    sec.innerHTML = "";

    var head = document.createElement("header");
    var sel = document.createElement("select");
    sel.setAttribute("aria-label", "Elegir la vigencia a mostrar");
    var vig = document.createElement("span");
    vig.className = "vig";
    head.appendChild(sel);
    head.appendChild(vig);
    sec.appendChild(head);

    // Panel de indicadores: el resumen cuantitativo del cantón, antes del detalle zona por zona.
    var indic = document.createElement("div");
    indic.className = "indicadores";
    sec.appendChild(indic);

    var barra = document.createElement("div");
    barra.style.padding = "10px 14px 0";
    var tbar = document.createElement("div"); tbar.className = "transecto clicable";
    var tnom = document.createElement("div"); tnom.className = "transecto-nombres";
    var tpie = document.createElement("p"); tpie.className = "mut"; tpie.style.margin = "6px 0 0"; tpie.style.fontSize = "12px";
    barra.appendChild(tbar); barra.appendChild(tnom); barra.appendChild(tpie);
    sec.appendChild(barra);

    // Mapa y tabla lado a lado (se apilan en pantallas angostas vía CSS)
    var cuerpo = document.createElement("div");
    cuerpo.className = "panel-cuerpo";
    sec.appendChild(cuerpo);

    var mapaWrap = document.createElement("div");
    mapaWrap.className = "mapa-mini";
    var lf = document.createElement("div"); lf.className = "lf";
    var cargando = document.createElement("div"); cargando.className = "cargando"; texto(cargando, "Cargando la zonificación…");
    mapaWrap.appendChild(lf); mapaWrap.appendChild(cargando);
    cuerpo.appendChild(mapaWrap);

    var col = document.createElement("div");

    var filtros = document.createElement("div");
    filtros.className = "panel-filtros";
    var buscarWrap = document.createElement("div");
    buscarWrap.className = "con-lupa";
    var lupa = document.createElement("span");
    lupa.className = "ic"; lupa.setAttribute("aria-hidden", "true");
    lupa.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>';
    var buscar = document.createElement("input");
    buscar.type = "search";
    buscar.placeholder = "Buscar por código o nombre de zona…";
    buscar.setAttribute("aria-label", "Buscar zona por código o nombre");
    buscarWrap.appendChild(lupa); buscarWrap.appendChild(buscar);
    var etqFiltro = document.createElement("span");
    etqFiltro.className = "activo-filtro";
    etqFiltro.hidden = true;
    var limpiar = document.createElement("button");
    limpiar.type = "button";
    texto(limpiar, "Quitar filtro");
    limpiar.hidden = true;
    var exportar = document.createElement("button");
    exportar.type = "button";
    exportar.className = "btn-exportar";
    texto(exportar, "Exportar CSV");
    filtros.appendChild(buscarWrap); filtros.appendChild(etqFiltro); filtros.appendChild(limpiar); filtros.appendChild(exportar);
    col.appendChild(filtros);

    // Aviso de calibración: aparece solo cuando alguna zona fue movida a mano en esta sesión,
    // para que nadie lea los indicadores de arriba como si fueran el dato publicado.
    var calibAviso = document.createElement("div");
    calibAviso.className = "calib-aviso";
    calibAviso.style.display = "none";
    col.appendChild(calibAviso);

    var tablaWrap = document.createElement("div");
    tablaWrap.className = "zonas-tabla-wrap";
    col.appendChild(tablaWrap);
    cuerpo.appendChild(col);

    var pie = document.createElement("div");
    pie.style.padding = "10px 14px 14px";
    pie.className = "nota-zona";
    sec.appendChild(pie);

    var p = {
      lado: lado, sel: sel, vig: vig, tbar: tbar, tnom: tnom, tpie: tpie,
      lf: lf, cargando: cargando, tablaWrap: tablaWrap, pie: pie, indic: indic,
      calibAviso: calibAviso,
      buscar: buscar, etqFiltro: etqFiltro, limpiar: limpiar, exportar: exportar,
      mapa: null, capa: null, filas: [],
      texto: "", escalon: null,          // filtros activos: texto libre y escalón del transecto
      orden: { col: null, asc: true }
    };
    paneles[lado] = p;
    sel.addEventListener("change", function () { cargarPlan(p, sel.value); });
    buscar.addEventListener("input", function () { p.texto = clave(buscar.value); aplicarFiltro(p); });
    limpiar.addEventListener("click", function () {
      p.texto = ""; p.escalon = undefined; buscar.value = "";
      aplicarFiltro(p);
    });
    exportar.addEventListener("click", function () { exportarCSV(p); });
    return p;
  }

  // ---------- Exportar la tabla de zonas a CSV ----------
  function celdaCSV(v) {
    var s = v == null ? "" : String(v);
    return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function exportarCSV(p) {
    if (!p._filas || !p._filas.length) return;
    var porId = {};
    (D.transecto.zonas || []).forEach(function (z) { porId[z.id] = z; });

    var cols = ["codigo", "nombre", "transecto", "clasificaciones", "area_ha", "pct_canton", "revisado", "nota"];
    var filas = [cols];
    p._filas.forEach(function (z) {
      var a = (p._areaPorZona[z.codigo + "|" + z.nombre] || 0);
      var pct = p._areaTotal ? (a / p._areaTotal * 100) : 0;
      var tz = z.transecto == null ? "sin equivalencia" : (porId[z.transecto] ? porId[z.transecto].nombre : z.transecto);
      filas.push([
        z.codigo, z.nombre, tz, (z.clasificaciones || []).join(" / "),
        (a / 10000).toFixed(2), pct.toFixed(1), z.revisado ? "sí" : "no", z.nota || ""
      ]);
    });

    var csv = "\uFEFF" + filas.map(function (fila) { return fila.map(celdaCSV).join(";"); }).join("\r\n");
    var blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    var nombreCanton = (p._filas[0] && p._filas[0].canton) || "canton";
    a.href = url;
    a.download = "ordena_zonas_" + clave(nombreCanton).toLowerCase().replace(/[^a-z0-9]+/g, "_") + ".csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  // ---------- Filtrar y ordenar la tabla ya pintada ----------
  function aplicarFiltro(p) {
    var filasEl = p.tablaWrap.querySelectorAll("tbody tr");
    var hayTexto = !!p.texto;
    var hayEscalon = p.escalon !== undefined;
    filasEl.forEach(function (tr) {
      var z = tr.__zona;
      var pasaTexto = !hayTexto || clave(z.codigo).indexOf(p.texto) !== -1 || clave(z.nombre).indexOf(p.texto) !== -1;
      var pasaEscalon = !hayEscalon || z.transecto === p.escalon;
      tr.classList.toggle("oculta", !(pasaTexto && pasaEscalon));
    });
    resaltarEscalonEnBarra(p);

    // El mismo filtro se refleja en el mapa: lo que no pasa queda tenue, no oculto —
    // así no se pierde la referencia del contorno del cantón.
    if (p.capa) {
      p.capa.eachLayer(function (l) {
        var z = l.feature && l.feature.__zona;
        var pasaTexto = !hayTexto || (z && (clave(z.codigo).indexOf(p.texto) !== -1 || clave(z.nombre).indexOf(p.texto) !== -1));
        var pasaEscalon = !hayEscalon || (z ? z.transecto === p.escalon : p.escalon === null);
        var pasa = (!hayTexto && !hayEscalon) || (pasaTexto && pasaEscalon);
        l.setStyle({ fillOpacity: pasa ? 0.7 : 0.08, opacity: pasa ? 1 : 0.25 });
      });
    }
    var partes = [];
    if (hayEscalon) partes.push("escalón " + (p.escalon == null ? "sin equivalencia" : p.escalon));
    if (hayTexto) partes.push('texto "' + p.texto + '"');
    if (partes.length) {
      texto(p.etqFiltro, "Filtrando por " + partes.join(" y "));
      p.etqFiltro.hidden = false; p.limpiar.hidden = false;
    } else {
      p.etqFiltro.hidden = true; p.limpiar.hidden = true;
    }
  }

  function resaltarEscalonEnBarra(p) {
    var hayEscalon = p.escalon !== undefined;
    Array.prototype.forEach.call(p.tbar.children, function (d) {
      d.classList.toggle("filtro-activo", hayEscalon && d.__escalon === p.escalon);
      d.classList.toggle("filtro-atenuado", hayEscalon && d.__escalon !== p.escalon);
    });
  }

  function filtrarPorEscalon(p, escalon) {
    p.escalon = (p.escalon !== undefined && p.escalon === escalon) ? undefined : escalon;
    aplicarFiltro(p);
  }

  // ---------- Lista de cantones de los que ya hay geometría ----------
  function cantonesConDatos() {
    var vistos = {}, lista = [];
    D.planes.planes.forEach(function (pl) {
      if (!pl.geometria) return;
      var k = clave(pl.canton);
      if (vistos[k]) return;
      vistos[k] = true;
      lista.push(pl.canton);
    });
    lista.sort(function (a, b) { return a.localeCompare(b, "es"); });
    return lista;
  }

  // Rótulo del instrumento. PRT y PRC no son lo mismo y no se leen igual: el territorial
  // cubre el cantón bajo la Ley de Planificación Urbana; el costero cubre la zona restringida
  // de la ZMT de una playa, bajo la Ley 6043, aprobado por ICT e INVU. Las entradas viejas no
  // traen 'tipo' y son todas territoriales.
  function rotuloInstrumento(pl) {
    if ((pl.tipo || "PRT") === "PRC") {
      return "PRC costero" + (pl.integral ? " integral" : "") + (pl.sector ? " · " + pl.sector : "");
    }
    return "PRT territorial";
  }

  // Vigencias con geometría de un cantón, de la más reciente a la más vieja.
  function vigenciasDe(canton) {
    return D.planes.planes
      .filter(function (pl) { return pl.geometria && clave(pl.canton) === clave(canton); })
      .sort(function (a, b) { return (b.vigencia.desde || "").localeCompare(a.vigencia.desde || ""); });
  }

  // Llena el selector de vigencias con las de un cantón y carga la más reciente.
  function elegirCanton(canton) {
    var vigs = vigenciasDe(canton);
    var p = paneles.unico;
    p.sel.innerHTML = "";
    vigs.forEach(function (pl) {
      var o = document.createElement("option");
      o.value = pl.id;
      texto(o, rotuloInstrumento(pl) + " · " + (pl.vigencia.desde || "").slice(0, 4) + (pl.vigencia.hasta ? "–" + pl.vigencia.hasta.slice(0, 4) : " (vigente)") + " · " + pl.gaceta);
      p.sel.appendChild(o);
    });
    p.sel.style.display = vigs.length > 1 ? "" : "none";
    if (vigs[0]) cargarPlan(p, vigs[0].id);

    var hist = location.pathname + "?canton=" + encodeURIComponent(canton);
    if (location.search !== "?canton=" + encodeURIComponent(canton)) history.replaceState(null, "", hist);
  }

  function pintarSelectorCantones(cantones, activo) {
    var nav = document.getElementById("selectorCantones");
    nav.innerHTML = "";
    cantones.forEach(function (c) {
      var b = document.createElement("button");
      b.type = "button";
      texto(b, c);
      if (clave(c) === clave(activo)) b.className = "activo";
      b.addEventListener("click", function () {
        Array.prototype.forEach.call(nav.children, function (x) { x.classList.remove("activo"); });
        b.classList.add("activo");
        elegirCanton(c);
      });
      nav.appendChild(b);
    });
  }

  // ---------- Barra de transecto del cantón ----------
  function pintarBarraCanton(p, areaPorEscalon, areaTotal) {
    p.tbar.innerHTML = ""; p.tnom.innerHTML = "";
    var pasos = D.transecto.zonas.concat([D.transecto.sinEquivalencia]);
    var usados = 0;
    pasos.forEach(function (z) {
      var id = z.id === undefined ? null : z.id;
      var a = areaPorEscalon[String(id)] || 0;
      var pct = areaTotal ? (a / areaTotal) * 100 : 0;
      if (a > 0) usados++;
      var d = document.createElement("div");
      d.className = "paso" + (a > 0 ? "" : " vacio");
      d.style.background = z.color;
      d.style.flexGrow = a > 0 ? String(Math.max(pct, 2)) : "0.6";
      texto(d, a > 0 ? (z.id || "s/e") : "");
      d.title = (z.id || "Sin equivalencia") + " — " + z.nombre + (a > 0 ? " · " + pct.toFixed(1) + "% del área (aprox.) · clic para filtrar la tabla y el mapa" : " · no se usa en este plan");
      d.__escalon = id;
      if (a > 0) d.addEventListener("click", function () { filtrarPorEscalon(p, id); });
      p.tbar.appendChild(d);
    });
    texto(p.tpie, "Este plan ocupa " + usados + " de los " + pasos.length + " escalones de la escala. El ancho de cada tramo es su participación aproximada en el área zonificada — clic en un escalón para filtrar.");
    resaltarEscalonEnBarra(p);
  }

  // ---------- Tabla de zonas ----------
  // Columnas ordenables de la tabla y cómo leer el valor de cada una para comparar.
  var COLUMNAS = [
    { tit: "Código", key: "codigo", val: function (z) { return clave(z.codigo); } },
    { tit: "Zona (nombre original)", key: "nombre", val: function (z) { return clave(z.nombre); } },
    { tit: "Equivale a", key: "transecto", cls: "", val: function (z) { return z.transecto == null ? -1 : D.transecto.zonas.map(function (x) { return x.id; }).indexOf(z.transecto); } },
    { tit: "Altura máx.", key: "alturaMax", cls: "num", val: function (z) { var p = z.parametros && z.parametros.alturaMax; return p && p.v != null ? p.v : -1; } },
    { tit: "Cobertura máx.", key: "coberturaMax", cls: "num", val: function (z) { var p = z.parametros && z.parametros.coberturaMax; return p && p.v != null ? p.v : -1; } },
    { tit: "% área", key: "area", cls: "num", val: null } // depende de areaPorZona, se resuelve al ordenar
  ];

  function pintarTabla(p, filas, areaPorZona, areaTotal) {
    p._filas = filas; p._areaPorZona = areaPorZona; p._areaTotal = areaTotal;
    // La tabla también se pinta sin geometría (cantón cuya capa no cargó), un camino que no
    // pasa por dibujar(): sin esto, __base quedaría indefinido y toda fila se vería "movida".
    filas.forEach(function (z) { if (!("__base" in z)) z.__base = z.transecto; });
    p.tablaWrap.innerHTML = "";
    var t = document.createElement("table");
    t.className = "zonas-tabla";
    var thead = document.createElement("thead");
    var trh = document.createElement("tr");
    COLUMNAS.forEach(function (c) {
      var th = document.createElement("th");
      th.className = "ord" + (c.cls ? " " + c.cls : "");
      th.appendChild(document.createTextNode(c.tit + " "));
      var fl = document.createElement("span"); fl.className = "fl";
      texto(fl, p.orden.col === c.key ? (p.orden.asc ? "▲" : "▼") : "⇅");
      th.appendChild(fl);
      th.addEventListener("click", function () {
        p.orden = { col: c.key, asc: p.orden.col === c.key ? !p.orden.asc : true };
        pintarTabla(p, p._filas, p._areaPorZona, p._areaTotal);
        aplicarFiltro(p);
      });
      trh.appendChild(th);
    });
    thead.appendChild(trh);
    t.appendChild(thead);

    var areaDe = function (z) { return areaPorZona[z.codigo + "|" + z.nombre] || 0; };
    var filasOrdenadas = filas.slice();
    if (p.orden.col) {
      var col = COLUMNAS.filter(function (c) { return c.key === p.orden.col; })[0];
      var valorDe = col.key === "area" ? areaDe : col.val;
      filasOrdenadas.sort(function (a, b) {
        var va = valorDe(a), vb = valorDe(b);
        var r = va < vb ? -1 : va > vb ? 1 : 0;
        return p.orden.asc ? r : -r;
      });
    }

    var tbody = document.createElement("tbody");
    filasOrdenadas.forEach(function (z) {
      var tr = document.createElement("tr");

      var c1 = document.createElement("td"); c1.className = "cod"; texto(c1, z.codigo); tr.appendChild(c1);
      var c2 = document.createElement("td"); texto(c2, z.nombre); tr.appendChild(c2);

      var c3 = document.createElement("td");
      var esc = escalonDe(z.transecto);
      var movida = z.transecto !== z.__base;
      var pill = document.createElement("span");
      pill.className = "pill" + (z.transecto == null ? " sin" : "") +
        (z.revisado && !movida ? "" : " sin-revisar") + (movida ? " movida" : "");
      pill.style.background = esc.color;
      if (z.transecto == null) pill.style.color = "#2b2b2b";
      texto(pill, z.transecto == null ? "sin equivalencia" : z.transecto);
      pill.title = esc.nombre + (movida
        ? " · movida a mano en esta sesión; el dato publicado dice " + (z.__base || "sin equivalencia")
        : (z.revisado ? "" : " · equivalencia todavía sin revisar por una persona"));
      c3.appendChild(pill);

      // El selector es la calibración fina: cambiar acá recalcula índice, reparto y compacidad.
      var sel3 = document.createElement("select");
      sel3.className = "sel-transecto";
      sel3.title = "Mover esta zona a otro escalón del transecto y ver el efecto en los indicadores";
      var optNull = document.createElement("option");
      optNull.value = ""; texto(optNull, "sin equivalencia");
      sel3.appendChild(optNull);
      (D.transecto.zonas || []).forEach(function (e) {
        var o = document.createElement("option");
        o.value = e.id; texto(o, e.id + " · " + e.nombre);
        sel3.appendChild(o);
      });
      sel3.value = z.transecto == null ? "" : z.transecto;
      sel3.addEventListener("change", function () {
        z.transecto = sel3.value === "" ? null : sel3.value;
        recalibrar(p);
      });
      c3.appendChild(sel3);
      (z.clasificaciones || []).forEach(function (cl) {
        var c = (D.transecto.clasificaciones || []).filter(function (x) { return x.id === cl; })[0];
        var b = document.createElement("span");
        b.className = "bandera-licencia";
        texto(b, c ? c.nombre : cl);
        if (c) b.title = c.nota;
        c3.appendChild(b);
      });
      tr.appendChild(c3);

      celdaParametro(tr, z.parametros && z.parametros.alturaMax);
      celdaParametro(tr, z.parametros && z.parametros.coberturaMax);

      var c6 = document.createElement("td"); c6.className = "num";
      var a = areaPorZona[z.codigo + "|" + z.nombre] || 0;
      texto(c6, areaTotal && a ? ((a / areaTotal) * 100).toFixed(1) + "%" : "—");
      if (!a) c6.className += " nd";
      tr.appendChild(c6);

      if (z.nota) tr.title = z.nota;
      tr.__zona = z;
      tr.addEventListener("click", function () { seleccionarZona(p, z); });
      tbody.appendChild(tr);
    });
    t.appendChild(tbody);
    p.tablaWrap.appendChild(t);
  }

  // Una sola zona, elegida desde la tabla o desde el mapa: marca la fila, resalta el
  // polígono y escribe la nota — para que ambos lados del panel queden sincronizados.
  function seleccionarZona(p, z) {
    var filasEl = p.tablaWrap.querySelectorAll("tbody tr");
    filasEl.forEach(function (tr) { tr.classList.toggle("sel", tr.__zona === z); });
    var fila = p.tablaWrap.querySelector("tbody tr.sel");
    if (fila) fila.scrollIntoView({ block: "nearest" });
    mostrarNota(p, z);
    resaltar(p, z);
  }

  function mostrarNota(p, z) {
    p.pie.innerHTML = "";
    var h = document.createElement("div");
    h.innerHTML = "<b>" + z.codigo.replace(/[<>&]/g, "") + "</b> — ";
    h.appendChild(document.createTextNode(z.nombre));
    p.pie.appendChild(h);
    if (z.nota) {
      var n = document.createElement("div");
      n.className = "nota-zona" + (/DUDA|OJO/.test(z.nota) ? " duda" : "");
      n.style.marginTop = "4px";
      texto(n, z.nota);
      p.pie.appendChild(n);
    }
    if (!z.revisado) {
      var r = document.createElement("div");
      r.className = "nota-zona";
      r.style.marginTop = "4px";
      texto(r, "Equivalencia todavía sin revisar por una persona.");
      p.pie.appendChild(r);
    }
  }

  function resaltar(p, z) {
    if (!p.capa) return;
    p.capa.eachLayer(function (l) {
      var esta = l.feature && l.feature.__zona === z;
      l.setStyle({ weight: esta ? 2.4 : 0.5, color: esta ? "#073B32" : "#ffffff", fillOpacity: esta ? 0.95 : 0.7 });
      if (esta) l.bringToFront();
    });
  }

  // ---------- Cargar un plan ----------
  function cargarPlan(p, idPlan) {
    var plan = D.planes.planes.filter(function (x) { return x.id === idPlan; })[0];
    if (!plan) return;
    p.planActual = idPlan;   // para que una comparación que llega tarde no pise un cantón distinto
    // Un plan nuevo trae sus propios códigos: se limpia el filtro de la vez anterior.
    p.texto = ""; p.escalon = undefined; p.buscar.value = "";
    p.etqFiltro.hidden = true; p.limpiar.hidden = true;
    p.cargando.hidden = false;
    texto(p.cargando, "Consultando el servidor de la Municipalidad de " + plan.canton + "…");
    texto(p.vig, rotuloInstrumento(plan) + " · vigente desde " + (plan.vigencia.desde || "?") + (plan.vigencia.hasta ? " hasta " + plan.vigencia.hasta : "") + " · " + plan.gaceta +
      ((plan.tipo || "PRT") === "PRC"
        ? " — cubre solo la zona restringida de la zona marítimo terrestre de este sector, no el cantón: sus indicadores no son comparables con los de un plan territorial."
        : ""));
    p.indic.innerHTML = "";
    texto(p.indic, "Calculando los indicadores de " + plan.canton + "…");

    // Filas de la tabla: solo las de ESTE plan (es decir, de esta vigencia).
    var filas = D.zonas.zonas.filter(function (z) { return z.plan === plan.id; });
    p.filas = filas;

    fetch("/api/capa?plan=" + encodeURIComponent(plan.id), { cache: "no-store" })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (!res.ok || !res.j.ok) throw new Error(res.j.error || "No se pudo leer la capa.");
        dibujar(p, plan, filas, res.j);
      })
      .catch(function (e) {
        p.cargando.hidden = false;
        texto(p.cargando, "No se pudo cargar la zonificación de " + plan.canton + ". " + e.message +
          " La tabla de zonas sí está abajo: viene del catálogo de ORDENA, no del servidor de la municipalidad.");
        p.indic.innerHTML = "";
        texto(p.indic, "No se pudieron calcular los indicadores: falló la consulta al servidor de la municipalidad.");
        pintarTabla(p, filas, {}, 0);
        pintarBarraCanton(p, {}, 0);
      });
  }

  // ---------- Áreas por escalón, reusada tanto para el cantón activo como para comparar otros ----------
  function calcularAreas(geo, filas, campoCod, campoNom) {
    var porCodNom = {}, porCod = {};
    filas.forEach(function (z) {
      porCodNom[clave(z.codigo) + "|" + clave(z.nombre)] = z;
      if (!porCod[clave(z.codigo)]) porCod[clave(z.codigo)] = z;
    });

    var areaPorEscalon = {}, areaPorZona = {}, areaTotal = 0, sinFila = 0;
    var puntosUrbanos = [];   // vértices (lon,lat) de las zonas T4/T5/T6 — para la compacidad

    (geo.features || []).forEach(function (f) {
      var props = f.properties || {};
      var cod = props[campoCod];
      var nom = campoNom ? props[campoNom] : "";
      var z = porCodNom[clave(cod) + "|" + clave(nom)] || porCod[clave(cod)] || null;
      f.__zona = z;
      if (!z) sinFila++;
      var a = areaGeometria(f.geometry);
      areaTotal += a;
      var escId = z ? String(z.transecto) : "null";
      areaPorEscalon[escId] = (areaPorEscalon[escId] || 0) + a;
      if (z) areaPorZona[z.codigo + "|" + z.nombre] = (areaPorZona[z.codigo + "|" + z.nombre] || 0) + a;
      if (z && (z.transecto === "T4" || z.transecto === "T5" || z.transecto === "T6")) {
        recogerVertices(f.geometry, puntosUrbanos);
      }
    });

    return {
      areaPorEscalon: areaPorEscalon, areaPorZona: areaPorZona, areaTotal: areaTotal, sinFila: sinFila,
      puntosUrbanos: puntosUrbanos
    };
  }

  function recogerVertices(g, destino) {
    if (!g) return;
    var polis = g.type === "Polygon" ? [g.coordinates] : (g.type === "MultiPolygon" ? g.coordinates : []);
    polis.forEach(function (poli) {
      (poli[0] || []).forEach(function (c) { destino.push(c); });   // solo el anillo exterior
    });
  }

  // ---------- Compacidad urbana: área de las zonas T4-T6 / área de su envolvente convexa ----------
  // Más cerca de 100% = urbanización contigua y compacta; más bajo = dispersa o fragmentada en
  // varios núcleos separados. Es una medida reconocida de forma urbana (razón respecto al casco
  // convexo), no una medida exacta de continuidad física: dos núcleos separados por un valle
  // angosto pueden seguir dando un número relativamente alto si el casco que los envuelve es chico.
  function envolventeConvexa(puntos) {
    var pts = puntos.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var n = pts.length;
    if (n < 3) return pts;
    function cruz(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
    var inf = [];
    for (var i = 0; i < n; i++) {
      while (inf.length >= 2 && cruz(inf[inf.length - 2], inf[inf.length - 1], pts[i]) <= 0) inf.pop();
      inf.push(pts[i]);
    }
    var sup = [];
    for (var j = n - 1; j >= 0; j--) {
      while (sup.length >= 2 && cruz(sup[sup.length - 2], sup[sup.length - 1], pts[j]) <= 0) sup.pop();
      sup.push(pts[j]);
    }
    inf.pop(); sup.pop();
    return inf.concat(sup);
  }

  function areaPoligonoPlano(puntos) {
    var s = 0, n = puntos.length;
    for (var i = 0, j = n - 1; i < n; j = i++) s += (puntos[j][0] + puntos[i][0]) * (puntos[i][1] - puntos[j][1]);
    return Math.abs(s / 2);
  }

  function calcularCompacidad(puntosUrbanos, areaUrbana) {
    if (!puntosUrbanos.length || !areaUrbana) return null;
    var lats = puntosUrbanos.map(function (c) { return c[1]; });
    var latMedia = lats.reduce(function (a, b) { return a + b; }, 0) / lats.length;
    var kx = 111320 * Math.cos(latMedia * Math.PI / 180), ky = 110540;
    var planos = puntosUrbanos.map(function (c) { return [c[0] * kx, c[1] * ky]; });
    var casco = envolventeConvexa(planos);
    if (casco.length < 3) return null;
    var areaCasco = areaPoligonoPlano(casco);
    if (!areaCasco) return null;
    return Math.min(100, (areaUrbana / areaCasco) * 100);
  }

  // ---------- Índice de Intensidad Urbana (I.I.U.) y desglose por franja ----------
  // La idea: el área de cada escalón del transecto (T0 a T6, con NR como escalón intermedio)
  // ya trae su posición "orden" (0..8) en datos/transecto.json. Promediando esa posición,
  // ponderada por área, se obtiene UN número por cantón que es comparable entre cantones
  // aunque cada uno use su propia nomenclatura de zonas. Zona Especial (ZE) y "sin
  // equivalencia" quedan AFUERA del promedio a propósito: no son un punto del eje rural-urbano,
  // son excepciones (industrial, institucional, patrimonio, protección puntual, sin dato).
  function calcularIndicadores(areaPorEscalon, areaTotal, compacidad) {
    var eje = D.transecto.zonas.filter(function (z) { return z.id !== "ZE"; });
    var areaClasificada = 0, suma = 0;
    eje.forEach(function (z) {
      var a = areaPorEscalon[String(z.id)] || 0;
      areaClasificada += a;
      suma += a * z.orden;
    });
    var areaEspecial = areaPorEscalon["ZE"] || 0;
    var areaSinEq = areaPorEscalon["null"] || 0;
    var iiu = areaClasificada > 0 ? suma / areaClasificada : null;
    var cercano = null;
    if (iiu != null) {
      cercano = eje.reduce(function (mejor, z) {
        return (mejor == null || Math.abs(z.orden - iiu) < Math.abs(mejor.orden - iiu)) ? z : mejor;
      }, null);
    }
    function pct(ids) {
      if (!areaTotal) return 0;
      return ids.reduce(function (s, id) { return s + (areaPorEscalon[String(id)] || 0); }, 0) / areaTotal * 100;
    }
    return {
      iiu: iiu,
      ejeMax: eje.length ? eje[eje.length - 1].orden : 0,
      cercano: cercano,
      areaTotal: areaTotal,
      areaClasificada: areaClasificada,
      pctClasificada: areaTotal ? areaClasificada / areaTotal * 100 : 0,
      pctEspecial: areaTotal ? areaEspecial / areaTotal * 100 : 0,
      pctSinEquivalencia: areaTotal ? areaSinEq / areaTotal * 100 : 0,
      compacidad: compacidad == null ? null : compacidad,
      pctNatural: pct(["T0", "T1"]),
      pctRural: pct(["T2a", "T2b"]),
      pctPeriurbano: pct(["T3", "NR"]),
      pctUrbano: pct(["T4", "T5", "T6"])
    };
  }

  function formatoArea(m2) {
    var ha = m2 / 10000, km2 = m2 / 1e6;
    if (km2 >= 10) return km2.toFixed(0) + " km²";
    if (km2 >= 1) return km2.toFixed(1) + " km²";
    return ha.toFixed(0) + " ha";
  }

  function pintarIndicadores(p, plan, ind) {
    p.indic.innerHTML = "";

    var hero = document.createElement("div");
    hero.className = "indic-hero";
    var num = document.createElement("div"); num.className = "n";
    var gauge = document.createElement("div"); gauge.className = "indic-gauge";
    var marcador = document.createElement("div"); marcador.className = "marcador";
    gauge.appendChild(marcador);
    var sub = document.createElement("div"); sub.className = "sub";

    if (ind.iiu == null) {
      texto(num, "—");
      texto(sub, "Sin área clasificada en el eje T0–T6 todavía");
      marcador.style.display = "none";
    } else {
      texto(num, ind.iiu.toFixed(1) + " / " + ind.ejeMax);
      var baseSub = "Más cercano a " + ind.cercano.id + " (" + ind.cercano.nombre + ")";
      // Si buena parte del cantón sigue sin equivalencia o es zona especial, el índice solo
      // describe la porción clasificada: hay que decirlo, no dejar que el número aparente
      // certeza sobre el cantón entero.
      if (ind.pctClasificada < 90) {
        baseSub += " · calculado sobre el " + ind.pctClasificada.toFixed(0) + "% del área (el resto es zona especial o zonas todavía sin equivalencia)";
      }
      texto(sub, baseSub);
      marcador.style.left = (ind.iiu / ind.ejeMax * 100).toFixed(1) + "%";
      marcador.style.background = ind.cercano.color;
    }
    var etq = document.createElement("div"); etq.className = "t"; texto(etq, "Índice de Intensidad Urbana");
    hero.appendChild(etq); hero.appendChild(num); hero.appendChild(gauge); hero.appendChild(sub);
    p.indic.appendChild(hero);

    var kpis = document.createElement("div");
    kpis.className = "indic-kpis";
    [
      ["Área zonificada", formatoArea(ind.areaTotal)],
      ["Urbano (T4–T6)", ind.pctUrbano.toFixed(0) + "%"],
      ["Rural + natural (T0–T2b)", (ind.pctNatural + ind.pctRural).toFixed(0) + "%"],
      ["Periurbano + nodo (T3, NR)", ind.pctPeriurbano.toFixed(0) + "%"],
      ["Zona especial / sin dato", (ind.pctEspecial + ind.pctSinEquivalencia).toFixed(0) + "%"],
      ["Compacidad urbana (T4–T6)", ind.compacidad == null ? "—" : ind.compacidad.toFixed(0) + "%"]
    ].forEach(function (par, i) {
      var caja = document.createElement("div"); caja.className = "indic-kpi";
      var n = document.createElement("div"); n.className = "n"; texto(n, par[1]);
      var t = document.createElement("div"); t.className = "t"; texto(t, par[0]);
      caja.appendChild(n); caja.appendChild(t);
      if (i === 5) {
        caja.title = "Qué tan concentrada (vs. dispersa en varios núcleos) está el área urbana (T4–T6): " +
          "área urbana dividida entre el área de su envolvente convexa. Más cerca de 100% = urbanización " +
          "contigua; más bajo = urbanización repartida en varios núcleos separados.";
      }
      kpis.appendChild(caja);
    });
    p.indic.appendChild(kpis);

    var comp = document.createElement("div");
    comp.className = "indic-comparacion";
    texto(comp, "Comparando con los otros cantones de ORDENA…");
    p.indic.appendChild(comp);
    p.indicComp = comp;

    actualizarComparacion(p, plan, ind);
  }

  // ---------- Comparación con los demás cantones ya cargados ----------
  // Solo pide (y cachea) la geometría de los otros cantones la primera vez que hace falta:
  // con pocos cantones esto es barato y el Worker ya cachea /api/capa 30 minutos.
  function actualizarComparacion(p, planActivo, indActivo) {
    var idEsperado = planActivo.id;
    var cantones = cantonesConDatos();
    var otros = cantones
      .filter(function (c) { return clave(c) !== clave(planActivo.canton); })
      .map(function (c) { return vigenciasDe(c)[0]; })
      .filter(Boolean);

    if (!otros.length) {
      texto(p.indicComp, "Es el único cantón cargado por ahora: todavía no hay con quién comparar.");
      return;
    }

    Promise.all(otros.map(function (pl) {
      if (CACHE_INDIC[pl.id]) return Promise.resolve(CACHE_INDIC[pl.id]);
      var filasPl = D.zonas.zonas.filter(function (z) { return z.plan === pl.id; });
      return fetch("/api/capa?plan=" + encodeURIComponent(pl.id), { cache: "no-store" })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (!j.ok) return null;
          var calc = calcularAreas(j.geojson, filasPl, j.campos.codigo, j.campos.nombre);
          var ind = calcularIndicadores(calc.areaPorEscalon, calc.areaTotal);
          var res = { canton: pl.canton, ind: ind };
          CACHE_INDIC[pl.id] = res;
          return res;
        })
        .catch(function () { return null; });
    })).then(function (resultados) {
      // Puede que mientras tanto el usuario ya haya cambiado de cantón: no pisar otro panel.
      if (p.planActual !== idEsperado || !p.indicComp || !p.indicComp.isConnected) return;

      var lista = resultados.filter(Boolean);
      lista.push({ canton: planActivo.canton, ind: indActivo, activo: true });

      p.indicComp.innerHTML = "";
      var tit = document.createElement("div"); tit.className = "t";
      texto(tit, "Dónde cae " + planActivo.canton + " frente a los demás cantones de ORDENA, en el mismo eje:");
      p.indicComp.appendChild(tit);

      var eje = document.createElement("div"); eje.className = "indic-eje";
      lista.forEach(function (r) {
        if (r.ind.iiu == null) return;
        var pt = document.createElement("div");
        pt.className = "punto" + (r.activo ? " activo" : "");
        pt.style.left = (r.ind.iiu / r.ind.ejeMax * 100).toFixed(1) + "%";
        pt.title = r.canton + " — I.I.U. " + r.ind.iiu.toFixed(1) +
          (r.ind.pctClasificada < 90 ? " (solo " + r.ind.pctClasificada.toFixed(0) + "% del área clasificada)" : "");
        pt.style.background = r.ind.cercano ? r.ind.cercano.color : "#888";
        var etqp = document.createElement("span"); texto(etqp, r.canton);
        pt.appendChild(etqp);
        eje.appendChild(pt);
      });
      p.indicComp.appendChild(eje);
    });
  }

  // ---------- Calibración fina: cambiar la equivalencia de una zona y ver el efecto ----------
  // La equivalencia zona -> escalón del transecto es interpretación técnica, no certificación
  // (ver ordena/README.md). Dos urbanistas pueden leer distinto el mismo reglamento, y lo que
  // está en juego no es menor: el I.I.U., el reparto urbano/rural y la compacidad salen todos
  // de esa lectura. Por eso el visor deja moverla acá y ver el número cambiar al instante.
  //
  // Lo que se cambia acá NO se guarda ni se publica: vive en la memoria de esta pestaña y se
  // pierde al recargar. datos/zonas.json sigue siendo la línea base. El botón "Exportar" baja
  // la calibración hecha, para discutirla o para pasarla a zonas.json con una revisión de por
  // medio. Esa separación es deliberada: la regla de que las vigencias no se sobrescriben no
  // sobreviviría a un visor que escribe en la tabla canónica.
  function hayCalibracion(p) {
    return (p._filas || []).some(function (z) { return z.transecto !== z.__base; });
  }

  function recalibrar(p) {
    // Sin geometría no hay áreas, así que no hay indicadores que recalcular: se repinta la
    // tabla para que la fila refleje el cambio y nada más.
    if (!p._geo) {
      pintarTabla(p, p._filas, p._areaPorZona || {}, p._areaTotal || 0);
      pintarAvisoCalibracion(p);
      return;
    }
    var calc = calcularAreas(p._geo, p._filas, p._campoCod, p._campoNom);
    var areaUrbana = (calc.areaPorEscalon["T4"] || 0) + (calc.areaPorEscalon["T5"] || 0) +
                     (calc.areaPorEscalon["T6"] || 0);
    var compacidad = calcularCompacidad(calc.puntosUrbanos, areaUrbana);
    var ind = calcularIndicadores(calc.areaPorEscalon, calc.areaTotal, compacidad);

    // El cantón activo deja de representar su propia línea base mientras esté recalibrado:
    // sacarlo del caché evita que una comparación contra otros cantones mezcle una lectura
    // modificada a mano con las lecturas de datos/zonas.json de los demás.
    if (hayCalibracion(p)) delete CACHE_INDIC[p._plan.id];
    else CACHE_INDIC[p._plan.id] = { canton: p._plan.canton, ind: ind };

    pintarIndicadores(p, p._plan, ind);
    pintarBarraCanton(p, calc.areaPorEscalon, calc.areaTotal);
    pintarTabla(p, p._filas, calc.areaPorZona, calc.areaTotal);
    aplicarFiltro(p);
    if (p.capa) {
      p.capa.setStyle(function (f) {
        var esc = escalonDe(f.__zona ? f.__zona.transecto : null);
        return { color: "#ffffff", weight: 0.5, fillColor: esc.color, fillOpacity: 0.7 };
      });
    }
    pintarAvisoCalibracion(p);
  }

  function pintarAvisoCalibracion(p) {
    if (!p.calibAviso) return;
    p.calibAviso.innerHTML = "";
    var cambiadas = (p._filas || []).filter(function (z) { return z.transecto !== z.__base; });
    if (!cambiadas.length) { p.calibAviso.style.display = "none"; return; }
    p.calibAviso.style.display = "";
    var txt = document.createElement("span");
    texto(txt, "Calibración modificada: " + cambiadas.length +
      (cambiadas.length === 1 ? " zona cambiada" : " zonas cambiadas") +
      " respecto del dato publicado (" + cambiadas.map(function (z) {
        return z.codigo + " " + (z.__base || "sin eq.") + "→" + (z.transecto || "sin eq.");
      }).join(", ") + "). Los indicadores de arriba son de esta lectura, no la publicada.");
    p.calibAviso.appendChild(txt);

    var volver = document.createElement("button");
    volver.className = "bt-mini";
    texto(volver, "Volver a la base");
    volver.addEventListener("click", function () {
      p._filas.forEach(function (z) { z.transecto = z.__base; });
      recalibrar(p);
    });
    p.calibAviso.appendChild(volver);

    var exportar = document.createElement("button");
    exportar.className = "bt-mini";
    texto(exportar, "Exportar calibración");
    exportar.addEventListener("click", function () { exportarCalibracion(p); });
    p.calibAviso.appendChild(exportar);
  }

  // Baja la calibración como JSON con la forma de las filas de datos/zonas.json, para que
  // pasarla al archivo sea copiar y pegar — pero con revisado:false, porque moverla en el
  // visor es proponer una lectura, no haberla validado.
  function exportarCalibracion(p) {
    var cambiadas = (p._filas || []).filter(function (z) { return z.transecto !== z.__base; });
    if (!cambiadas.length) return;
    var salida = {
      _nota: "Calibración propuesta desde el visor de ORDENA. NO es el dato publicado: para " +
             "entrar a datos/zonas.json necesita revisión de una persona que sepa urbanismo.",
      plan: p._plan.id,
      canton: p._plan.canton,
      generado: new Date().toISOString().slice(0, 10),
      cambios: cambiadas.map(function (z) {
        return {
          codigo: z.codigo, nombre: z.nombre,
          transectoPublicado: z.__base, transectoPropuesto: z.transecto, revisado: false
        };
      })
    };
    var blob = new Blob([JSON.stringify(salida, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "calibracion-" + p._plan.id + ".json";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function dibujar(p, plan, filas, respuesta) {
    var geo = respuesta.geojson || { features: [] };
    var campoCod = respuesta.campos.codigo;
    var campoNom = respuesta.campos.nombre;

    // Contexto que guarda recalibrar(): como calcularAreas() lee la equivalencia desde las
    // mismas filas que la tabla muestra, cambiar z.transecto y volver a llamarla recalcula
    // todo (áreas por escalón, compacidad, índice) sin volver a pedir nada al servidor.
    p._geo = geo; p._campoCod = campoCod; p._campoNom = campoNom; p._plan = plan;
    filas.forEach(function (z) {
      if (!("__base" in z)) z.__base = z.transecto;   // equivalencia de datos/zonas.json
    });

    var calc = calcularAreas(geo, filas, campoCod, campoNom);
    var areaPorEscalon = calc.areaPorEscalon, areaPorZona = calc.areaPorZona,
        areaTotal = calc.areaTotal, sinFila = calc.sinFila;

    if (p.mapa) { p.mapa.remove(); p.mapa = null; }
    p.mapa = L.map(p.lf, { scrollWheelZoom: false });
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
      attribution: '&copy; Esri · Zonificación: Municipalidad de ' + plan.canton,
      maxZoom: 16,
      maxNativeZoom: 16
    }).addTo(p.mapa);

    p.capa = L.geoJSON(geo, {
      style: function (f) {
        var esc = escalonDe(f.__zona ? f.__zona.transecto : null);
        return { color: "#ffffff", weight: 0.5, fillColor: esc.color, fillOpacity: 0.7 };
      },
      onEachFeature: function (f, lyr) {
        var z = f.__zona;
        var props = f.properties || {};
        var cod = props[campoCod] || "(sin código)";
        var nom = (campoNom ? props[campoNom] : "") || "";
        var esc = escalonDe(z ? z.transecto : null);
        lyr.bindTooltip("<b>" + String(cod).replace(/[<>&]/g, "") + "</b><br>" +
          String(nom).replace(/[<>&]/g, "") + "<br>" +
          (z && z.transecto ? "Equivale a " + z.transecto + " · " + esc.nombre : "Sin equivalencia"), { sticky: true });
        lyr.on("click", function () { if (z) seleccionarZona(p, z); });
      }
    }).addTo(p.mapa);

    try { p.mapa.fitBounds(p.capa.getBounds(), { padding: [8, 8] }); }
    catch (e) { p.mapa.setView([9.9, -84.1], 11); }

    var areaUrbana = (areaPorEscalon["T4"] || 0) + (areaPorEscalon["T5"] || 0) + (areaPorEscalon["T6"] || 0);
    var compacidad = calcularCompacidad(calc.puntosUrbanos, areaUrbana);
    var ind = calcularIndicadores(areaPorEscalon, areaTotal, compacidad);
    CACHE_INDIC[plan.id] = { canton: plan.canton, ind: ind };
    pintarIndicadores(p, plan, ind);
    pintarBarraCanton(p, areaPorEscalon, areaTotal);
    pintarTabla(p, filas, areaPorZona, areaTotal);
    pintarAvisoCalibracion(p);   // al cambiar de cantón, esconde el aviso del anterior

    p.pie.innerHTML = "";
    var resumen = document.createElement("div");
    resumen.className = "nota-zona";
    texto(resumen, filas.length + " zonas en la tabla · " + (geo.features || []).length + " polígonos leídos del servidor" +
      (sinFila ? " · " + sinFila + " polígonos con un código que todavía no está en la tabla" : "") +
      (respuesta.toleranciaM ? " · tolerancia de borde declarada: " + respuesta.toleranciaM + " m" : ""));
    p.pie.appendChild(resumen);
    if (!respuesta.licencia.verificado) {
      var lic = document.createElement("div");
      lic.className = "nota-zona duda";
      lic.style.marginTop = "4px";
      texto(lic, "La licencia de esta capa todavía no está verificada: se consulta en vivo contra el servidor de la municipalidad y ORDENA no publica copia propia.");
      p.pie.appendChild(lic);
    }
    p.cargando.hidden = true;
  }

  // ---------- Pie de fuentes ----------
  function pintarFuentes() {
    var cont = document.getElementById("fuentes");
    cont.innerHTML = "";
    var h = document.createElement("h3"); texto(h, "Las capas que está leyendo este visor");
    cont.appendChild(h);
    var ul = document.createElement("ul");
    D.planes.planes.forEach(function (pl) {
      if (!pl.geometria) return;
      var li = document.createElement("li");
      var b = document.createElement("b"); texto(b, pl.canton);
      li.appendChild(b);
      li.appendChild(document.createTextNode(" — " + pl.titulo + ". Publicación: " + pl.gaceta + ". Proyección de origen: " + pl.geometria.proyeccion + "."));
      if (!pl.licencia.verificado) {
        var sp = document.createElement("span");
        sp.className = "bandera-licencia";
        texto(sp, "licencia sin verificar");
        li.appendChild(sp);
      }
      ul.appendChild(li);
    });
    cont.appendChild(ul);

    var nota = document.createElement("p");
    nota.style.marginTop = "12px";
    texto(nota, "Los planes viejos se dibujaron sobre cartografía imprecisa. Al cruzar esta zonificación con catastro o con cualquier otra capa hay que respetar la franja de tolerancia de cada plan y reportar \"no determinado\" en los bordes, en vez de dar una certeza que el dibujo no tiene.");
    cont.appendChild(nota);
  }

  // ---------- Arranque ----------
  Promise.all([pedir("datos/transecto.json"), pedir("datos/planes.json"), pedir("datos/zonas.json")])
    .then(function (res) {
      D.transecto = res[0]; D.planes = res[1]; D.zonas = res[2];

      var sinRevisar = D.zonas.zonas.filter(function (z) { return !z.revisado; }).length;
      if (sinRevisar) {
        texto(document.getElementById("avisoRevision"),
          " De las " + D.zonas.zonas.length + " zonas catalogadas, " + sinRevisar +
          " tienen la equivalencia todavía sin revisar por una persona (se marcan con borde punteado).");
      }

      pintarEscala();
      pintarFuentes();
      crearPanel("unico");

      var cantones = cantonesConDatos();
      if (!cantones.length) {
        document.querySelector(".comparar-wrap").textContent = "Todavía no hay ningún cantón con geometría cargada.";
        return;
      }

      // Si vienen de la portada con ?canton=, se abre directo en ese cantón.
      var pedido = clave(new URLSearchParams(location.search).get("canton") || "");
      var inicial = cantones.filter(function (c) { return clave(c) === pedido; })[0] || cantones[0];

      pintarSelectorCantones(cantones, inicial);
      elegirCanton(inicial);
    })
    .catch(function (e) {
      document.querySelector(".comparar-wrap").textContent = "No se pudieron cargar los datos de ORDENA. " + e.message;
    });
})();
