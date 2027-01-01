/* RADAR — gestión de residuos sólidos.
 *
 * La basura es el segundo servicio municipal más caro, después de la vialidad: casi
 * ₡1 de cada ₡10 del presupuesto municipal del país. Y es el único donde se puede ver,
 * con el desglose por partida, si la municipalidad lo hace con gente y camiones propios
 * o si le paga a un tercero — que es la decisión que más plata mueve en el servicio.
 *
 * Los datos los deja armados scripts/radar_residuos.py en datos/residuos.json.
 * Los gráficos se dibujan a mano en SVG, sin librerías, y sin color propio: todo sale
 * de las variables CSS del sitio, para que sigan el modo claro y el oscuro.
 */
(function () {
  "use strict";

  var DATOS = null;
  var ORDEN = "peso";
  var ABIERTO = null;

  var G = { ancho: 760, izq: 132, der: 92, arr: 10, fila: 19 };

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* toLocaleString("es-CR") mete a veces un espacio duro que rompe el ancho de las
     columnas, así que los miles se ponen a mano. */
  function miles(n) {
    var s = String(Math.round(Math.abs(n))), out = "", i;
    for (i = 0; i < s.length; i++) {
      out += s[i];
      if ((s.length - 1 - i) % 3 === 0 && i < s.length - 1) out += ".";
    }
    return (n < 0 ? "-" : "") + out;
  }

  function colones(n) {
    if (n == null) return "—";
    if (Math.abs(n) >= 1e9) return "₡" + (n / 1e9).toFixed(1).replace(".", ",") + " mil M";
    if (Math.abs(n) >= 1e6) return "₡" + Math.round(n / 1e6) + " M";
    return "₡" + miles(n);
  }

  function fechaLegible(f) {
    if (!f) return "";
    var p = String(f).split("-");
    if (p.length < 3) return f;
    var meses = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
      "agosto", "setiembre", "octubre", "noviembre", "diciembre"];
    return Number(p[2]) + " de " + meses[Number(p[1]) - 1] + " de " + p[0];
  }

  var NOMBRE_TIPO = {
    audiencia: "Convocatoria a audiencia",
    tarifa: "Tarifa o estudio tarifario",
    reglamento: "Reglamento",
    plan: "Plan de gestión integral",
    "contratación": "Contratación",
    otro: "Otro acto"
  };

  function mediana(xs) {
    if (!xs.length) return null;
    var s = xs.slice().sort(function (a, b) { return a - b; });
    var m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  // ------------------------------------------------- lo que pesa la basura
  /* Barras horizontales de las que más pesan, con la mediana nacional marcada: la
     pregunta que contesta es "¿mi municipalidad gasta mucho o poco comparada con
     las demás?", y sin la mediana una barra sola no dice nada. */
  function graficoPeso(cantones) {
    var con = cantones.filter(function (c) { return c.peso != null; });
    if (!con.length) return "";
    var med = mediana(con.map(function (c) { return c.peso; }));
    var top = con.slice().sort(function (a, b) { return b.peso - a.peso; }).slice(0, 20);
    var max = top[0].peso;
    var alto = G.arr + top.length * G.fila + 26;
    var ancho = G.ancho - G.izq - G.der;
    var x = function (v) { return G.izq + (v / max) * ancho; };

    var s = '<svg class="g" viewBox="0 0 ' + G.ancho + " " + alto + '" role="img" ' +
      'aria-label="Las 20 municipalidades donde la basura pesa más dentro del presupuesto">';

    top.forEach(function (c, i) {
      var y = G.arr + i * G.fila;
      s += '<text class="s-rotulo" x="' + (G.izq - 7) + '" y="' + (y + 11) +
        '" text-anchor="end">' + esc(c.nombre) + "</text>";
      s += '<rect class="s-gast" x="' + G.izq + '" y="' + (y + 3) +
        '" width="' + (x(c.peso) - G.izq) + '" height="' + (G.fila - 7) + '" rx="2"/>';
      s += '<text class="s-monto" x="' + (x(c.peso) + 6) + '" y="' + (y + 11) + '">' +
        String(c.peso).replace(".", ",") + "% · " + colones(c.residuos) + "</text>";
    });

    if (med != null && med <= max) {
      var xm = x(med);
      s += '<line class="g-linea pais" x1="' + xm + '" y1="' + G.arr +
        '" x2="' + xm + '" y2="' + (G.arr + top.length * G.fila) + '"/>';
      s += '<text class="g-eje" x="' + xm + '" y="' + (G.arr + top.length * G.fila + 16) +
        '" text-anchor="middle">mediana del país: ' +
        med.toFixed(1).replace(".", ",") + "%</text>";
    }
    return s + "</svg>";
  }

  // ------------------------------------------------------ en qué partida
  /* Barras apiladas: es la lectura que no se ve en ninguna otra parte. Una
     municipalidad que gasta casi todo en "Servicios" le paga a un tercero; una que
     gasta en "Remuneraciones" y "Bienes duraderos" lo hace con gente y camiones
     propios. Son dos maneras muy distintas de sostener el mismo servicio. */
  function graficoPartidas(cantones) {
    var con = cantones.filter(function (c) { return c.partidas && Object.keys(c.partidas).length; });
    if (!con.length) return "";

    var nombres = {};
    con.forEach(function (c) {
      Object.keys(c.partidas).forEach(function (p) { nombres[p] = (nombres[p] || 0) + c.partidas[p]; });
    });
    var orden = Object.keys(nombres).sort(function (a, b) { return nombres[b] - nombres[a]; });
    var clases = ["p1", "p2", "p3", "p4", "p5", "p6"];

    var filaAlto = 34;
    var alto = G.arr + con.length * filaAlto + 10;
    var ancho = G.ancho - G.izq - 80;
    var s = '<svg class="g" viewBox="0 0 ' + G.ancho + " " + alto + '" role="img" ' +
      'aria-label="En qué partida se va la plata de la basura">';

    con.forEach(function (c, i) {
      var y = G.arr + i * filaAlto;
      var total = 0;
      orden.forEach(function (p) { total += c.partidas[p] || 0; });
      if (!total) return;
      s += '<text class="s-rotulo" x="' + (G.izq - 7) + '" y="' + (y + 17) +
        '" text-anchor="end">' + esc(c.nombre) + "</text>";
      var x0 = G.izq;
      orden.forEach(function (p, k) {
        var v = c.partidas[p] || 0;
        if (!v) return;
        var w = (v / total) * ancho;
        s += '<rect class="p-seg ' + clases[k % clases.length] + '" x="' + x0 +
          '" y="' + (y + 5) + '" width="' + w + '" height="18">' +
          "<title>" + esc(p) + ": " + colones(v) + " (" +
          Math.round(v / total * 100) + "%)</title></rect>";
        if (w > 42) {
          s += '<text class="p-pct" x="' + (x0 + w / 2) + '" y="' + (y + 18) +
            '" text-anchor="middle">' + Math.round(v / total * 100) + "%</text>";
        }
        x0 += w;
      });
      s += '<text class="s-monto" x="' + (G.izq + ancho + 7) + '" y="' + (y + 18) + '">' +
        colones(total) + "</text>";
    });
    s += "</svg>";

    var llaves = orden.map(function (p, k) {
      return '<span class="g-llave ' + clases[k % clases.length] + '"></span> ' + esc(p);
    }).join(" ");
    return s + '<p class="g-pie mut">' + llaves + "</p>";
  }

  // ------------------------------------------------------------- la tabla
  function pintarTabla() {
    var cs = DATOS.cantones.slice();
    var cmp = {
      peso: function (a, b) { return (b.peso || -1) - (a.peso || -1); },
      monto: function (a, b) { return (b.residuos || -1) - (a.residuos || -1); },
      nombre: function (a, b) { return a.nombre.localeCompare(b.nombre, "es"); },
      sicop: function (a, b) { return b.sicop_lineas - a.sicop_lineas; },
      gaceta: function (a, b) { return b.gaceta.length - a.gaceta.length; }
    };
    cs.sort(cmp[ORDEN] || cmp.peso);

    var filas = cs.map(function (c) {
      return '<tr tabindex="0" data-cod="' + c.cod + '">' +
        "<th>" + esc(c.nombre) + '<span class="prov mut"> ' + esc(c.prov) + "</span></th>" +
        '<td class="num">' + (c.residuos ? colones(c.residuos) : "—") + "</td>" +
        '<td class="num">' + (c.peso != null ? String(c.peso).replace(".", ",") + "%" : "—") + "</td>" +
        '<td class="num">' + (c.sicop_lineas || "—") + "</td>" +
        '<td class="num">' + (c.gaceta.length || "—") + "</td>" +
        "<td>" + (c.partidas ? "sí" : '<span class="mut">—</span>') + "</td>" +
        "</tr>";
    }).join("");

    $("r-tabla").innerHTML =
      '<div class="tabla-wrap"><table class="tabla tabla-comparar">' +
      "<thead><tr>" +
      '<th data-orden="nombre">Cantón</th>' +
      '<th data-orden="monto" class="num">Presupuestó en basura</th>' +
      '<th data-orden="peso" class="num">De su presupuesto</th>' +
      '<th data-orden="sicop" class="num">Líneas en SICOP</th>' +
      '<th data-orden="gaceta" class="num">Publicaciones</th>' +
      "<th>Desglose por partida</th>" +
      "</tr></thead><tbody>" + filas + "</tbody></table></div>";

    Array.prototype.forEach.call($("r-tabla").querySelectorAll("th[data-orden]"), function (th) {
      th.addEventListener("click", function () { ORDEN = th.getAttribute("data-orden"); pintarTabla(); });
    });
    Array.prototype.forEach.call($("r-tabla").querySelectorAll("tbody tr"), function (tr) {
      function abrir() { abrirCanton(tr.getAttribute("data-cod")); }
      tr.addEventListener("click", abrir);
      tr.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); abrir(); }
      });
    });
  }

  // --------------------------------------------------- el detalle de una
  function abrirCanton(cod) {
    var c = null, i;
    for (i = 0; i < DATOS.cantones.length; i++) {
      if (DATOS.cantones[i].cod === cod) { c = DATOS.cantones[i]; break; }
    }
    if (!c) return;
    ABIERTO = cod;

    var h = '<h3 class="f-titulo">' + esc(c.nombre) +
      '<span class="mut"> · ' + esc(c.prov) + "</span></h3>";

    h += '<div class="cifras">' +
      '<div class="cifra"><span class="cifra-rotulo">Presupuestó en basura' +
      (c.anio ? " (" + c.anio + ")" : "") + '</span><span class="cifra-dato">' +
      colones(c.residuos) + "</span>" +
      (c.peso != null ? '<span class="cifra-pie">' + String(c.peso).replace(".", ",") +
        "% de todo su presupuesto</span>" : "") + "</div>" +
      '<div class="cifra"><span class="cifra-rotulo">Anunció comprar en SICOP</span>' +
      '<span class="cifra-dato">' + (c.sicop_monto ? colones(c.sicop_monto) : "—") + "</span>" +
      '<span class="cifra-pie">' + (c.sicop_lineas || 0) + " líneas" +
      (c.sicop_fuera ? " · " + c.sicop_fuera + " sin monto confiable" : "") + "</span></div>" +
      '<div class="cifra"><span class="cifra-rotulo">Publicó en La Gaceta</span>' +
      '<span class="cifra-dato">' + (c.gaceta.length || "—") + "</span>" +
      '<span class="cifra-pie">sobre el servicio de basura</span></div>' +
      "</div>";

    if (c.partidas) {
      var tot = 0, k;
      for (k in c.partidas) tot += c.partidas[k];
      h += '<div class="bloque"><h3>En qué se va</h3>' +
        '<p class="nota mut">Del desglose por cuenta del SIPP. Dice si el servicio lo ' +
        "sostiene con gente y equipo propios o pagándole a un tercero.</p><ul class=\"lista-part\">";
      Object.keys(c.partidas).forEach(function (p) {
        h += "<li><b>" + esc(p) + "</b> " + colones(c.partidas[p]) +
          ' <span class="mut">(' + Math.round(c.partidas[p] / tot * 100) + "%)</span></li>";
      });
      h += "</ul></div>";
    }

    if (c.sicop_ejemplos && c.sicop_ejemplos.length) {
      h += '<div class="bloque"><h3>Lo que anunció comprar</h3><ul class="lista-part">';
      c.sicop_ejemplos.forEach(function (e) {
        h += "<li>" + esc(e.que) + " — <b>" + colones(e.monto) + "</b></li>";
      });
      h += "</ul></div>";
    }

    if (c.gaceta.length) {
      h += '<div class="bloque"><h3>Lo que publicó</h3><div class="audiencias">';
      c.gaceta.slice(0, 8).forEach(function (p) {
        h += '<article class="audiencia card">' +
          '<div class="a-cab"><h4>' + esc(NOMBRE_TIPO[p.tipo] || "Acto") + "</h4>" +
          '<span class="a-pub mut">' + esc(fechaLegible(p.fecha)) + "</span></div>" +
          '<p class="a-extracto mut">' + esc(p.extracto) + "</p></article>";
      });
      h += "</div></div>";
    }

    $("r-detalle").innerHTML = h;
    $("r-detalle").hidden = false;
    $("r-detalle").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // -------------------------------------------------------------- arranque
  function pintar() {
    var p = DATOS.pais;
    $("r-resumen").innerHTML =
      "Las 84 municipalidades presupuestan <b>" + colones(p.residuos) +
      "</b> al año para recoger, trasladar y disponer la basura: <b>" +
      String(p.peso).replace(".", ",") + "%</b> de todo el presupuesto municipal del país. " +
      p.con_sicop + " anunciaron compras del servicio en SICOP y " + p.con_gaceta +
      " publicaron algo sobre él en La Gaceta.";

    $("r-g-peso").innerHTML = graficoPeso(DATOS.cantones);

    var gp = graficoPartidas(DATOS.cantones);
    if (gp) {
      $("r-g-partidas").innerHTML = gp;
      $("r-partidas-aviso").textContent = DATOS.aviso_partidas.replace(
        "solo para las que alcanzó la bajada.",
        "solo para las " + DATOS.partidas_cubiertas.length + " que alcanzó la bajada.");
    } else {
      $("r-bloque-partidas").hidden = true;
    }

    if (p.sicop_fuera) {
      $("r-aviso-sicop").textContent =
        "De las líneas de SICOP sobre basura, " + p.sicop_fuera +
        " quedan fuera de las sumas porque su monto no se sostiene contra el " +
        "presupuesto de la propia municipalidad.";
    }

    pintarTabla();
  }

  fetch("datos/residuos.json", { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("no se pudo leer"); return r.json(); })
    .then(function (d) { DATOS = d; pintar(); })
    .catch(function () {
      var e = $("r-resumen");
      if (e) e.textContent = "No se pudieron cargar los datos de residuos.";
    });
})();
