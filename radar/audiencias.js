/* RADAR — las convocatorias a audiencia pública.
 *
 * El acto que más temprano avisa: una municipalidad que convoca a audiencia pública
 * sobre su plan regulador o sus tarifas está anunciando, con semanas de antelación,
 * algo que todavía no ha contratado. Hoy eso lo ve quien lee La Gaceta todos los días.
 *
 * Los datos los deja armados scripts/radar_gaceta.py en datos/gaceta/audiencias.json
 * (56 KB), para no tener que bajar los 29 MB de La Gaceta entera.
 */
(function () {
  "use strict";

  var DATOS = null;
  var TEMA = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function fechaLegible(f) {
    if (!f) return "";
    var p = String(f).split("-");
    if (p.length < 3) return f;
    var meses = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
      "agosto", "setiembre", "octubre", "noviembre", "diciembre"];
    return Number(p[2]) + " de " + meses[Number(p[1]) - 1] + " de " + p[0];
  }

  function hoy() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") +
      "-" + String(d.getDate()).padStart(2, "0");
  }

  function enlaceGaceta(fecha) {
    if (!fecha) return null;
    var p = String(fecha).split("-");
    if (p.length < 3) return null;
    return "https://www.imprentanacional.go.cr/gaceta/?date=" + p[2] + "/" + p[1] + "/" + p[0];
  }

  function botonFuente(url) {
    return url
      ? '<a class="fuente-link" href="' + esc(url) + '" target="_blank" rel="noopener">Ver en La Gaceta ↗</a>'
      : "";
  }

  function quien(a) {
    var c = a.canton;
    if (c && c.nombre) return c.nombre + " · " + c.prov;
    // Los concejos municipales de distrito no son cantón: se nombran como vienen.
    return (a.institucion || "").replace(/^CONCEJO MUNICIPAL DE DISTRITO DE\s*/i, "Concejo de ");
  }

  function pintarUna(a, esFutura) {
    var temas = (a.temas || []).map(function (t) {
      return '<span class="badge tema-etq">' + esc(t) + "</span>";
    }).join("");

    var cuando = a.cuando
      ? '<p class="a-cuando' + (esFutura ? " futura" : "") + '">' +
        (esFutura ? "Audiencia el " : "Fue el ") + esc(fechaLegible(a.cuando)) + "</p>"
      : '<p class="a-cuando mut">La fecha de la audiencia está en el texto de la ' +
        "publicación, pero no se pudo determinar con certeza.</p>";

    return '<article class="audiencia card' + (esFutura ? " futura" : "") + '">' +
      '<div class="a-cab"><h4>' + esc(quien(a)) + "</h4>" +
      '<span class="mut a-pub">publicada el ' + esc(fechaLegible(a.publicada)) + "</span></div>" +
      cuando +
      (temas ? '<div class="m-etqs">' + temas + "</div>" : "") +
      (a.extracto ? '<p class="a-extracto mut">' + esc(a.extracto) + "</p>" : "") +
      botonFuente(enlaceGaceta(a.publicada)) +
      "</article>";
  }

  function pintar() {
    var destino = document.getElementById("a-cuerpo");
    if (!destino || !DATOS) return;

    var lista = DATOS.audiencias.filter(function (a) {
      return !TEMA || (a.temas || []).indexOf(TEMA) !== -1;
    });

    var ahora = hoy();
    var futuras = lista.filter(function (a) { return a.cuando && a.cuando >= ahora; });
    var pasadas = lista.filter(function (a) { return !(a.cuando && a.cuando >= ahora); });

    var htm = "";
    if (futuras.length) {
      htm += '<section class="bloque"><h3>Todavía por venir</h3>' +
        '<p class="mut nota">Convocatorias cuya audiencia aún no se ha celebrado.</p>' +
        '<div class="audiencias">' +
        futuras.map(function (a) { return pintarUna(a, true); }).join("") + "</div></section>";
    }
    htm += '<section class="bloque"><h3>' +
      (futuras.length ? "Las demás, de la más reciente" : "De la más reciente") + "</h3>" +
      '<div class="audiencias">' +
      pasadas.map(function (a) { return pintarUna(a, false); }).join("") + "</div></section>";

    if (!lista.length) htm = '<p class="mut">No hay convocatorias con ese tema.</p>';
    destino.innerHTML = htm;
  }

  function armarFiltros() {
    var caja = document.getElementById("a-temas");
    if (!caja) return;
    var cuenta = {};
    DATOS.audiencias.forEach(function (a) {
      (a.temas || []).forEach(function (t) { cuenta[t] = (cuenta[t] || 0) + 1; });
    });
    var temas = Object.keys(cuenta).sort(function (x, y) { return cuenta[y] - cuenta[x]; });
    caja.innerHTML = temas.map(function (t) {
      return '<button type="button" class="chip" data-tema="' + esc(t) + '" aria-pressed="false">' +
        esc(t) + ' <span class="mut">' + cuenta[t] + "</span></button>";
    }).join("");
    caja.addEventListener("click", function (ev) {
      var b = ev.target.closest("button[data-tema]");
      if (!b) return;
      var activa = b.getAttribute("aria-pressed") === "true";
      caja.querySelectorAll("button[data-tema]").forEach(function (x) {
        x.setAttribute("aria-pressed", "false");
      });
      if (!activa) { b.setAttribute("aria-pressed", "true"); TEMA = b.dataset.tema; }
      else { TEMA = null; }
      pintar();
    });
  }

  function arrancar() {
    if (!document.getElementById("a-cuerpo")) return;
    fetch("datos/gaceta/audiencias.json")
      .then(function (r) { return r.json(); })
      .then(function (d) {
        DATOS = d;
        var av = document.getElementById("a-aviso");
        if (av) av.textContent = d.aviso;
        var res = document.getElementById("a-resumen");
        if (res) {
          var conFecha = d.audiencias.filter(function (a) { return a.cuando; }).length;
          res.innerHTML = "<b>" + d.audiencias.length + "</b> convocatorias encontradas en " +
            "La Gaceta · <b>" + conFecha + "</b> con fecha de audiencia identificable.";
        }
        armarFiltros();
        pintar();
      })
      .catch(function () {
        var c = document.getElementById("a-cuerpo");
        if (c) c.innerHTML = '<p class="mut">No se pudieron cargar las convocatorias.</p>';
      });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arrancar);
  else arrancar();
})();
