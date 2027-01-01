/* RADAR — el diagrama de la cadena, lo primero que se ve al entrar.
 *
 * Dice en una sola imagen qué información usa la plataforma y cómo la ordena: los
 * cinco momentos por los que pasa la misma plata, de qué fuente sale cada uno, y que
 * entre ellos no hay un identificador común. Los conteos salen de los datos de
 * verdad, así que el diagrama envejece solo.
 *
 * En SVG escrito a mano, igual que los gráficos de la ficha: hereda los colores del
 * sitio y no depende de ninguna librería.
 */
(function () {
  "use strict";

  var MOMENTOS = [
    {
      n: "0", titulo: "Lo que pidió", sub: "y lo que le aprobaron",
      fuente: "sipp", rotulo: "Contraloría · SIPP",
      detalle: "El presupuesto que presentó y en qué quedó: aprobado, aprobado a medias o improbado.",
    },
    {
      n: "1", titulo: "Lo que prometió", sub: "sus metas del año",
      fuente: "sipp", rotulo: "Contraloría · SIPP",
      detalle: "Las metas del plan operativo, escritas por la propia municipalidad en texto libre.",
    },
    {
      n: "2", titulo: "Lo que anunció", sub: "que iba a comprar",
      fuente: "sicop", rotulo: "SICOP",
      detalle: "Lo que anunció que iba a contratar ese año: qué, por cuánto y en qué mes.",
    },
    {
      n: "3", titulo: "Lo que gastó", sub: "de lo que presupuestó",
      fuente: "sipp", rotulo: "Contraloría · SIPP",
      detalle: "Cuánto de lo presupuestado llegó a ejecutarse, meta por meta.",
    },
    {
      n: "4", titulo: "Lo que publicó", sub: "el acto oficial",
      fuente: "gaceta", rotulo: "La Gaceta",
      detalle: "Reglamentos, audiencias públicas, tarifas y concesiones: la prueba de que la cosa existió.",
    },
  ];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* A mano y no con toLocaleString: según el motor, "es-CR" separa los miles con un
   * espacio duro en vez del punto que se usa acá. */
  function miles(n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  function dibujar(conteos) {
    var W = 1000, cajaW = 172, hueco = 24, y = 54, cajaH = 92;
    var x0 = (W - (MOMENTOS.length * cajaW + (MOMENTOS.length - 1) * hueco)) / 2;
    var H = y + cajaH + 86;

    var cajas = MOMENTOS.map(function (m, i) {
      var x = x0 + i * (cajaW + hueco);
      var conteo = conteos[m.n];

      // La flecha al siguiente momento. Va punteada a propósito: entre una fuente y
      // otra no hay un identificador común, así que el paso no está probado.
      var flecha = i < MOMENTOS.length - 1
        ? '<g class="d-flecha"><line x1="' + (x + cajaW + 4) + '" y1="' + (y + cajaH / 2) +
          '" x2="' + (x + cajaW + hueco - 8) + '" y2="' + (y + cajaH / 2) + '"/>' +
          '<polygon points="' + (x + cajaW + hueco - 8) + "," + (y + cajaH / 2) + " " +
          (x + cajaW + hueco - 14) + "," + (y + cajaH / 2 - 4) + " " +
          (x + cajaW + hueco - 14) + "," + (y + cajaH / 2 + 4) + '"/></g>'
        : "";

      return "<g>" +
        "<title>" + esc(m.detalle) + "</title>" +
        '<rect class="d-caja ' + m.fuente + '" x="' + x + '" y="' + y + '" width="' + cajaW +
          '" height="' + cajaH + '" rx="9"/>' +
        '<text class="d-num" x="' + (x + cajaW - 12) + '" y="' + (y + 22) +
          '" text-anchor="end">' + m.n + "</text>" +
        '<text class="d-titulo" x="' + (x + 13) + '" y="' + (y + 24) + '">' + esc(m.titulo) + "</text>" +
        '<text class="d-sub" x="' + (x + 13) + '" y="' + (y + 42) + '">' + esc(m.sub) + "</text>" +
        (conteo
          ? '<text class="d-conteo" x="' + (x + 13) + '" y="' + (y + 70) + '">' + esc(conteo) + "</text>"
          : "") +
        '<text class="d-fuente ' + m.fuente + '" x="' + (x + 13) + '" y="' + (y + cajaH + 20) + '">' +
          esc(m.rotulo) + "</text>" +
        flecha +
        "</g>";
    }).join("");

    var anchoTotal = MOMENTOS.length * cajaW + (MOMENTOS.length - 1) * hueco;
    return '<figure class="diagrama">' +
      '<svg viewBox="0 0 ' + W + " " + H + '" role="img" preserveAspectRatio="xMidYMid meet" ' +
        'aria-label="Los cinco momentos por los que pasa la plata municipal y la fuente de cada uno">' +
      '<text class="d-encabezado" x="' + x0 + '" y="26">La misma plata, seguida en cinco momentos</text>' +
      cajas +
      '<text class="d-pie" x="' + x0 + '" y="' + (H - 16) + '">Las flechas van punteadas porque ' +
        "entre una fuente y otra no hay un identificador común: el paso se deduce por el nombre " +
        "del programa presupuestario y por palabra clave.</text>" +
      "</svg></figure>";
  }

  function arrancar() {
    var destino = document.getElementById("diagrama");
    if (!destino) return;

    // Los conteos se piden a los mismos archivos que alimentan la app: si mañana hay
    // más datos, el diagrama lo dice sin que nadie lo edite.
    Promise.all([
      fetch("datos/ficha/indice.json").then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch("datos/programas.json").then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
    ]).then(function (res) {
      var ix = res[0], prog = res[1];
      var conteos = {};

      if (ix && ix.cantones) {
        var sum = function (campo) {
          return ix.cantones.reduce(function (a, c) { return a + (c[campo] || 0); }, 0);
        };
        var anios = Object.keys(ix.pais || {});
        var n1 = sum("n1");
        conteos["0"] = miles(sum("n0")) + " documentos";
        conteos["1"] = miles(n1) + " metas";
        conteos["3"] = anios.length ? anios.length + " años de reportes" : "";
        conteos["4"] = miles(sum("n4")) + " publicaciones";
      }
      if (prog && prog.documentos) {
        /* Decía "176 de 84 publicado": 176 son los documentos y 84 las
           municipalidades, así que comparaba dos cosas distintas. Lo que importa es
           cuántas de las 84 publicaron su programa. */
        var conProg = {};
        prog.documentos.forEach(function (d) {
          if (d.canton && d.canton.cod) conProg[d.canton.cod] = 1;
        });
        conteos["2"] = Object.keys(conProg).length + " de 84 lo publicaron";
      }

      destino.innerHTML = dibujar(conteos);
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arrancar);
  else arrancar();
})();
