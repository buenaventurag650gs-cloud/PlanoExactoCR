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
    var buscar = document.createElement("input");
    buscar.type = "search";
    buscar.placeholder = "Buscar por código o nombre de zona…";
    buscar.setAttribute("aria-label", "Buscar zona por código o nombre");
    var etqFiltro = document.createElement("span");
    etqFiltro.className = "activo-filtro";
    etqFiltro.hidden = true;
    var limpiar = document.createElement("button");
    limpiar.type = "button";
    texto(limpiar, "Quitar filtro");
    limpiar.hidden = true;
    filtros.appendChild(buscar); filtros.appendChild(etqFiltro); filtros.appendChild(limpiar);
    col.appendChild(filtros);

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
      lf: lf, cargando: cargando, tablaWrap: tablaWrap, pie: pie,
      buscar: buscar, etqFiltro: etqFiltro, limpiar: limpiar,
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
    return p;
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
      texto(o, (pl.vigencia.desde || "").slice(0, 4) + (pl.vigencia.hasta ? "–" + pl.vigencia.hasta.slice(0, 4) : " (vigente)") + " · " + pl.gaceta);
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
      var pill = document.createElement("span");
      pill.className = "pill" + (z.transecto == null ? " sin" : "") + (z.revisado ? "" : " sin-revisar");
      pill.style.background = esc.color;
      if (z.transecto == null) pill.style.color = "#2b2b2b";
      texto(pill, z.transecto == null ? "sin equivalencia" : z.transecto);
      pill.title = esc.nombre + (z.revisado ? "" : " · equivalencia todavía sin revisar por una persona");
      c3.appendChild(pill);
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
    // Un plan nuevo trae sus propios códigos: se limpia el filtro de la vez anterior.
    p.texto = ""; p.escalon = undefined; p.buscar.value = "";
    p.etqFiltro.hidden = true; p.limpiar.hidden = true;
    p.cargando.hidden = false;
    texto(p.cargando, "Consultando el servidor de la Municipalidad de " + plan.canton + "…");
    texto(p.vig, "Vigente desde " + (plan.vigencia.desde || "?") + (plan.vigencia.hasta ? " hasta " + plan.vigencia.hasta : "") + " · " + plan.gaceta);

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
        pintarTabla(p, filas, {}, 0);
        pintarBarraCanton(p, {}, 0);
      });
  }

  function dibujar(p, plan, filas, respuesta) {
    var geo = respuesta.geojson || { features: [] };
    var campoCod = respuesta.campos.codigo;
    var campoNom = respuesta.campos.nombre;

    // Índice de la tabla por código+nombre, y por código solo (cuando el nombre no calza).
    var porCodNom = {}, porCod = {};
    filas.forEach(function (z) {
      porCodNom[clave(z.codigo) + "|" + clave(z.nombre)] = z;
      if (!porCod[clave(z.codigo)]) porCod[clave(z.codigo)] = z;
    });

    var areaPorEscalon = {}, areaPorZona = {}, areaTotal = 0, sinFila = 0;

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
    });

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

    pintarBarraCanton(p, areaPorEscalon, areaTotal);
    pintarTabla(p, filas, areaPorZona, areaTotal);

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
