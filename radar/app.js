/* RADAR — buscador del programa de adquisiciones municipal.
   Lee un solo archivo (datos/programas.json) que arma scripts/radar_adquisiciones.py
   a partir de la consulta pública de SICOP. Acá no se calcula nada que no esté en la
   fuente: ni puntajes, ni probabilidades, ni estimaciones propias. Lo que se ve es lo
   que la municipalidad escribió. */
(function () {
  "use strict";

  var DATOS = null;
  var LINEAS = [];        // una entrada por línea del programa, ya aplanada
  var FILTRADAS = [];
  var MOSTRADAS = 0;
  var POR_TANDA = 60;

  // Los términos que de verdad se buscan en este oficio. El código contable es
  // genérico (una consultoría y un plan regulador comparten objeto del gasto), así
  // que lo que distingue es el texto.
  var ATAJOS = [
    "plan regulador", "estudio tarifario", "inventario vial", "plan quinquenal",
    "catastro", "valoración", "zona marítimo terrestre", "consultoría territorial",
    "agua potable", "bienes inmuebles", "patente", "seguridad ciudadana",
    "alcantarillado", "cementerio",
  ];

  var $ = function (id) { return document.getElementById(id); };

  // ---------------------------------------------------------------- texto

  function pelar(s) {
    // "Valoración" → "valoracion". Para que buscar sin tildes igual encuentre.
    return (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  function miles(n) {
    // 48015000 → "48.015.000". No se usa toLocaleString: según el navegador devuelve
    // espacios en vez de puntos, y en Costa Rica el separador de miles es el punto.
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  function colones(n) {
    if (n === null || n === undefined || isNaN(n)) return "—";
    return "₡" + miles(n);
  }

  function mesLegible(p) {
    // "03-2027" → "marzo 2027"
    var m = /^(\d{2})-(\d{4})$/.exec(p || "");
    if (!m) return p || "—";
    var meses = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
                 "agosto", "setiembre", "octubre", "noviembre", "diciembre"];
    var i = parseInt(m[1], 10) - 1;
    return (meses[i] || m[1]) + " " + m[2];
  }

  function mesOrden(p) {
    var m = /^(\d{2})-(\d{4})$/.exec(p || "");
    return m ? parseInt(m[2] + m[1], 10) : 999999;
  }

  function fechaLegible(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d)) return iso.slice(0, 10);
    return d.toLocaleDateString("es-CR", { day: "numeric", month: "long", year: "numeric" });
  }

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function resaltar(texto, palabras) {
    var salida = esc(texto);
    if (!palabras.length) return salida;
    // Se resalta sobre el texto ya escapado, comparando sin tildes posición a posición.
    var plano = pelar(salida);
    var marcas = [];
    palabras.forEach(function (p) {
      if (!p) return;
      var desde = 0, i;
      while ((i = plano.indexOf(p, desde)) !== -1) {
        marcas.push([i, i + p.length]);
        desde = i + p.length;
      }
    });
    if (!marcas.length) return salida;
    marcas.sort(function (a, b) { return a[0] - b[0]; });
    var juntas = [marcas[0]];
    for (var k = 1; k < marcas.length; k++) {
      var u = juntas[juntas.length - 1];
      if (marcas[k][0] <= u[1]) u[1] = Math.max(u[1], marcas[k][1]);
      else juntas.push(marcas[k]);
    }
    var res = "", prev = 0;
    juntas.forEach(function (t) {
      res += salida.slice(prev, t[0]) + "<mark>" + salida.slice(t[0], t[1]) + "</mark>";
      prev = t[1];
    });
    return res + salida.slice(prev);
  }

  function aNumero(txt) {
    var limpio = (txt || "").replace(/[^\d]/g, "");
    return limpio ? parseInt(limpio, 10) : null;
  }

  // ------------------------------------------------------------ aplanado

  function aplanar() {
    LINEAS = [];
    (DATOS.documentos || []).forEach(function (d) {
      var muni = d.canton ? d.canton.nombre : (d.institucion || "—");
      var prov = d.canton ? d.canton.prov : "";
      (d.lineas || []).forEach(function (l) {
        LINEAS.push({
          muni: muni, prov: prov,
          cod: d.canton ? d.canton.cod : null,
          clase: d.clase || null,
          institucion: d.institucion || "",
          doc: d.doc, publicado: d.publicado, program_id: d.program_id,
          programa: l.programa || "", bien: l.bien || "", detalle: l.detalle || "",
          codigo: l.codigo || "", objeto: l.objeto || "", fuente: l.fuente || "",
          periodo: l.periodo || "", monto: typeof l.monto === "number" ? l.monto : null,
          // Lo que se busca: todo el texto de la línea junto, sin tildes.
          busca: pelar([l.detalle, l.bien, l.programa, muni, d.institucion].join(" ")),
        });
      });
    });
  }

  // ------------------------------------------------------------- filtrar

  function palabrasDeBusqueda() {
    return pelar($("q").value).split(/\s+/).filter(Boolean);
  }

  function filtrar() {
    var palabras = palabrasDeBusqueda();
    var min = aNumero($("min").value);
    var max = aNumero($("max").value);
    var solo84 = $("solo84").checked;

    FILTRADAS = LINEAS.filter(function (l) {
      if (solo84 && l.clase !== "municipalidad") return false;
      if (min !== null && (l.monto === null || l.monto < min)) return false;
      if (max !== null && (l.monto === null || l.monto > max)) return false;
      for (var i = 0; i < palabras.length; i++) {
        if (l.busca.indexOf(palabras[i]) === -1) return false;
      }
      return true;
    });

    var orden = $("orden").value;
    FILTRADAS.sort(function (a, b) {
      if (orden === "monto") return (b.monto || 0) - (a.monto || 0);
      if (orden === "monto-asc") return (a.monto || 0) - (b.monto || 0);
      if (orden === "periodo") return mesOrden(a.periodo) - mesOrden(b.periodo);
      return a.muni.localeCompare(b.muni, "es");
    });

    MOSTRADAS = 0;
    $("resultados").innerHTML = "";
    pintarTanda();
    pintarResumen();
  }

  /* Hay municipalidades que declaran en SICOP montos imposibles: Curridabat suma
     ₡9,8 billones teniendo un presupuesto anual de ₡18,8 mil millones. No se puede
     saber desde acá si es un error al llenar el formulario o un decimal mal puesto,
     así que no se corrige el número: se advierte, y no se suma en los totales. */
  var DUDOSOS = {};          // cantones cuyo programa entero no cuadra
  var PRESUPUESTOS = {};     // presupuesto anual de cada cantón
  var TOPE_NACIONAL = null;  // el presupuesto municipal más alto del país

  /* Una línea no se sostiene si su municipalidad declaró un programa imposible, o si
     la línea sola supera el presupuesto anual de esa municipalidad, o el de la
     municipalidad más grande del país —que es el techo de cualquier compra municipal,
     y el único control posible para las líneas sin cantón. */
  function dudoso(l) {
    if (l.cod && DUDOSOS[l.cod]) return true;
    if (typeof l.monto !== "number") return false;
    var propio = l.cod && PRESUPUESTOS[l.cod];
    if (propio && l.monto > propio) return true;
    return TOPE_NACIONAL !== null && l.monto > TOPE_NACIONAL;
  }

  function porQue(l) {
    if (l.cod && DUDOSOS[l.cod]) {
      return "Esta municipalidad declaró en su programa un monto mayor que " +
        DUDOSOS[l.cod] + " veces su presupuesto anual.";
    }
    var propio = l.cod && PRESUPUESTOS[l.cod];
    if (propio && l.monto > propio) {
      return "Esta sola línea supera el presupuesto anual de toda la municipalidad (" +
        Math.round(l.monto / propio * 100) + "% de él).";
    }
    return "Esta sola línea supera el presupuesto de la municipalidad más grande del país.";
  }

  function pintarResumen() {
    var total = FILTRADAS.reduce(function (s, l) {
      return dudoso(l) ? s : s + (l.monto || 0);
    }, 0);
    var nDudosas = FILTRADAS.filter(dudoso).length;
    var munis = {};
    FILTRADAS.forEach(function (l) { munis[l.muni] = 1; });
    var nMunis = Object.keys(munis).length;
    var r = $("resumen");
    if (!FILTRADAS.length) { r.textContent = ""; return; }
    r.innerHTML = "<b>" + miles(FILTRADAS.length) + "</b> " +
      (FILTRADAS.length === 1 ? "línea" : "líneas") + " en <b>" + nMunis + "</b> " +
      (nMunis === 1 ? "municipalidad" : "municipalidades") +
      ", por un estimado de <b>" + colones(total) + "</b>." +
      (nDudosas ? ' <span class="mut">(' + miles(nDudosas) + " " +
        (nDudosas === 1
          ? "línea queda fuera del total: su municipalidad declaró un monto mayor que varias veces su propio presupuesto."
          : "líneas quedan fuera del total: sus municipalidades declararon montos mayores que varias veces su propio presupuesto.") +
        ")</span>" : "");
  }

  function pintarTanda() {
    var cont = $("resultados");
    var palabras = palabrasDeBusqueda();

    if (!FILTRADAS.length) {
      cont.innerHTML = '<div class="vacio">' + (LINEAS.length
        ? "Nada coincide con esos filtros."
        : "Todavía no hay programas bajados. En enero es cuando las municipalidades publican el del año.") + "</div>";
      $("mas").hidden = true;
      return;
    }

    var hasta = Math.min(MOSTRADAS + POR_TANDA, FILTRADAS.length);
    var trozo = document.createDocumentFragment();
    for (var i = MOSTRADAS; i < hasta; i++) {
      var l = FILTRADAS[i];
      var div = document.createElement("div");
      div.className = "linea";
      var meta = "";
      if (l.programa) meta += '<span class="etq">Programa <b>' + esc(l.programa) + "</b></span>";
      if (l.periodo) meta += '<span class="etq">Arranca <b>' + esc(mesLegible(l.periodo)) + "</b></span>";
      if (l.objeto) meta += '<span class="etq">Objeto del gasto <b>' + esc(l.objeto) + "</b></span>";
      if (l.fuente) meta += '<span class="etq">Fuente <b>' + esc(l.fuente) + "</b></span>";
      if (l.codigo) meta += '<span class="etq">Código SICOP <b>' + esc(l.codigo) + "</b></span>";
      if (l.clase && l.clase !== "municipalidad") meta += '<span class="etq">' + esc(l.institucion) + "</span>";

      div.innerHTML =
        '<div class="linea-alto">' +
          '<div class="linea-muni">' + resaltar(l.muni, palabras) +
            (l.prov ? '<span class="prov">' + esc(l.prov) + "</span>" : "") + "</div>" +
          '<div class="linea-monto' + (dudoso(l) ? " dudoso" : "") + '">' + colones(l.monto) +
            (dudoso(l) ? '<span class="aviso-monto" title="' + esc(porQue(l)) +
              ' La cifra que publicó no se sostiene.">monto no confiable</span>' : "") + "</div>" +
        "</div>" +
        '<p class="linea-qué">' + (l.detalle ? resaltar(l.detalle, palabras) : "<span class='mut'>sin descripción propia</span>") + "</p>" +
        (l.bien ? '<p class="linea-bien">Catálogo SICOP: ' + resaltar(l.bien, palabras) + "</p>" : "") +
        '<div class="linea-meta">' + meta +
        (l.program_id ? '<a class="fuente-link" target="_blank" rel="noopener" href="' +
          "https://www.sicop.go.cr/portal/ap/PT_DetalleProgramaAdquisicionesView.jsp?program_id=" +
          encodeURIComponent(l.program_id) + '">Ver en SICOP ↗</a>' : "") + "</div>";
      trozo.appendChild(div);
    }
    cont.appendChild(trozo);
    MOSTRADAS = hasta;
    $("mas").hidden = MOSTRADAS >= FILTRADAS.length;
    $("mas").textContent = "Ver más (" + miles(FILTRADAS.length - MOSTRADAS) + " restantes)";
  }

  // --------------------------------------------- las 84 municipalidades

  /* La tabla de las 84 la arma ahora ficha.js, con las cifras del índice de la ficha:
     acá solo se podía mostrar quién había publicado en SICOP, y como lo ha publicado una
     sola municipalidad eran 83 filas diciendo "sin programa publicado". */


  // ------------------------------------------------------------------ CSV

  function bajarCSV() {
    var cols = ["Cantón", "Provincia", "Institución", "Descripción", "Catálogo SICOP",
                "Monto estimado (CRC)", "Programa o proyecto", "Objeto del gasto",
                "Fuente de financiamiento", "Código SICOP", "Mes de arranque",
                "Documento", "Publicado"];
    var filas = FILTRADAS.map(function (l) {
      return [l.muni, l.prov, l.institucion, l.detalle, l.bien, l.monto, l.programa,
              l.objeto, l.fuente, l.codigo, l.periodo, l.doc, l.publicado];
    });
    var txt = [cols].concat(filas).map(function (f) {
      return f.map(function (v) {
        var s = v === null || v === undefined ? "" : String(v);
        return /[",;\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(";");
    }).join("\r\n");
    // BOM para que Excel en español abra las tildes bien.
    var blob = new Blob(["\ufeff" + txt], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "radar-programa-adquisiciones.csv";
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // -------------------------------------------------------------- armado

  function armarAtajos() {
    var cont = $("atajos");
    ATAJOS.forEach(function (t) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = t;
      b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", function () {
        var activo = b.getAttribute("aria-pressed") === "true";
        cont.querySelectorAll("button").forEach(function (o) { o.setAttribute("aria-pressed", "false"); });
        b.setAttribute("aria-pressed", activo ? "false" : "true");
        $("q").value = activo ? "" : t;
        filtrar();
      });
      cont.appendChild(b);
    });
  }

  /* Las pestañas se leen del propio HTML (cada botón dice a qué panel controla), para
     que agregar una sea solo agregar el botón y su sección, sin tocar esto. */
  function armarPestañas() {
    var botones = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
    botones.forEach(function (b) {
      b.addEventListener("click", function () {
        botones.forEach(function (o) {
          var sel = o === b;
          var panel = $(o.getAttribute("aria-controls"));
          o.setAttribute("aria-selected", String(sel));
          if (panel) panel.hidden = !sel;
        });
      });
    });
  }

  function retardado(fn, ms) {
    var t = null;
    return function () { clearTimeout(t); t = setTimeout(fn, ms); };
  }

  function pintarEstado() {
    var docs = DATOS.documentos || [];
    var munis = {};
    docs.forEach(function (d) { if (d.clase === "municipalidad" && d.canton) munis[d.canton.cod] = 1; });
    var n = Object.keys(munis).length;
    var lineas = LINEAS.length;
    $("estado").textContent = n
      ? n + " de 84 municipalidades con programa publicado · " +
        miles(lineas) + " líneas · al " + fechaLegible(DATOS.generado)
      : "Todavía no hay programas de municipalidades. La ley pide publicarlos en el primer mes del periodo presupuestario, así que lo normal es que lleguen en enero.";
    // El aviso de la portada se reescribió a mano y ya no lo manda el archivo de datos.
    var av = $("aviso-proyeccion");
    if (DATOS.aviso && av) av.textContent = DATOS.aviso;
    var cob = $("aviso-cobertura");
    if (DATOS.cobertura && cob) cob.textContent = DATOS.cobertura;
    var b = (DATOS.bajadas || []).length;
    $("pie-bajadas").textContent = b ? "Van " + b + (b === 1 ? " bajada guardada." : " bajadas guardadas.") : "";
  }

  function arrancar() {
    aplanar();
    pintarEstado();
    armarAtajos();
    armarPestañas();

    var alTeclear = retardado(filtrar, 180);
    ["q", "min", "max"].forEach(function (id) { $(id).addEventListener("input", alTeclear); });
    $("orden").addEventListener("change", filtrar);
    $("solo84").addEventListener("change", filtrar);
    $("mas").addEventListener("click", pintarTanda);
    $("bajar-csv").addEventListener("click", bajarCSV);
    $("limpiar").addEventListener("click", function () {
      $("q").value = ""; $("min").value = ""; $("max").value = "";
      $("orden").value = "monto"; $("solo84").checked = true;
      $("atajos").querySelectorAll("button").forEach(function (o) { o.setAttribute("aria-pressed", "false"); });
      filtrar();
    });

    filtrar();
  }

  fetch("datos/sicop_revision.json", { cache: "no-store" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .catch(function () { return null; })
    .then(function (rev) {
      if (!rev) return;
      DUDOSOS = rev.cantones || {};
      PRESUPUESTOS = rev.presupuestos || {};
      TOPE_NACIONAL = typeof rev.tope_nacional === "number" ? rev.tope_nacional : null;
    });

  fetch("datos/programas.json", { cache: "no-store" })
    .then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    })
    .then(function (d) { DATOS = d; arrancar(); })
    .catch(function (e) {
      var s = $("estado");
      s.className = "estado falla";
      s.textContent = "No se pudo leer el programa de adquisiciones (" + e.message + ").";
    });
})();
