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
      (cincos.length ? '<div class="cifra">' +
        '<span class="cifra-rotulo">Sin gastar, ' + cincos.length +
          (cincos.length === 1 ? " año" : " años") + "</span>" +
        '<span class="cifra-dato">' + plataCorta(sinEjecutar) + "</span>" +
        '<span class="cifra-pie">acumulado de ' + esc(rango) + "</span>" +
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
        '<td class="num">' + (f.gaceta || "—") + "</td>" +
        '<td class="num">' + (f.sicop || "—") + "</td>" +
        "</tr>";
    }).join("");

    return '<section class="bloque">' +
      "<h3>Año por año</h3>" +
      '<p class="mut nota">La barra llena es lo que gastó de lo que presupuestó; la marca vertical es la ' +
      "mediana de las demás municipalidades ese mismo año.</p>" +
      '<div class="tabla-env"><table class="tabla tabla-anios">' +
      "<thead><tr><th>Año</th><th>Presupuestó</th><th>Gastó</th><th>Ejecución</th>" +
      "<th>Sin gastar</th><th>Metas</th><th>Gaceta</th><th>SICOP</th></tr></thead>" +
      "<tbody>" + filas + "</tbody></table></div>" +
      '<p class="mut nota">Del 2024 en adelante el SIPP pide el dato de otra forma (producto y unidad de ' +
      "medida, en vez de objetivo y meta), así que la ejecución de antes y la de después no se comparan " +
      "entre sí de forma directa. Hasta el 2023 la cifra es la del último reporte semestral de cada meta.</p>" +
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
      '<div class="temas">' + tarjetas + "</div>" +
      "</section>";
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
          '<div class="m-etqs">' + etqsTema(r.palabras) + "</div>" +
          "</div>";
      }) +
      lista("Publicaciones en La Gaceta", m4, function (r) {
        return '<div class="m-item">' +
          '<p class="mut nota">' + esc(fechaLegible(r.fecha)) + " · " + esc(r.seccion || "") + "</p>" +
          '<p class="m-texto">' + esc((r.texto || "").slice(0, 300)) + ((r.texto || "").length > 300 ? "…" : "") + "</p>" +
          '<div class="m-etqs">' + etqsTema(r.palabras) + "</div>" +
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
      pintarTabla(r) +
      pintarTemas(r) +
      pintarDetalle();

    var det = document.getElementById("f-crudo");
    if (det) {
      det.addEventListener("toggle", function () {
        if (det.open) pintarCuerpoDetalle(ACTUAL.canton.cod);
      });
    }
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
    fetch("datos/ficha/indice.json")
      .then(function (r) { return r.json(); })
      .then(function (ix) {
        INDICE = ix;
        armarSelector();
        armarAtajos();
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
