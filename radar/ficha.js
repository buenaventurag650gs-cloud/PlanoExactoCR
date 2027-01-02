/* RADAR — ficha por municipalidad.
 *
 * Lee radar/datos/ficha/<cod>.json, que el script scripts/radar_ficha.py ya dejó
 * armado y con las cuentas hechas: una fila por año y un hilo por tema. Acá no se
 * calcula nada de plata, solo se pinta — así la cifra que se ve es exactamente la
 * misma que se puede auditar en el JSON.
 *
 * Se lee en cuatro niveles, de lo general a lo particular: las cifras del cantón,
 * la tabla año por año, los hilos por tema (dónde se rompe la cadena) y, hasta el
 * final y cerrado, el registro crudo.
 */
(function () {
  "use strict";

  var INDICE = null;      // datos/ficha/indice.json
  var CACHE = {};         // cod -> reporte ya bajado (liviano)
  var DETALLES = {};      // cod -> registro crudo, solo si alguien lo abrió
  var ACTUAL = null;      // la ficha que se está viendo
  var PALABRA = null;     // palabra clave activa, para el detalle del final

  // ------------------------------------------------------------------ utilidades

  function pelar(s) {
    return (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function miles(n) {
    return Math.round(n).toLocaleString("es-CR").replace(/,/g, ".");
  }

  function colones(n) {
    if (n == null) return "—";
    return "₡" + miles(n);
  }

  /* Los montos municipales son de miles de millones: en una tabla se leen mejor
   * redondeados que con todos sus dígitos. */
  function plataCorta(n) {
    if (n == null) return "—";
    if (Math.abs(n) >= 1e9) return "₡" + (n / 1e9).toFixed(1).replace(".", ",") + " mil M";
    if (Math.abs(n) >= 1e6) return "₡" + Math.round(n / 1e6).toLocaleString("es-CR").replace(/,/g, ".") + " M";
    return colones(n);
  }

  function pct(n) {
    return n == null ? "—" : String(n).replace(".", ",") + "%";
  }

  function fechaLegible(f) {
    if (!f) return "";
    var p = String(f).split("-");
    if (p.length < 3) return f;
    var meses = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
      "agosto", "setiembre", "octubre", "noviembre", "diciembre"];
    return Number(p[2]) + " de " + meses[Number(p[1]) - 1] + " de " + p[0];
  }

  // Enlaces a la fuente original: la idea es que ningún dato se quede solo en la
  // palabra de RADAR. SICOP y La Gaceta son consulta pública, sin usuario — el
  // enlace lleva al mismo documento que se leyó para armar la ficha.
  function enlaceSicop(programId) {
    return programId
      ? "https://www.sicop.go.cr/portal/ap/PT_DetalleProgramaAdquisicionesView.jsp?program_id=" + encodeURIComponent(programId)
      : null;
  }

  function enlaceGaceta(fecha) {
    if (!fecha) return null;
    var p = String(fecha).split("-");
    if (p.length < 3) return null;
    // La Gaceta se lee por día completo, no por publicación suelta: el enlace abre
    // la edición entera de esa fecha, donde el texto citado aparece tal cual.
    return "https://www.imprentanacional.go.cr/gaceta/?date=" + p[2] + "/" + p[1] + "/" + p[0];
  }

  function botonFuente(url, etiqueta) {
    return url
      ? '<a class="fuente-link" href="' + esc(url) + '" target="_blank" rel="noopener">' +
        esc(etiqueta || "Ver la fuente") + " ↗</a>"
      : "";
  }

  function anioDeFecha(f) {
    return f && String(f).length >= 4 ? String(f).slice(0, 4) : null;
  }

  function anioDePeriodo(p) {
    var m = p && String(p).match(/(\d{4})/);
    return m ? m[1] : null;
  }

  function medianaPais(anio) {
    var p = INDICE && INDICE.pais && INDICE.pais[anio];
    return p ? p.ejecucion_mediana : null;
  }

  // ------------------------------------------------------------------ gráficos
  /* Dibujados a mano en SVG, sin librerías: así heredan los colores del sitio (y el
   * modo claro y oscuro) por CSS, pesan nada y no dependen de ningún CDN. */

  var G = { ancho: 760, alto: 230, izq: 62, der: 14, arr: 16, aba: 30 };

  function escalaBonita(max) {
    // Un tope redondo, para que las líneas de guía caigan en números legibles.
    if (max <= 0) return { tope: 1, paso: 1 };
    var exp = Math.pow(10, Math.floor(Math.log10(max)));
    var n = max / exp;
    var tope = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * exp;
    return { tope: tope, paso: tope / 4 };
  }

  /* El eje va en números pelados y la unidad se dice en el encabezado: "20 mm" se lee
   * como milímetros y "₡20 mil M" no cabe. */
  function ejeEnMiles(n, divisor) {
    var v = n / divisor;
    return (v % 1 === 0 ? v : v.toFixed(1)).toString().replace(".", ",");
  }

  function svgAbrir(titulo) {
    return '<svg class="g" viewBox="0 0 ' + G.ancho + " " + G.alto + '" role="img" ' +
      'aria-label="' + esc(titulo) + '" preserveAspectRatio="xMidYMid meet">';
  }

  function guias(tope, paso, formato) {
    var h = G.alto - G.arr - G.aba, s = "";
    for (var v = 0; v <= tope + 1e-9; v += paso) {
      var y = G.arr + h - (v / tope) * h;
      s += '<line class="g-guia" x1="' + G.izq + '" y1="' + y.toFixed(1) + '" x2="' +
        (G.ancho - G.der) + '" y2="' + y.toFixed(1) + '"/>' +
        '<text class="g-eje" x="' + (G.izq - 7) + '" y="' + (y + 3.5).toFixed(1) +
        '" text-anchor="end">' + esc(formato(v)) + "</text>";
    }
    return s;
  }

  /* El año en curso va a medias por definición: sin marcarlo, el último punto parece
   * un desplome y no lo es. */
  function franjaEnCurso(anios) {
    var i = anios.indexOf(INDICE.anio_en_curso);
    if (i === -1) return "";
    var ancho = (G.ancho - G.izq - G.der) / anios.length;
    var x = G.izq + ancho * i;
    return '<g><title>' + esc(INDICE.anio_en_curso + ": el año va por la mitad, todavía no se " +
      "puede comparar con los anteriores") + "</title>" +
      '<rect class="g-encurso" x="' + x.toFixed(1) + '" y="' + G.arr + '" width="' + ancho.toFixed(1) +
      '" height="' + (G.alto - G.arr - G.aba) + '"/>' +
      '<text class="g-encurso-rot" x="' + (x + ancho / 2).toFixed(1) + '" y="' + (G.arr + 10) +
      '" text-anchor="middle">en curso</text></g>';
  }

  function etiquetasAnios(anios) {
    /* Con diecisiete años las etiquetas se pisan: se muestran alternas y siempre la
     * última, que es la que la gente busca primero. */
    var cada = anios.length > 12 ? 2 : 1;
    var ancho = (G.ancho - G.izq - G.der) / anios.length;
    var s = "";
    anios.forEach(function (a, i) {
      if (i % cada !== 0 && i !== anios.length - 1) return;
      var x = G.izq + ancho * (i + 0.5);
      s += '<text class="g-eje" x="' + x.toFixed(1) + '" y="' + (G.alto - 10) +
        '" text-anchor="middle">' + esc(a) + "</text>";
    });
    return s;
  }

  /* 1 — La plata: cuánto presupuestó cada año y qué parte llegó a gastar. El hueco
   * entre la barra tenue y la llena es lo que no se ejecutó. */
  function graficoPlata(serie) {
    var filas = serie.filter(function (f) { return f.presupuesto; });
    if (filas.length < 2) return "";

    var max = Math.max.apply(null, filas.map(function (f) {
      return Math.max(f.presupuesto || 0, f.gastado || 0);
    }));
    var e = escalaBonita(max);
    var divisor = e.tope >= 1e9 ? 1e9 : 1e6;
    var unidad = divisor === 1e9 ? "miles de millones de colones" : "millones de colones";
    var h = G.alto - G.arr - G.aba;
    var ancho = (G.ancho - G.izq - G.der) / filas.length;
    var bw = Math.min(26, ancho * 0.62);

    var barras = filas.map(function (f, i) {
      var x = G.izq + ancho * (i + 0.5) - bw / 2;
      var hp = (f.presupuesto / e.tope) * h;
      var hg = f.gastado ? (f.gastado / e.tope) * h : 0;
      var ayuda = f.anio + ": presupuestó " + colones(f.presupuesto) +
        (f.gastado == null ? ", no reportó cuánto gastó" : ", gastó " + colones(f.gastado) +
          (f.ejecucion != null ? " (" + pct(f.ejecucion) + ")" : ""));
      return "<g><title>" + esc(ayuda) + "</title>" +
        '<rect class="g-pres" x="' + x.toFixed(1) + '" y="' + (G.arr + h - hp).toFixed(1) +
          '" width="' + bw.toFixed(1) + '" height="' + hp.toFixed(1) + '" rx="2"/>' +
        (hg > 0
          ? '<rect class="g-gast" x="' + x.toFixed(1) + '" y="' + (G.arr + h - hg).toFixed(1) +
            '" width="' + bw.toFixed(1) + '" height="' + hg.toFixed(1) + '" rx="2"/>'
          : '<text class="g-sin" x="' + (x + bw / 2).toFixed(1) + '" y="' + (G.arr + h - 5) +
            '" text-anchor="middle">?</text>') +
        "</g>";
    }).join("");

    return '<figure class="grafico">' +
      "<figcaption>Cuánto presupuestó y cuánto llegó a gastar " +
      '<span class="mut">· en ' + unidad + "</span></figcaption>" +
      svgAbrir("Presupuesto y gasto por año") +
      guias(e.tope, e.paso, function (v) { return ejeEnMiles(v, divisor); }) +
      franjaEnCurso(filas.map(function (f) { return f.anio; })) + barras +
      etiquetasAnios(filas.map(function (f) { return f.anio; })) +
      "</svg>" +
      '<p class="g-pie mut"><span class="g-llave pres"></span> presupuestado ' +
      '<span class="g-llave gast"></span> gastado ' +
      '<span class="g-llave nada">?</span> no reportó cuánto gastó</p>' +
      "</figure>";
  }

  /* 1b — Cómo le fue con la Contraloría, año por año. Es el momento 0 de la cadena y
   * responde algo que ninguna otra parte de la ficha puede: si una meta no se cumplió
   * porque la municipalidad no quiso, o porque no la dejaron gastar lo que pidió.
   *
   * Que a un presupuesto le pongan "Aprobado Parcialmente" es lo corriente —le pasa a
   * más de la mitad—, así que eso no se pinta como alarma. Lo que sí destaca es un
   * improbado: ahí la municipalidad tuvo que rehacer el presupuesto más chico. */
  function graficoContraloria(serie) {
    var filas = serie.filter(function (f) { return f.inicial || f.rechazos || f.aprobacion; });
    if (filas.length < 2) return "";

    var anios = filas.map(function (f) { return f.anio; });
    var alto = 78, cajaY = 16, cajaH = 30;
    var ancho = (G.ancho - G.izq - G.der) / anios.length;
    var bw = Math.min(30, ancho * 0.74);

    function clase(f) {
      if (f.rechazo_inicial) return "improbado";
      if (f.rechazos) return "rechazo-extra";
      if (f.aprobacion === "Aprobado") return "aprobado";
      if (f.aprobacion) return "parcial";
      return "sindato";
    }

    function ayuda(f) {
      var p = [f.anio + ": presupuesto de " + colones(f.inicial)];
      if (f.aprobacion) p.push(f.aprobacion.toLowerCase());
      if (f.rechazo_inicial) {
        p.push("la Contraloría le improbó el presupuesto del año; tuvo que rehacerlo");
      } else if (f.rechazos) {
        p.push("le improbaron " + f.rechazos +
          (f.rechazos === 1 ? " presupuesto extraordinario" : " presupuestos extraordinarios"));
      }
      if (f.pedido_rechazado) p.push("pidió " + colones(f.pedido_rechazado) + " que no le dieron");
      return p.join(" · ");
    }

    var cajas = filas.map(function (f, i) {
      var x = G.izq + ancho * (i + 0.5) - bw / 2;
      return "<g><title>" + esc(ayuda(f)) + "</title>" +
        '<rect class="c-caja ' + clase(f) + '" x="' + x.toFixed(1) + '" y="' + cajaY +
        '" width="' + bw.toFixed(1) + '" height="' + cajaH + '" rx="4"/>' +
        (f.rechazos
          ? '<text class="c-marca" x="' + (x + bw / 2).toFixed(1) + '" y="' + (cajaY + 20) +
            '" text-anchor="middle">' + (f.rechazo_inicial ? "✕" : "!") + "</text>"
          : "") +
        "</g>";
    }).join("");

    var etiquetas = anios.map(function (a, i) {
      var cada = anios.length > 12 ? 2 : 1;
      if (i % cada !== 0 && i !== anios.length - 1) return "";
      return '<text class="g-eje" x="' + (G.izq + ancho * (i + 0.5)).toFixed(1) +
        '" y="' + (cajaY + cajaH + 16) + '" text-anchor="middle">' + esc(a) + "</text>";
    }).join("");

    /* El resumen en palabras. Con cuidado al dar montos: que le improben un presupuesto
     * de ₡4.939 millones no quiere decir que perdiera esa plata, porque vuelve a
     * presentarlo más chico y ese sí se le aprueba. El único recorte que se puede
     * afirmar es la diferencia entre lo que pidió primero y aquello con lo que quedó,
     * y eso solo se sabe cuando lo improbado fue el presupuesto del año. */
    var conRechazo = filas.filter(function (f) { return f.rechazos; });
    var resumen = "";
    if (conRechazo.length) {
      var aniosR = conRechazo.map(function (f) { return f.anio; });
      var lista = aniosR.length === 1 ? aniosR[0]
        : aniosR.slice(0, -1).join(", ") + " y " + aniosR[aniosR.length - 1];

      var deAnio = conRechazo.filter(function (f) {
        return f.rechazo_inicial && f.pedido_inicial && f.inicial;
      });
      var cola;
      if (deAnio.length) {
        var caso = deAnio[deAnio.length - 1];
        var recorte = caso.pedido_inicial - caso.inicial;
        cola = "En " + caso.anio + " le improbó el presupuesto del año entero: había pedido " +
          plataCorta(caso.pedido_inicial) + " y terminó operando con " + plataCorta(caso.inicial) +
          (recorte > 0 ? ", " + plataCorta(recorte) + " menos" : "") + ".";
      } else {
        cola = "En todos los casos fueron presupuestos extraordinarios, no el del año.";
      }

      resumen = '<p class="c-resumen">La Contraloría le improbó presupuestos en ' +
        (aniosR.length === 1 ? "el año " : "los años ") + esc(lista) + ". " + cola + "</p>";
    }

    return '<figure class="grafico">' +
      "<figcaption>Cómo le fue con la Contraloría " +
      '<span class="mut">· si le aprobaron lo que pidió</span></figcaption>' +
      '<svg class="g" viewBox="0 0 ' + G.ancho + " " + alto + '" role="img" ' +
      'aria-label="Estado de aprobación del presupuesto, año por año" preserveAspectRatio="xMidYMid meet">' +
      cajas + etiquetas + "</svg>" +
      '<p class="g-pie mut"><span class="g-llave c-aprobado"></span> aprobado ' +
      '<span class="g-llave c-parcial"></span> aprobado a medias (lo corriente) ' +
      '<span class="g-llave c-rechazo"></span> le improbaron algo</p>' +
      resumen +
      "</figure>";
  }

  /* 2 — La ejecución del cantón contra la mediana del país, año con año. Es la misma
   * cifra de la tabla, pero puesta en serie se ve la tendencia y los bajones. */
  function graficoEjecucion(serie) {
    var filas = serie.filter(function (f) { return f.ejecucion != null && !f.alerta; });
    if (filas.length < 2) return "";

    var anios = serie.map(function (f) { return f.anio; });
    var medianas = anios.map(medianaPais);
    var max = Math.max(100, Math.max.apply(null, filas.map(function (f) { return f.ejecucion; })));
    var e = escalaBonita(max);
    var h = G.alto - G.arr - G.aba;
    var ancho = (G.ancho - G.izq - G.der) / anios.length;
    var x = function (i) { return G.izq + ancho * (i + 0.5); };
    var y = function (v) { return G.arr + h - (v / e.tope) * h; };

    function trazo(vals, clase) {
      var d = "", abierto = false;
      vals.forEach(function (v, i) {
        if (v == null) { abierto = false; return; }
        d += (abierto ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1) + " ";
        abierto = true;
      });
      return d ? '<path class="' + clase + '" d="' + d.trim() + '"/>' : "";
    }

    var valsCanton = anios.map(function (a) {
      var f = serie.find(function (s) { return s.anio === a; });
      return f && f.ejecucion != null && !f.alerta ? f.ejecucion : null;
    });

    var puntos = valsCanton.map(function (v, i) {
      if (v == null) return "";
      var med = medianas[i];
      var ayuda = anios[i] + ": ejecutó " + pct(v) +
        (med != null ? " · mediana del país " + pct(med) : "");
      return '<g><title>' + esc(ayuda) + "</title>" +
        '<circle class="g-punto" cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="3.5"/>' +
        '<rect class="g-zona" x="' + (x(i) - ancho / 2).toFixed(1) + '" y="' + G.arr +
          '" width="' + ancho.toFixed(1) + '" height="' + h + '"/></g>';
    }).join("");

    return '<figure class="grafico">' +
      "<figcaption>Qué parte de lo presupuestado gastó, contra el resto del país</figcaption>" +
      svgAbrir("Ejecución presupuestaria por año frente a la mediana nacional") +
      guias(e.tope, e.paso, function (v) { return Math.round(v) + "%"; }) +
      franjaEnCurso(anios) +
      trazo(medianas, "g-linea pais") +
      trazo(valsCanton, "g-linea canton") +
      puntos + etiquetasAnios(anios) +
      "</svg>" +
      '<p class="g-pie mut"><span class="g-llave linea canton"></span> esta municipalidad ' +
      '<span class="g-llave linea pais"></span> mediana de las 84</p>' +
      "</figure>";
  }

  /* 3 — La cadena, tema por tema: en qué años aparece cada tema en cada fuente. Un
   * carril que se corta es, literalmente, el salto que no ocurrió. */
  function graficoCadena(resumen) {
    var temas = resumen.temas || [];
    if (!temas.length) return "";
    var anios = (resumen.anios || []).map(function (f) { return f.anio; });
    if (anios.length < 2) return "";

    // El nombre del tema va en su propia línea, encima de los tres carriles: al lado
    // se le encimaba al rótulo del carril y además comía ancho a los años.
    var filaAlto = 76, cab = 26, izq = 76, carrilAlto = 15, altoTitulo = 17;
    var alto = cab + temas.length * filaAlto + 10;
    var ancho = (G.ancho - izq - 14) / anios.length;
    var carriles = [
      { campo: "plan_anios", clase: "plan", corto: "presupuestó", rotulo: "lo presupuestó" },
      { campo: "compra_anios", clase: "sicop", corto: "SICOP", rotulo: "lo anunció en SICOP" },
      { campo: "gaceta_anios", clase: "gaceta", corto: "Gaceta", rotulo: "lo publicó en La Gaceta" },
    ];

    var cuerpo = temas.map(function (t, fi) {
      var y0 = cab + fi * filaAlto;
      var fondo = fi % 2 ? '<rect class="g-franja" x="0" y="' + (y0 - 6) + '" width="' + G.ancho +
        '" height="' + filaAlto + '" rx="4"/>' : "";
      var rotulo = '<text class="g-tema" x="4" y="' + (y0 + 10) + '">' +
        esc(t.etiqueta || t.palabra) + "</text>";
      var marcas = carriles.map(function (c, ci) {
        var y = y0 + altoTitulo + 9 + ci * carrilAlto;
        var lista = t[c.campo] || [];
        // El rótulo de cada carril, para no tener que adivinar qué fila es cuál.
        var nombre = '<text class="g-carril-rot' + (lista.length ? "" : " vacio") +
          '" x="' + (izq - 8) + '" y="' + (y + 3.5) + '" text-anchor="end">' + esc(c.corto) + "</text>";
        var linea = '<line class="g-carril" x1="' + izq + '" y1="' + y + '" x2="' +
          (G.ancho - 14) + '" y2="' + y + '"/>';
        return nombre + linea + anios.map(function (a, i) {
          if (lista.indexOf(a) === -1) return "";
          return '<g><title>' + esc(a + ": " + (t.etiqueta || t.palabra) + " — " + c.rotulo) + "</title>" +
            '<circle class="g-marca ' + c.clase + '" cx="' +
            (izq + ancho * (i + 0.5)).toFixed(1) + '" cy="' + y + '" r="4.5"/></g>';
        }).join("");
      }).join("");
      return fondo + rotulo + marcas;
    }).join("");

    var cabecera = anios.map(function (a, i) {
      if (i % 2 !== 0 && i !== anios.length - 1) return "";
      return '<text class="g-eje" x="' + (izq + ancho * (i + 0.5)).toFixed(1) +
        '" y="16" text-anchor="middle">' + esc(a) + "</text>";
    }).join("");

    return '<figure class="grafico">' +
      "<figcaption>En qué años aparece cada tema, fuente por fuente</figcaption>" +
      '<svg class="g" viewBox="0 0 ' + G.ancho + " " + alto + '" role="img" ' +
      'aria-label="Línea de tiempo de cada tema en las tres fuentes" preserveAspectRatio="xMidYMid meet">' +
      cabecera + cuerpo + "</svg>" +
      '<p class="g-pie mut"><span class="g-llave punto plan"></span> presupuestado ' +
      '<span class="g-llave punto sicop"></span> anunciado en SICOP ' +
      '<span class="g-llave punto gaceta"></span> publicado en La Gaceta</p>' +
      "</figure>";
  }

  // ------------------------------------------------------------------ nivel 1: cifras

  /* El último año con el dato ya cerrado: el año en curso siempre va a medias, así
   * que encabezar con él haría ver mal a cualquier municipalidad. */
  function ultimoCerrado(serie) {
    var enCurso = INDICE.anio_en_curso;
    for (var i = serie.length - 1; i >= 0; i--) {
      if (serie[i].anio < enCurso && serie[i].ejecucion != null && !serie[i].alerta) return serie[i];
    }
    return null;
  }

  function pintarCifras(resumen) {
    var serie = resumen.anios || [];
    var cerrado = ultimoCerrado(serie);
    if (!cerrado) return "";

    var med = medianaPais(cerrado.anio);
    var dif = med == null ? null : Math.round((cerrado.ejecucion - med) * 10) / 10;

    // Lo que no se ejecutó en los últimos cinco años cerrados: la cifra que más dice.
    var cincos = serie.filter(function (f) {
      return f.anio < INDICE.anio_en_curso && f.sin_ejecutar != null && !f.alerta;
    }).slice(-5);
    var sinEjecutar = cincos.reduce(function (a, f) { return a + f.sin_ejecutar; }, 0);
    /* Los años con dato pueden no ser seguidos —hay municipalidades que reportan unos
     * años sí y otros no—, así que se listan en vez de poner un rango que daría a
     * entender que están todos. */
    var anios5 = cincos.map(function (f) { return f.anio; });
    var seguidos = anios5.length > 1 &&
      Number(anios5[anios5.length - 1]) - Number(anios5[0]) === anios5.length - 1;
    var rango = !anios5.length ? ""
      : seguidos ? anios5[0] + "–" + anios5[anios5.length - 1]
      : anios5.join(", ");

    // El superávit libre más reciente: es la plata que arrastra sin destino fijo, y
    // la que de verdad dice si una municipalidad tiene con qué pagar algo.
    var conSuperavit = serie.filter(function (f) { return f.superavit_libre; });
    var ultSuperavit = conSuperavit.length ? conSuperavit[conSuperavit.length - 1] : null;

    // Publicaciones en La Gaceta del último año con publicaciones.
    var conGaceta = serie.filter(function (f) { return f.gaceta > 0; });
    var ultGaceta = conGaceta.length ? conGaceta[conGaceta.length - 1] : null;

    var comparado = "";
    if (dif != null) {
      var signo = dif >= 0 ? "arriba" : "abajo";
      var clase = dif >= 0 ? "bien" : "mal";
      comparado = '<span class="cifra-pie ' + clase + '">' + Math.abs(dif).toString().replace(".", ",") +
        " puntos " + signo + " de la mediana del país (" + pct(med) + ")</span>";
    }

    /* Si el último año con ejecución reportada quedó atrás, hay que decirlo: si no,
     * una cifra de hace seis años se lee como si fuera la de ahora. */
    var atraso = Number(INDICE.anio_en_curso) - 1 - Number(cerrado.anio);
    var aviso = atraso >= 1
      ? '<p class="aviso aviso-atraso mut">El dato más reciente de ejecución es de ' + esc(cerrado.anio) +
        ": desde entonces esta municipalidad no ha reportado al SIPP cuánto gastó de lo que presupuestó.</p>"
      : "";

    return aviso + '<div class="cifras">' +
      '<div class="cifra">' +
        '<span class="cifra-rotulo">Ejecutó en ' + esc(cerrado.anio) + '</span>' +
        '<span class="cifra-dato">' + pct(cerrado.ejecucion) + "</span>" +
        comparado +
      "</div>" +
      '<div class="cifra">' +
        '<span class="cifra-rotulo">Presupuestó en ' + esc(cerrado.anio) + '</span>' +
        '<span class="cifra-dato">' + plataCorta(cerrado.presupuesto) + "</span>" +
        '<span class="cifra-pie">en ' + cerrado.metas + " metas</span>" +
      "</div>" +
      (cerrado.metas_medibles ? '<div class="cifra">' +
        '<span class="cifra-rotulo">Cumplió en ' + esc(cerrado.anio) + "</span>" +
        '<span class="cifra-dato">' + cerrado.metas_cumplidas + "/" + cerrado.metas_medibles + "</span>" +
        '<span class="cifra-pie">metas con avance medible</span>' +
      "</div>" : "") +
      (ultSuperavit ? '<div class="cifra">' +
        '<span class="cifra-rotulo">Superávit libre</span>' +
        '<span class="cifra-dato">' + plataCorta(ultSuperavit.superavit_libre) + "</span>" +
        '<span class="cifra-pie">sin gastar y sin destino fijo, ' + esc(ultSuperavit.anio) + "</span>" +
      "</div>" : "") +
      (ultGaceta ? '<div class="cifra">' +
        '<span class="cifra-rotulo">Publicó en La Gaceta</span>' +
        '<span class="cifra-dato">' + ultGaceta.gaceta + "</span>" +
        '<span class="cifra-pie">veces en ' + esc(ultGaceta.anio) + "</span>" +
      "</div>" : "") +
      "</div>";
  }

  // ------------------------------------------------------------------ nivel 2: la tabla

  function barra(ejec, med) {
    if (ejec == null) return "";
    var ancho = Math.max(0, Math.min(100, ejec));
    var marca = med == null ? "" :
      '<span class="barra-pais" style="left:' + Math.min(100, med) + '%" title="Mediana del país: ' + pct(med) + '"></span>';
    return '<span class="barra" title="' + pct(ejec) + '"><span class="barra-llena" style="width:' + ancho + '%"></span>' + marca + "</span>";
  }

  function pintarTabla(resumen) {
    var serie = (resumen.anios || []).slice().reverse();
    if (!serie.length) return "";

    var filas = serie.map(function (f) {
      var med = medianaPais(f.anio);
      var enCurso = f.anio === INDICE.anio_en_curso;
      var clases = [];
      if (enCurso) clases.push("en-curso");
      if (f.alerta) clases.push("con-alerta");

      var ejecCelda;
      if (f.alerta) {
        /* No es lo mismo que la municipalidad no reportara a que el reporte no cuadre:
         * decir "0%" o "no cuadra" de quien simplemente no llenó la columna sería
         * acusarla de algo que el dato no dice. */
        var rotulo = f.ejecucion == null ? "no reportó" : "no cuadra";
        ejecCelda = '<span class="dato-dudoso" title="' + esc(f.alerta) + '">' + rotulo + "</span>";
      } else if (f.ejecucion == null) {
        ejecCelda = '<span class="mut">—</span>';
      } else {
        ejecCelda = barra(f.ejecucion, med) + '<span class="barra-num">' + pct(f.ejecucion) + "</span>";
      }

      return '<tr class="' + clases.join(" ") + '">' +
        "<th>" + esc(f.anio) + (enCurso ? ' <span class="etq">en curso</span>' : "") + "</th>" +
        '<td class="num">' + plataCorta(f.presupuesto) + "</td>" +
        '<td class="num">' + plataCorta(f.gastado) + "</td>" +
        '<td class="col-ejec">' + ejecCelda + "</td>" +
        '<td class="num">' + (f.sin_ejecutar != null ? plataCorta(f.sin_ejecutar) : "—") + "</td>" +
        '<td class="num">' + f.metas + "</td>" +
        '<td class="num">' + (f.metas_medibles
          ? f.metas_cumplidas + "/" + f.metas_medibles : "—") + "</td>" +
        '<td class="num">' + (f.superavit_libre ? plataCorta(f.superavit_libre) : "—") + "</td>" +
        '<td class="num">' + (f.gaceta || "—") + "</td>" +
        '<td class="num">' + (f.sicop || "—") + "</td>" +
        "</tr>";
    }).join("");

    return '<details class="bloque tabla-detalle">' +
      "<summary>Ver estos mismos años en números</summary>" +
      '<div class="tabla-env"><table class="tabla tabla-anios">' +
      "<thead><tr><th>Año</th><th>Presupuestó</th><th>Gastó</th><th>Ejecución</th>" +
      "<th>Sin gastar</th><th>Metas</th><th>Cumplidas</th><th>Superávit libre</th>" +
      "<th>Gaceta</th><th>SICOP</th></tr></thead>" +
      "<tbody>" + filas + "</tbody></table></div>" +
      '<p class="mut nota">Las metas cumplidas son aquellas donde lo alcanzado llegó a lo ' +
      "previsto. Hasta 2023 pocas metas traían la cantidad prevista, así que el denominador " +
      "es chico y no se compara con el de los años siguientes. El superávit libre es la plata " +
      "que la municipalidad arrastra sin gastar y sin destino fijo por ley.</p>" +
      '<p class="mut nota">Del 2024 en adelante el SIPP pide el dato de otra forma (producto y unidad de ' +
      "medida, en vez de objetivo y meta), así que la ejecución de antes y la de después no se comparan " +
      "entre sí de forma directa. Hasta el 2023 la cifra es la del último reporte semestral de cada meta.</p>" +
      "</details>";
  }

  /* En qué gasta: el presupuesto repartido por servicio. Sale del nombre del programa
   * presupuestario, que es donde la municipalidad dice qué está pagando. */
  function graficoServicios(resumen) {
    var serv = resumen.servicios || {};
    var nombres = Object.keys(serv);
    if (nombres.length < 2) return "";

    var lista = nombres.map(function (n) {
      return { nombre: n, pres: serv[n].presupuesto, gast: serv[n].gastado };
    }).sort(function (a, b) { return b.pres - a.pres; });

    var total = lista.reduce(function (a, s) { return a + s.pres; }, 0);
    var max = lista[0].pres;
    var filaH = 26, izq = 192, alto = lista.length * filaH + 16;
    var anchoBarra = G.ancho - izq - 108;
    var enCurso = resumen.servicios_anio === INDICE.anio_en_curso;

    var filas = lista.map(function (s, i) {
      var y = i * filaH + 8;
      var w = (s.pres / max) * anchoBarra;
      var wg = s.gast ? (s.gast / max) * anchoBarra : 0;
      var pctTotal = (s.pres / total * 100).toFixed(1).replace(".", ",");
      var ayuda = s.nombre + ": presupuestó " + colones(s.pres) +
        (s.gast ? ", gastó " + colones(s.gast) + " (" + Math.round(s.gast / s.pres * 100) + "%)" : "") +
        " · " + pctTotal + "% de su presupuesto";
      return "<g><title>" + esc(ayuda) + "</title>" +
        '<text class="s-rotulo" x="' + (izq - 8) + '" y="' + (y + 13) + '" text-anchor="end">' +
          esc(s.nombre) + "</text>" +
        '<rect class="s-pres" x="' + izq + '" y="' + (y + 3) + '" width="' + w.toFixed(1) +
          '" height="15" rx="3"/>' +
        (wg ? '<rect class="s-gast" x="' + izq + '" y="' + (y + 3) + '" width="' + wg.toFixed(1) +
          '" height="15" rx="3"/>' : "") +
        '<text class="s-monto" x="' + (izq + Math.max(w, wg) + 7) + '" y="' + (y + 14) + '">' +
          esc(plataCorta(s.pres)) + '<tspan class="mut"> · ' + pctTotal + "%</tspan></text>" +
        "</g>";
    }).join("");

    return '<section class="bloque">' +
      "<h3>En qué gasta</h3>" +
      '<p class="mut nota">El presupuesto de ' + esc(resumen.servicios_anio) +
      (enCurso ? " (año en curso)" : "") + " repartido por servicio. Sale del nombre del programa " +
      "presupuestario, que es donde la municipalidad dice qué está pagando; la barra llena es " +
      "lo que lleva gastado.</p>" +
      '<figure class="grafico"><svg class="g" viewBox="0 0 ' + G.ancho + " " + alto + '" ' +
      'role="img" aria-label="Presupuesto por servicio" preserveAspectRatio="xMidYMid meet">' +
      filas + "</svg></figure>" +
      "</section>";
  }

  // ------------------------------------------------------------------ nivel 3: los hilos

  /* Lo que el plan de RADAR llama "el salto roto": la cadena va de presupuestar a
   * anunciar la compra a publicar el acto. Donde se corta es donde está el dato. */
  function diagnostico(t) {
    var planeo = t.plan_metas > 0;
    var compro = t.compra_lineas > 0;
    var publico = t.gaceta_publicaciones > 0;
    var anios = t.plan_anios.length;

    /* Dos cosas distintas pueden estar rotas, y conviene decir las dos: que la plata
     * asignada no se gastara, y que la cadena entre fuentes se corte. Lo primero suele
     * ser lo más llamativo —presupuestar algo catorce años y gastar un tercio— y antes
     * quedaba tapado por lo segundo. */
    var frases = [];
    var clase = "completo";

    if (planeo && t.plan_ejecucion != null && t.plan_ejecucion < 60) {
      frases.push("Lo presupuestó " + anios + (anios === 1 ? " año" : " años") +
        " y gastó el " + t.plan_ejecucion + "% de lo que le asignó.");
      clase = "roto";
    } else if (planeo && anios >= 5) {
      frases.push("Lo presupuestó " + anios + " años distintos.");
    }

    if (planeo && !compro && !publico) {
      frases.push(frases.length
        ? "No aparece ni en el programa de adquisiciones ni publicado en La Gaceta."
        : "Lo presupuestó " + anios + (anios === 1 ? " año" : " años") + ", pero no aparece ni en el " +
          "programa de adquisiciones ni publicado en La Gaceta.");
      clase = "roto";
    } else if (planeo && publico && !compro) {
      frases.push("Llegó a publicarse en La Gaceta, pero no aparece en el programa de adquisiciones de SICOP.");
      if (clase !== "roto") clase = "parcial";
    } else if (planeo && compro && !publico) {
      frases.push("Anunció que lo iba a comprar, pero todavía no aparece publicado en La Gaceta.");
      if (clase !== "roto") clase = "parcial";
    } else if (planeo && compro && publico) {
      frases.push("Aparece en las tres fuentes: presupuestado, anunciado como compra y publicado.");
    } else if (!planeo && (compro || publico)) {
      // Aparece más adelante en la cadena sin estar en el plan operativo. No prueba
      // nada por sí solo: puede ir dentro de una meta redactada con otras palabras.
      frases.push("Aparece " + (publico ? "publicado en La Gaceta" : "en el programa de adquisiciones") +
        ", pero no se encontró una meta del plan operativo que lo mencione.");
      clase = "parcial";
    }

    return frases.length ? { clase: clase, texto: frases.join(" ") } : null;
  }

  function eslabon(rotulo, activo, detalle) {
    return '<div class="eslabon' + (activo ? " activo" : "") + '">' +
      '<span class="eslabon-rotulo">' + esc(rotulo) + "</span>" +
      '<span class="eslabon-dato">' + detalle + "</span>" +
      "</div>";
  }

  function pintarTemas(resumen) {
    var temas = resumen.temas || [];
    if (!temas.length) return "";

    var tarjetas = temas.map(function (t) {
      var dx = diagnostico(t);
      var ejecTema = t.plan_ejecucion;

      /* Con pocos años se listan: "2010–2025 · 4 años" se lee como cuatro años
       * seguidos cuando en realidad están sueltos a lo largo de quince. */
      var anios;
      if (!t.plan_anios.length) anios = "no aparece";
      else if (t.plan_anios.length <= 6) anios = t.plan_anios.join(", ");
      else anios = t.plan_anios[0] + "–" + t.plan_anios[t.plan_anios.length - 1] +
        " · " + t.plan_anios.length + " años";

      return '<article class="tema card">' +
        '<h4>' + esc(t.etiqueta || t.palabra) + "</h4>" +
        (dx ? '<p class="dx ' + dx.clase + '">' + esc(dx.texto) + "</p>" : "") +
        '<div class="cadena">' +
          eslabon("Presupuestado", t.plan_metas > 0,
            t.plan_metas > 0
              ? esc(anios) + "<br>" + plataCorta(t.plan_presupuesto) + " asignados, " +
                (t.plan_gastado == null ? "sin reporte de gasto" : plataCorta(t.plan_gastado) + " gastados") +
                (ejecTema != null
                  ? " (" + ejecTema + "%)"
                  : (t.plan_gastado > t.plan_presupuesto
                      ? '<br><span class="mut">el reporte de la municipalidad no cuadra: ' +
                        "da más gastado que asignado</span>"
                      : ""))
              : "sin rastro") +
          eslabon("Anunciado en SICOP", t.compra_lineas > 0,
            t.compra_lineas > 0
              ? t.compra_lineas + (t.compra_lineas === 1 ? " línea" : " líneas") + "<br>" +
                plataCorta(t.compra_monto)
              : "sin rastro") +
          eslabon("Publicado en La Gaceta", t.gaceta_publicaciones > 0,
            t.gaceta_publicaciones > 0
              ? t.gaceta_publicaciones + (t.gaceta_publicaciones === 1 ? " publicación" : " publicaciones") +
                "<br>" + esc(t.gaceta_anios.join(", "))
              : "sin rastro") +
        "</div>" +
        "</article>";
    }).join("");

    return '<section class="bloque">' +
      "<h3>Los temas, fuente por fuente</h3>" +
      '<p class="mut nota">Dónde aparece cada tema a lo largo de la cadena. El cruce es por palabra clave ' +
      "en el texto que escribió la propia municipalidad: es una posible correspondencia, no un hecho probado. " +
      "Que un eslabón esté vacío no prueba que no haya pasado nada, solo que esa fuente no lo registra.</p>" +
      graficoCadena(resumen) +
      '<div class="temas">' + tarjetas + "</div>" +
      "</section>";
  }

  // ------------------------------------------ los apartados especiales (residuos y otros)
  /* Algunos temas tienen tanto detalle propio —el desglose de cuenta del SIPP (página
   * 18) diciendo si el servicio lo sostiene la municipalidad con gente y equipo propios
   * o pagándole a un tercero, ejemplos de compra, el extracto de cada publicación— que
   * se ganan su propio apartado en vez de una tarjeta más entre "los temas". Empezó
   * siendo solo residuos sólidos; el mecanismo no tiene nada de residuos-específico, así
   * que scripts/radar_apartados.py generaliza esto mismo a otros temas (hoy también
   * seguridad y alcantarillado) en un solo archivo, datos/apartados.json.
   */

  var APARTADOS = null;           // datos/apartados.json, tal cual
  var APARTADOS_POR_COD = {};     // clave de tema -> cod -> su entrada ahí
  var MEDIANA_PESO_APARTADO = {}; // clave de tema -> mediana nacional del peso%

  var NOMBRE_TIPO_APARTADO = {
    audiencia: "Convocatoria a audiencia",
    tarifa: "Tarifa o estudio tarifario",
    reglamento: "Reglamento",
    plan: "Plan de gestión integral",
    "contratación": "Contratación",
    otro: "Otro acto",
  };

  function mediana(xs) {
    if (!xs.length) return null;
    var s = xs.slice().sort(function (a, b) { return a - b; });
    var m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  function bloqueApartado(clave, tema, cod) {
    var c = APARTADOS_POR_COD[clave] && APARTADOS_POR_COD[clave][cod];
    // Sin presupuesto, sin compras anunciadas y sin nada publicado, el apartado no
    // tendría nada que decir: mejor no mostrarlo que mostrar una tarjeta en blanco.
    if (!c || (!c.monto && !c.sicop_lineas && !c.gaceta.length)) return "";

    var peso = c.peso;
    var med = MEDIANA_PESO_APARTADO[clave];
    var cmpMediana = "";
    if (peso != null && med != null) {
      var dif = peso - med;
      cmpMediana = " — " + Math.abs(dif).toFixed(1).replace(".", ",") + " puntos " +
        (dif >= 0 ? "arriba" : "abajo") + " de la mediana del país (" +
        med.toFixed(1).replace(".", ",") + "%)";
    }

    var h = '<section class="bloque apartado-especial card">' +
      "<h3>" + esc(tema.etiqueta) + "</h3>" +
      '<p class="mut nota">' + esc(tema.intro) + "</p>";

    h += '<div class="cifras">' +
      '<div class="cifra"><span class="cifra-rotulo">Presupuestó' +
      (c.anio ? " (" + c.anio + ")" : "") + '</span><span class="cifra-dato">' +
      colones(c.monto) + "</span>" +
      (peso != null ? '<span class="cifra-pie">' + String(peso).replace(".", ",") +
        "% de todo su presupuesto" + cmpMediana + "</span>" : "") + "</div>" +
      '<div class="cifra"><span class="cifra-rotulo">Anunció comprar en SICOP</span>' +
      '<span class="cifra-dato">' + (c.sicop_monto ? colones(c.sicop_monto) : "—") + "</span>" +
      '<span class="cifra-pie">' + (c.sicop_lineas || 0) + " líneas" +
      (c.sicop_fuera ? " · " + c.sicop_fuera + " sin monto confiable" : "") + "</span></div>" +
      '<div class="cifra"><span class="cifra-rotulo">Publicó en La Gaceta</span>' +
      '<span class="cifra-dato">' + (c.gaceta.length || "—") + "</span>" +
      '<span class="cifra-pie">sobre el tema</span></div>' +
      "</div>";

    if (c.partidas && Object.keys(c.partidas).length) {
      var tot = 0, k;
      for (k in c.partidas) tot += c.partidas[k];
      h += '<div class="bloque"><h4>En qué partida se va esa plata</h4>' +
        '<p class="nota mut">Del desglose por cuenta del SIPP. Casi todo en <b>Servicios</b> ' +
        "significa que está tercerizado; peso en <b>Remuneraciones</b> y " +
        "<b>Bienes duraderos</b> significa planilla y equipo propios.</p>" +
        '<ul class="lista-part">';
      Object.keys(c.partidas)
        .sort(function (a, b) { return c.partidas[b] - c.partidas[a]; })
        .forEach(function (p) {
          h += "<li><b>" + esc(p) + "</b> " + colones(c.partidas[p]) +
            ' <span class="mut">(' + Math.round(c.partidas[p] / tot * 100) + "%)</span></li>";
        });
      h += "</ul></div>";
    }

    if (c.sicop_ejemplos && c.sicop_ejemplos.length) {
      h += '<div class="bloque"><h4>Lo que anunció comprar</h4><ul class="lista-part">';
      c.sicop_ejemplos.forEach(function (e) {
        h += "<li>" + esc(e.que) + " — <b>" + colones(e.monto) + "</b>" +
          botonFuente(enlaceSicop(e.program_id), "Ver en SICOP") + "</li>";
      });
      h += "</ul></div>";
    }

    if (c.gaceta.length) {
      h += '<div class="bloque"><h4>Lo que publicó</h4><div class="audiencias">';
      c.gaceta.slice(0, 8).forEach(function (p) {
        h += '<article class="audiencia card">' +
          '<div class="a-cab"><h4>' + esc(NOMBRE_TIPO_APARTADO[p.tipo] || "Acto") + "</h4>" +
          '<span class="a-pub mut">' + esc(fechaLegible(p.fecha)) + "</span></div>" +
          '<p class="a-extracto mut">' + esc(p.extracto) + "</p>" +
          botonFuente(enlaceGaceta(p.fecha), "Ver en La Gaceta") + "</article>";
      });
      h += "</div></div>";
    }

    return h + "</section>";
  }

  /* Todos los apartados de un cantón, en el orden en que vienen en el JSON (que es el
   * orden en que se declaran en TEMAS del script: hoy de mayor a menor peso nacional). */
  function bloquesApartados(cod) {
    if (!APARTADOS) return "";
    return Object.keys(APARTADOS.temas).map(function (clave) {
      return bloqueApartado(clave, APARTADOS.temas[clave], cod);
    }).join("");
  }

  function cargarApartados() {
    fetch("datos/apartados.json", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("no se pudo leer"); return r.json(); })
      .then(function (d) {
        APARTADOS = d;
        APARTADOS_POR_COD = {};
        MEDIANA_PESO_APARTADO = {};
        Object.keys(d.temas).forEach(function (clave) {
          var tema = d.temas[clave];
          var porCod = {};
          tema.cantones.forEach(function (c) { porCod[c.cod] = c; });
          APARTADOS_POR_COD[clave] = porCod;
          var pesos = tema.cantones.filter(function (c) { return c.peso != null; })
            .map(function (c) { return c.peso; });
          MEDIANA_PESO_APARTADO[clave] = mediana(pesos);
        });
        // Si ya había una municipalidad elegida cuando esto terminó de bajar (es un
        // archivo aparte, y no hay garantía de con cuál de los dos termina primero), se
        // repinta para que los apartados aparezcan sin que la persona tenga que volver
        // a elegir.
        if (ACTUAL) pintar();
      })
      .catch(function () { /* sin esto el resto de la ficha sigue funcionando igual */ });
  }

  // ------------------------------------------------------------------ nivel 4: el crudo

  function coincide(r) {
    if (!PALABRA) return true;
    return (r.palabras || []).indexOf(PALABRA) !== -1;
  }

  function etqsTema(palabras) {
    return (palabras || []).map(function (p) {
      return '<span class="badge tema-etq" title="Posible correspondencia por palabra clave">' + esc(p) + "</span>";
    }).join("");
  }

  function cuerpoDetalle(ficha) {
    var m1 = (ficha.momento1 || []).filter(coincide);
    var m2 = (ficha.momento2 || []).filter(coincide);
    var m4 = (ficha.momento4 || []).filter(coincide);
    var tope = 60;

    function lista(titulo, filas, pinta) {
      if (!filas.length) return "";
      var htm = filas.slice(0, tope).map(pinta).join("");
      var mas = filas.length > tope
        ? '<p class="mut nota">y ' + (filas.length - tope) + " registros más</p>" : "";
      return '<div class="m-bloque"><h4>' + esc(titulo) +
        ' <span class="mut">(' + filas.length + ")</span></h4>" + htm + mas + "</div>";
    }

    var cuerpo =
      lista("Metas presupuestadas (SIPP)", m1, function (r) {
        return '<div class="m-item">' +
          '<p class="m-texto">' + esc(r.meta || r.producto || r.objetivo || "") + "</p>" +
          '<p class="mut nota">' + esc(r.anio) + " · " + esc(r.programa || "") +
          " · presupuesto " + colones(r.presupuesto) + " · gastado " + colones(r.gastado) + "</p>" +
          '<div class="m-etqs">' + etqsTema(r.palabras) + "</div>" +
          "</div>";
      }) +
      lista("Programa de adquisiciones (SICOP)", m2, function (r) {
        return '<div class="m-item">' +
          '<p class="m-texto">' + esc(r.detalle || r.bien || "") + "</p>" +
          '<p class="mut nota">' + esc(r.periodo || "") + " · " + esc(r.programa || "") +
          " · " + colones(r.monto) + "</p>" +
          '<div class="m-etqs">' + etqsTema(r.palabras) +
          botonFuente(enlaceSicop(r.program_id), "Ver en SICOP") + "</div>" +
          "</div>";
      }) +
      lista("Publicaciones en La Gaceta", m4, function (r) {
        return '<div class="m-item">' +
          '<p class="mut nota">' + esc(fechaLegible(r.fecha)) + " · " + esc(r.seccion || "") + "</p>" +
          '<p class="m-texto">' + esc((r.texto || "").slice(0, 300)) + ((r.texto || "").length > 300 ? "…" : "") + "</p>" +
          '<div class="m-etqs">' + etqsTema(r.palabras) +
          botonFuente(enlaceGaceta(r.fecha), "Ver en La Gaceta") + "</div>" +
          "</div>";
      });

    if (!cuerpo) cuerpo = '<p class="mut">No hay registros con esa palabra clave.</p>';

    var recorte = ficha.momento1_recortado
      ? " De las metas presupuestadas se muestran las que tocan alguna palabra clave y las del " +
        "año en curso; quedan fuera " + miles(ficha.momento1_recortado) + " metas de años anteriores, " +
        "que están en los datos del SIPP."
      : "";

    return '<p class="mut nota">El dato tal como viene de cada fuente, sin resumir.' + recorte + "</p>" + cuerpo;
  }

  /* El registro crudo son miles de metas con su texto completo: hasta 6 MB en los
   * cantones grandes, contra los 6 KB del reporte. Se baja solo si alguien lo abre. */
  function cargarDetalle(cod) {
    if (DETALLES[cod]) return Promise.resolve(DETALLES[cod]);
    return fetch("datos/ficha/detalle/" + cod + ".json")
      .then(function (r) {
        if (!r.ok) throw new Error("no se pudo bajar el detalle");
        return r.json();
      })
      .then(function (d) { DETALLES[cod] = d; return d; });
  }

  function pintarCuerpoDetalle(cod) {
    var caja = document.getElementById("f-crudo-cuerpo");
    if (!caja) return;
    if (DETALLES[cod]) { caja.innerHTML = cuerpoDetalle(DETALLES[cod]); return; }
    caja.innerHTML = '<p class="mut">Cargando el registro completo…</p>';
    cargarDetalle(cod).then(function (d) {
      var c = document.getElementById("f-crudo-cuerpo");
      if (c) c.innerHTML = cuerpoDetalle(d);
    }).catch(function () {
      var c = document.getElementById("f-crudo-cuerpo");
      if (c) c.innerHTML = '<p class="mut">No se pudo cargar el registro completo.</p>';
    });
  }

  function pintarDetalle() {
    return '<details class="bloque crudo card" id="f-crudo">' +
      "<summary>Ver el registro completo, uno por uno</summary>" +
      '<div class="crudo-cuerpo" id="f-crudo-cuerpo"></div>' +
      "</details>";
  }

  // ------------------------------------------------------------------ armado

  function pintar() {
    var destino = document.getElementById("f-cuerpo");
    if (!ACTUAL) { destino.innerHTML = ""; return; }

    var r = ACTUAL.resumen || { anios: [], temas: [] };
    var sinPlata = !r.anios.length;

    destino.innerHTML =
      '<h2 class="f-titulo">' + esc(ACTUAL.canton.nombre) +
        ' <span class="mut">· ' + esc(ACTUAL.canton.prov) + "</span></h2>" +
      (sinPlata ? '<p class="aviso">El SIPP no devolvió datos presupuestarios de esta municipalidad.</p>' : "") +
      pintarCifras(r) +
      '<section class="bloque">' +
        "<h3>Año por año</h3>" +
        graficoContraloria(r.anios || []) +
        graficoPlata(r.anios || []) +
        graficoEjecucion(r.anios || []) +
        pintarTabla(r) +
      "</section>" +
      graficoServicios(r) +
      bloquesApartados(ACTUAL.canton.cod) +
      pintarTemas(r) +
      pintarDetalle();

    var det = document.getElementById("f-crudo");
    if (det) {
      det.addEventListener("toggle", function () {
        if (det.open) pintarCuerpoDetalle(ACTUAL.canton.cod);
      });
    }
  }

  // ------------------------------------------------------- las 84, una al lado de otra
  /* La pestaña de las 84 mostraba una sola cosa, quién había publicado su programa de
   * adquisiciones, y como solo lo ha publicado una municipalidad eran 83 filas diciendo
   * "sin programa publicado". Con las cifras del índice se vuelve lo que le faltaba a la
   * ficha: el panorama del que se entra al detalle. */

  var ORDEN = { campo: "nombre", desc: false };
  var SERVICIO = null;   // cuando se elige uno, la tabla muestra lo que gasta cada una en él

  function pintarComparar() {
    var cuerpo = document.querySelector("#tabla-munis tbody");
    if (!cuerpo || !INDICE) return;

    var filas = INDICE.cantones.slice().sort(function (a, b) {
      var x, y;
      if (ORDEN.campo === "servicio") {
        x = (a.servicios || {})[SERVICIO] || null;
        y = (b.servicios || {})[SERVICIO] || null;
      } else {
        x = a[ORDEN.campo]; y = b[ORDEN.campo];
      }
      // Las municipalidades sin dato van siempre al final, se ordene como se ordene.
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      var r = typeof x === "string" ? x.localeCompare(y, "es") : x - y;
      return ORDEN.desc ? -r : r;
    });

    var thServ = document.getElementById("th-servicio");
    if (thServ) {
      thServ.hidden = !SERVICIO;
      thServ.textContent = SERVICIO || "";
    }

    cuerpo.innerHTML = filas.map(function (c) {
      var enServicio = SERVICIO ? ((c.servicios || {})[SERVICIO] || null) : null;
      var med = medianaPais(c.anio_ref);
      var ejec = c.ejecucion == null
        ? '<span class="mut">sin dato</span>'
        : barra(c.ejecucion, med) + '<span class="barra-num">' + pct(c.ejecucion) +
          '</span> <span class="mut nota-anio">' + esc(c.anio_ref) + "</span>";
      return '<tr tabindex="0" data-cod="' + esc(c.cod) + '">' +
        "<th>" + esc(c.nombre) + "</th>" +
        "<td>" + esc(c.prov) + "</td>" +
        '<td class="col-ejec">' + ejec + "</td>" +
        '<td class="num">' + plataCorta(c.presupuesto) + "</td>" +
        '<td class="num">' + plataCorta(c.sin_ejecutar) + "</td>" +
        '<td class="num">' + (c.anios_sin_reportar || "—") + "</td>" +
        '<td class="num">' + (c.anios_improbados
          ? '<span title="' + esc(c.anios_improbado_anual
              ? "en " + c.anios_improbado_anual + " de esos años le improbaron el presupuesto del año entero"
              : "siempre fueron presupuestos extraordinarios, no el del año") + '">' +
            c.anios_improbados + (c.anios_improbado_anual ? " ✕" : "") + "</span>"
          : "—") + "</td>" +
        '<td class="num">' + (c.gaceta || "—") + "</td>" +
        '<td class="num">' + (c.sicop || "—") + "</td>" +
        (SERVICIO ? '<td class="num col-servicio">' + plataCorta(enServicio) + "</td>" : "") +
        "</tr>";
    }).join("");

    var conEjec = filas.filter(function (c) { return c.ejecucion != null; }).length;
    var conSicop = filas.filter(function (c) { return c.sicop; }).length;
    var conImprobado = filas.filter(function (c) { return c.anios_improbados; }).length;
    var cab = document.getElementById("conteo-munis");
    if (cab) {
      cab.innerHTML = "<b>" + filas.length + "</b> municipalidades · <b>" + conEjec +
        "</b> con ejecución reportada en algún año cerrado · <b>" + conImprobado +
        "</b> a las que la Contraloría les improbó algún presupuesto · <b>" + conSicop +
        "</b> con programa de adquisiciones publicado en SICOP.";
    }
    var pie = document.getElementById("pie-comparar");
    if (pie) {
      pie.textContent = "La cruz en los años con improbación marca que al menos una vez le " +
        "improbaron el presupuesto del año entero, no solo un extraordinario. " +
        "La barra llena es lo que gastó de lo que presupuestó y la marca vertical " +
        "es la mediana de las demás ese mismo año. La ejecución es la del último año cerrado del " +
        "que esa municipalidad reportó cuánto gastó, anotado al lado: no todas reportaron el mismo, " +
        "así que las filas no siempre hablan del mismo año. Presupuestó y Sin gastar son de ese " +
        "año. Los años sin reportar son aquellos en que presupuestó pero nunca dijo cuánto gastó.";
    }
  }

  function armarSelectorServicio() {
    var sel = document.getElementById("c-servicio");
    if (!sel || !INDICE.servicios) return;
    sel.innerHTML = '<option value="">— ninguno —</option>' +
      INDICE.servicios.map(function (n) {
        return '<option value="' + esc(n) + '">' + esc(n) + "</option>";
      }).join("");
    sel.addEventListener("change", function () {
      SERVICIO = sel.value || null;
      // Al elegir un servicio se ordena por él: es lo que se quiere ver.
      if (SERVICIO) ORDEN = { campo: "servicio", desc: true };
      pintarComparar();
    });
  }

  function armarComparar() {
    var tabla = document.getElementById("tabla-munis");
    if (!tabla) return;
    armarSelectorServicio();

    tabla.querySelector("thead").addEventListener("click", function (ev) {
      var th = ev.target.closest("th[data-orden]");
      if (!th) return;
      var campo = th.dataset.orden;
      // Primer toque: de mayor a menor en las numéricas, alfabético en las de texto.
      if (ORDEN.campo === campo) ORDEN.desc = !ORDEN.desc;
      else ORDEN = { campo: campo, desc: campo !== "nombre" && campo !== "prov" };
      tabla.querySelectorAll("th[data-orden]").forEach(function (x) {
        x.removeAttribute("aria-sort");
      });
      th.setAttribute("aria-sort", ORDEN.desc ? "descending" : "ascending");
      pintarComparar();
    });

    function abrir(cod) {
      var sel = document.getElementById("f-canton");
      sel.value = cod;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      document.getElementById("tab-ficha").click();
      var panel = document.getElementById("panel-ficha");
      if (panel && panel.scrollIntoView) panel.scrollIntoView({ block: "start" });
    }

    tabla.querySelector("tbody").addEventListener("click", function (ev) {
      var tr = ev.target.closest("tr[data-cod]");
      if (tr) abrir(tr.dataset.cod);
    });
    tabla.querySelector("tbody").addEventListener("keydown", function (ev) {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      var tr = ev.target.closest("tr[data-cod]");
      if (tr) { ev.preventDefault(); abrir(tr.dataset.cod); }
    });
  }

  function armarSelector() {
    var sel = document.getElementById("f-canton");
    var htm = '<option value="">— elegir cantón —</option>';
    INDICE.cantones.forEach(function (c) {
      htm += '<option value="' + esc(c.cod) + '">' + esc(c.nombre) + " (" + esc(c.prov) + ")</option>";
    });
    sel.innerHTML = htm;
  }

  function armarAtajos() {
    var caja = document.getElementById("f-atajos");
    if (!caja) return;
    caja.innerHTML = (INDICE.atajos || []).map(function (a) {
      var clave = a.clave || a;             // el índice viejo traía solo la palabra
      var etiqueta = a.etiqueta || clave;
      return '<button type="button" class="chip" data-palabra="' + esc(clave) +
        '" aria-pressed="false">' + esc(etiqueta) + "</button>";
    }).join("");
    caja.addEventListener("click", function (ev) {
      var b = ev.target.closest("button[data-palabra]");
      if (!b) return;
      var activa = b.getAttribute("aria-pressed") === "true";
      caja.querySelectorAll("button[data-palabra]").forEach(function (x) {
        x.setAttribute("aria-pressed", "false");
      });
      if (!activa) { b.setAttribute("aria-pressed", "true"); PALABRA = b.dataset.palabra; }
      else { PALABRA = null; }
      // El filtro solo afecta al registro del final; el reporte de arriba no cambia.
      var det = document.getElementById("f-crudo");
      if (ACTUAL && det && det.open) pintarCuerpoDetalle(ACTUAL.canton.cod);
    });
  }

  function cargarCanton(cod) {
    if (CACHE[cod]) return Promise.resolve(CACHE[cod]);
    return fetch("datos/ficha/" + cod + ".json")
      .then(function (r) {
        if (!r.ok) throw new Error("no se pudo bajar la ficha");
        return r.json();
      })
      .then(function (d) { CACHE[cod] = d; return d; });
  }

  function alElegir(ev) {
    var cod = ev.target.value;
    var estado = document.getElementById("f-estado");
    if (!cod) { ACTUAL = null; estado.textContent = ""; pintar(); return; }
    estado.textContent = "Cargando…";
    cargarCanton(cod).then(function (d) {
      ACTUAL = d;
      estado.textContent = "";
      pintar();
    }).catch(function () {
      estado.textContent = "No se pudo cargar esa municipalidad.";
    });
  }

  function arrancar() {
    cargarApartados();
    fetch("datos/ficha/indice.json")
      .then(function (r) { return r.json(); })
      .then(function (ix) {
        INDICE = ix;
        armarSelector();
        armarAtajos();
        armarComparar();
        pintarComparar();
        var av = document.getElementById("f-aviso");
        if (av) av.textContent = ix.aviso;
        var cob = document.getElementById("f-cobertura");
        if (cob && ix.aviso_cobertura) cob.textContent = ix.aviso_cobertura;
        document.getElementById("f-canton").addEventListener("change", alElegir);
      })
      .catch(function () {
        var e = document.getElementById("f-estado");
        if (e) e.textContent = "No se pudo cargar el índice de municipalidades.";
      });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arrancar);
  else arrancar();
})();
