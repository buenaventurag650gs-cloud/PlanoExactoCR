/* RADAR — ficha por municipalidad: junta los cinco momentos (SIPP momentos 0/1/3,
   SICOP momento 2, La Gaceta momento 4) que ya vienen consolidados y partidos por
   cantón en datos/ficha/<cod>.json. Acá tampoco se calcula nada que no esté en la
   fuente, salvo sumas simples (presupuesto, gastado) y la bandera de "posible
   correspondencia" por palabra clave o por nombre de programa — que son del lado
   del servidor (scripts/radar_ficha.py), no inventadas acá. */
(function () {
  "use strict";

  var INDICE = null;
  var CACHE = {};          // cod -> ficha ya bajada
  var ACTUAL = null;       // ficha del cantón que se está viendo
  var PALABRA = null;      // palabra clave activa, o null

  var $ = function (id) { return document.getElementById(id); };

  function pelar(s) {
    return (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }
  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function miles(n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }
  function colones(n) {
    if (n === null || n === undefined || isNaN(n)) return "—";
    return "₡" + miles(n);
  }
  function fechaLegible(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d)) return iso.slice(0, 10);
    return d.toLocaleDateString("es-CR", { day: "numeric", month: "long", year: "numeric" });
  }
  function anioDePeriodo(p) {
    var m = /^(\d{2})-(\d{4})$/.exec(p || "");
    return m ? m[2] : null;
  }
  function anioDeFecha(f) {
    var m = /^(\d{4})-/.exec(f || "");
    return m ? m[1] : null;
  }

  // ----------------------------------------------------------- índice / selector

  function cargarIndice() {
    return fetch("datos/ficha/indice.json", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { INDICE = d; return d; });
  }

  function armarSelector() {
    var sel = $("f-canton");
    INDICE.cantones.forEach(function (c) {
      var o = document.createElement("option");
      o.value = c.cod;
      var total = c.n0 + c.n1 + c.n2 + c.n3 + c.n4;
      o.textContent = c.nombre + " (" + c.prov + ") — " + miles(total) + " registros";
      sel.appendChild(o);
    });
  }

  function armarAtajos() {
    var cont = $("f-atajos");
    cont.innerHTML = "";
    (INDICE.atajos || []).forEach(function (t) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = t;
      b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", function () {
        var activo = b.getAttribute("aria-pressed") === "true";
        cont.querySelectorAll("button").forEach(function (o) { o.setAttribute("aria-pressed", "false"); });
        b.setAttribute("aria-pressed", activo ? "false" : "true");
        PALABRA = activo ? null : t;
        pintar();
      });
      cont.appendChild(b);
    });
  }

  // ------------------------------------------------------------------ cargar

  function cargarCanton(cod) {
    if (CACHE[cod]) return Promise.resolve(CACHE[cod]);
    $("f-estado").textContent = "Cargando…";
    return fetch("datos/ficha/" + cod + ".json", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { CACHE[cod] = d; return d; });
  }

  // -------------------------------------------------------------- agrupar

  function agruparPorAnio(ficha) {
    var anios = {};
    function fila(anio) {
      if (!anio) anio = "s/f";
      if (!anios[anio]) anios[anio] = { m0: [], m1: [], m2: [], m3: [], m4: [] };
      return anios[anio];
    }
    (ficha.momento0 || []).forEach(function (r) { fila(r.anio).m0.push(r); });
    (ficha.momento1 || []).forEach(function (r) { fila(r.anio).m1.push(r); });
    (ficha.momento2 || []).forEach(function (r) { fila(anioDePeriodo(r.periodo)).m2.push(r); });
    (ficha.momento3 || []).forEach(function (r) { fila(r.anio).m3.push(r); });
    (ficha.momento4 || []).forEach(function (r) { fila(anioDeFecha(r.fecha)).m4.push(r); });
    return anios;
  }

  function coincide(r) {
    if (!PALABRA) return true;
    return (r.palabras || []).indexOf(PALABRA) !== -1;
  }

  // ----------------------------------------------------------------- pintar

  function badgeTema(palabras) {
    if (!palabras || !palabras.length) return "";
    return palabras.map(function (p) {
      return '<span class="badge tema" title="Posible correspondencia por palabra clave">' + esc(p) + "</span>";
    }).join(" ");
  }

  function tieneEnProgramasSicop(ficha, programaNorm) {
    if (!programaNorm) return false;
    return (ficha.momento2 || []).some(function (r) { return r.programa_norm === programaNorm; });
  }
  function tieneEnPlanificacionSipp(ficha, programaNorm) {
    if (!programaNorm) return false;
    return (ficha.momento1 || []).some(function (r) { return r.programa_norm === programaNorm; });
  }

  function pintarMomento0(filas) {
    if (!filas.length) return "";
    return '<div class="m-bloque"><h4>0 · Lo que pidió vs lo que le aprobaron <span class="mut">(SIPP, documentos de presupuesto)</span></h4>' +
      filas.map(function (r) {
        return '<div class="m-item">' +
          '<span class="etq">' + esc(r.documento || "documento") + "</span>" +
          '<span class="etq">Estado <b>' + esc(r.estado || "—") + "</b></span>" +
          '<span class="etq">Egreso propuesto <b>' + colones(r.egreso_propuesto) + "</b></span>" +
          '<span class="etq">Egreso aprobado <b>' + colones(r.egreso_aprobado) + "</b></span>" +
          "</div>";
      }).join("") + "</div>";
  }

  function pintarMomento1(filas, ficha) {
    var vistas = filas.filter(coincide);
    if (!vistas.length) return "";
    var sPres = filas.reduce(function (s, r) { return s + (r.presupuesto || 0); }, 0);
    var sGast = filas.reduce(function (s, r) { return s + (r.gastado || 0); }, 0);
    return '<div class="m-bloque"><h4>1 y 3 · Lo que planificó y lo que gastó <span class="mut">(SIPP, plan operativo)</span></h4>' +
      '<p class="m-suma mut">Total presupuestado y gastado del año, todas las partidas: <b>' + colones(sPres) + '</b> presupuesto · <b>' + colones(sGast) + "</b> gastado</p>" +
      vistas.slice(0, 40).map(function (r) {
        var puente = tieneEnProgramasSicop(ficha, r.programa_norm)
          ? '<span class="badge puente" title="Mismo nombre de programa presupuestario aparece en el programa de adquisiciones de SICOP — posible correspondencia, no un hecho probado">↳ también en SICOP (posible)</span>'
          : "";
        var texto = r.meta || r.objetivo || r.producto || "";
        return '<div class="m-item">' +
          '<p class="m-texto">' + esc(texto) + "</p>" +
          '<div class="m-etqs">' +
          (r.programa ? '<span class="etq">Programa <b>' + esc(r.programa) + "</b></span>" : "") +
          '<span class="etq">Presupuesto <b>' + colones(r.presupuesto) + "</b></span>" +
          '<span class="etq">Gastado <b>' + colones(r.gastado) + "</b></span>" +
          (r.previsto !== null && r.previsto !== undefined ? '<span class="etq">Previsto <b>' + esc(r.previsto) + "</b> · Resultado <b>" + esc(r.resultado) + "</b></span>" : "") +
          badgeTema(r.palabras) + puente +
          "</div></div>";
      }).join("") +
      (vistas.length > 40 ? '<p class="mut">y ' + miles(vistas.length - 40) + " más…</p>" : "") + "</div>";
  }

  function pintarMomento2(filas, ficha) {
    var vistas = filas.filter(coincide);
    if (!vistas.length) return "";
    return '<div class="m-bloque"><h4>2 · Lo que pensó comprar <span class="mut">(SICOP, programa de adquisiciones)</span></h4>' +
      vistas.map(function (r) {
        var puente = tieneEnPlanificacionSipp(ficha, r.programa_norm)
          ? '<span class="badge puente" title="Mismo nombre de programa presupuestario aparece en el plan operativo del SIPP — posible correspondencia, no un hecho probado">↳ también en el plan operativo (posible)</span>'
          : "";
        return '<div class="m-item">' +
          '<p class="m-texto">' + esc(r.detalle || r.bien || "sin descripción propia") + "</p>" +
          '<div class="m-etqs">' +
          (r.programa ? '<span class="etq">Programa <b>' + esc(r.programa) + "</b></span>" : "") +
          '<span class="etq">Monto estimado <b>' + colones(r.monto) + "</b></span>" +
          (r.periodo ? '<span class="etq">Arranca <b>' + esc(r.periodo) + "</b></span>" : "") +
          badgeTema(r.palabras) + puente +
          "</div></div>";
      }).join("") + "</div>";
  }

  function pintarMomento3(filas) {
    if (!filas.length) return "";
    return '<div class="m-bloque"><h4>Superávit / Déficit <span class="mut">(SIPP, liquidación)</span></h4>' +
      filas.map(function (r) {
        return '<div class="m-item">' +
          '<span class="etq">' + esc(r.tipo_superavit || "—") + "</span>" +
          '<span class="etq">Monto <b>' + colones(r.monto) + "</b></span>" +
          '<span class="etq">Estado <b>' + esc(r.estado || "—") + "</b></span>" +
          "</div>";
      }).join("") + "</div>";
  }

  function pintarMomento4(filas) {
    var vistas = filas.filter(coincide);
    if (!vistas.length) return "";
    return '<div class="m-bloque"><h4>4 · Lo que llegó a ser público <span class="mut">(La Gaceta)</span></h4>' +
      vistas.map(function (r) {
        return '<div class="m-item">' +
          '<div class="m-etqs">' +
          '<span class="etq">' + esc(fechaLegible(r.fecha)) + "</span>" +
          '<span class="etq">' + esc(r.seccion || "") + "</span>" +
          badgeTema(r.palabras) +
          "</div>" +
          '<p class="m-texto">' + esc((r.texto || "").slice(0, 320)) + ((r.texto || "").length > 320 ? "…" : "") + "</p>" +
          "</div>";
      }).join("") + "</div>";
  }

  function pintar() {
    if (!ACTUAL) return;
    var anios = agruparPorAnio(ACTUAL);
    var claves = Object.keys(anios).sort(function (a, b) { return b.localeCompare(a); });

    var cuerpo = claves.map(function (anio) {
      var g = anios[anio];
      var hayAlgo = g.m0.length || g.m1.length || g.m2.length || g.m3.length || g.m4.length;
      if (!hayAlgo) return "";
      var htm1 = pintarMomento1(g.m1, ACTUAL);
      var htm2 = pintarMomento2(g.m2, ACTUAL);
      var htm4 = pintarMomento4(g.m4);
      // Si hay palabra clave activa y ningún momento con texto libre la tiene este
      // año, no vale la pena mostrar el año completo solo por los momentos 0 y 3.
      if (PALABRA && !htm1 && !htm2 && !htm4) return "";
      return '<details class="m-anio card" open>' +
        "<summary>" + anio + "</summary>" +
        '<div class="m-cuerpo">' +
        pintarMomento0(g.m0) + htm1 + htm2 + pintarMomento3(g.m3) + htm4 +
        "</div></details>";
    }).join("");

    $("f-cuerpo").innerHTML = cuerpo || '<div class="vacio">' +
      (PALABRA ? "Esa palabra clave no aparece en los datos de esta municipalidad." : "No hay datos para esta municipalidad todavía.") +
      "</div>";
  }

  function alElegirCanton() {
    var cod = $("f-canton").value;
    if (!cod) { ACTUAL = null; $("f-cuerpo").innerHTML = ""; $("f-estado").textContent = ""; return; }
    cargarCanton(cod).then(function (ficha) {
      ACTUAL = ficha;
      $("f-estado").textContent = "";
      pintar();
    }).catch(function (e) {
      $("f-estado").textContent = "No se pudo cargar la ficha (" + e.message + ").";
    });
  }

  function arrancar() {
    cargarIndice().then(function () {
      armarSelector();
      armarAtajos();
      $("f-aviso").textContent = INDICE.aviso || "";
      $("f-canton").addEventListener("change", alElegirCanton);
    }).catch(function (e) {
      $("f-estado").textContent = "No se pudo cargar el índice de la ficha (" + e.message + ").";
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", arrancar);
  } else {
    arrancar();
  }
})();
