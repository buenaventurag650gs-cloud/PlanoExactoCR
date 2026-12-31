/* ORDENA — comparador de parámetros urbanos entre cantones.
 *
 * La gracia del transecto es que permite comparar manzanas con manzanas: una zona de Escazú y
 * una de Paraíso que caen en el mismo escalón son comparables aunque sus códigos no se parezcan
 * en nada. Esta página es esa comparación.
 *
 * Regla de la casa, igual que en el resto de ORDENA: no se inventa nada. Si un cantón no tiene
 * el dato, la celda queda vacía y se dice por qué. Las celdas vacías son información: muestran
 * dónde hay que seguir trabajando.
 */
(function () {
  "use strict";

  var PARAMS = [
    { id: "alturaMax",    etq: "Altura máxima",      u: "m",      ayuda: "Cuánto se puede levantar." },
    { id: "coberturaMax", etq: "Cobertura máxima",   u: "%",      ayuda: "Qué porcentaje del lote se puede techar." },
    { id: "areaMinLote",  etq: "Lote mínimo",        u: "m²",     ayuda: "Hasta dónde se puede fraccionar.", menosEsMas: true },
    { id: "frenteMin",    etq: "Frente mínimo",      u: "m",      ayuda: "Cuán angosto puede ser un lote.", menosEsMas: true },
    { id: "densidad",     etq: "Densidad máxima",    u: "viv/ha", ayuda: "Cuántas viviendas por hectárea." }
  ];

  var elegido = "alturaMax";
  var DATOS = null;

  function texto(el, t) { el.appendChild(document.createTextNode(t)); }
  // Ícono de línea antes del texto de un título, en el mismo lenguaje visual que
  // planoexactocr.com: un solo trazo (currentColor), sin relleno.
  function tituloConIcono(h, pathsSvg, txt) {
    h.innerHTML = '<span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
      pathsSvg + '</svg></span>';
    h.appendChild(document.createTextNode(txt));
  }
  function pedir(ruta) {
    return fetch(ruta, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error(ruta + " respondió " + r.status);
      return r.json();
    });
  }

  // Agrupa las filas de zonas.json por escalón del transecto y por cantón, quedándose solo con
  // los valores que el plan sí fija (estado "ok"). Un valor en "no_determinado" NO es un cero:
  // significa que el campo existe pero viene vacío, y meterlo como cero falsearía la comparación.
  function agrupar(zonas, param) {
    var out = {};
    zonas.forEach(function (z) {
      var t = z.transecto;
      if (!t) return;
      var p = (z.parametros || {})[param] || {};
      if (p.estado !== "ok" || p.v === null || p.v === undefined) return;
      out[t] = out[t] || {};
      out[t][z.canton] = out[t][z.canton] || [];
      out[t][z.canton].push({ v: p.v, codigo: z.codigo, nombre: z.nombre, revisado: z.revisado });
    });
    return out;
  }

  function rango(lista) {
    var vs = lista.map(function (x) { return x.v; });
    var min = Math.min.apply(null, vs), max = Math.max.apply(null, vs);
    return min === max ? String(min) : min + "–" + max;
  }

  function pintarControles() {
    var cont = document.getElementById("controles");
    cont.innerHTML = "";
    var fila = document.createElement("div");
    fila.className = "cmp-tabs";
    PARAMS.forEach(function (p) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "cmp-tab" + (p.id === elegido ? " activo" : "");
      b.setAttribute("aria-pressed", p.id === elegido ? "true" : "false");
      texto(b, p.etq);
      b.addEventListener("click", function () { elegido = p.id; pintarTodo(); });
      fila.appendChild(b);
    });
    cont.appendChild(fila);
    var p = PARAMS.filter(function (x) { return x.id === elegido; })[0];
    var ayuda = document.createElement("p");
    ayuda.className = "mut";
    texto(ayuda, p.ayuda + (p.menosEsMas
      ? " En este parámetro, un número MÁS BAJO permite más desarrollo: deja hacer lotes más chicos."
      : " En este parámetro, un número MÁS ALTO permite más desarrollo."));
    cont.appendChild(ayuda);
  }

  function pintarTabla() {
    var cont = document.getElementById("tabla");
    cont.innerHTML = "";
    var param = PARAMS.filter(function (x) { return x.id === elegido; })[0];
    var datos = agrupar(DATOS.zonas, elegido);

    // solo los cantones que tienen al menos un valor de este parámetro
    var cantones = [];
    Object.keys(datos).forEach(function (t) {
      Object.keys(datos[t]).forEach(function (c) {
        if (cantones.indexOf(c) === -1) cantones.push(c);
      });
    });
    cantones.sort();

    if (!cantones.length) {
      var vacio = document.createElement("p");
      vacio.className = "mut";
      texto(vacio, "Todavía ningún cantón traducido tiene este parámetro cargado.");
      cont.appendChild(vacio);
      return;
    }

    var h2 = document.createElement("h2");
    tituloConIcono(h2, '<rect x="3.5" y="4" width="7" height="16" rx="1.6"/><rect x="13.5" y="4" width="7" height="16" rx="1.6"/>',
      param.etq + " (" + param.u + ") por escalón del transecto");
    cont.appendChild(h2);

    var tabla = document.createElement("table");
    tabla.className = "cmp-tabla";
    var thead = document.createElement("thead");
    var trh = document.createElement("tr");
    var th0 = document.createElement("th");
    texto(th0, "Escalón");
    trh.appendChild(th0);
    cantones.forEach(function (c) {
      var th = document.createElement("th");
      th.className = "num";
      texto(th, c);
      trh.appendChild(th);
    });
    thead.appendChild(trh);
    tabla.appendChild(thead);

    var tbody = document.createElement("tbody");
    var escalones = DATOS.transecto.zonas.slice().sort(function (a, b) { return a.orden - b.orden; });
    var filasPintadas = 0;

    escalones.forEach(function (esc) {
      var fila = datos[esc.id];
      if (!fila) return;
      filasPintadas++;
      var tr = document.createElement("tr");
      var tdE = document.createElement("td");
      var chip = document.createElement("span");
      chip.className = "cmp-chip";
      chip.style.background = esc.color;
      tdE.appendChild(chip);
      var fuerte = document.createElement("b");
      texto(fuerte, esc.id);
      tdE.appendChild(fuerte);
      var nom = document.createElement("span");
      nom.className = "mut";
      texto(nom, " " + esc.nombre);
      tdE.appendChild(nom);
      tr.appendChild(tdE);

      cantones.forEach(function (c) {
        var td = document.createElement("td");
        td.className = "num";
        var lista = fila[c];
        if (!lista) {
          td.className += " vacio";
          texto(td, "·");
          td.title = c + " no tiene ninguna zona con este dato en el escalón " + esc.id + ".";
        } else {
          var b = document.createElement("b");
          texto(b, rango(lista));
          td.appendChild(b);
          var det = document.createElement("span");
          det.className = "mut cmp-det";
          texto(det, lista.length === 1 ? lista[0].codigo
                   : lista.length + " zonas");
          td.appendChild(document.createElement("br"));
          td.appendChild(det);
          td.title = lista.map(function (x) {
            return x.codigo + " (" + x.nombre + "): " + x.v + " " + param.u;
          }).join("\n");
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    tabla.appendChild(tbody);
    cont.appendChild(tabla);

    var pie = document.createElement("p");
    pie.className = "mut";
    texto(pie, "Un punto quiere decir que ese cantón no tiene ninguna zona con ese dato en ese escalón. " +
      "Cuando una celda dice un rango, es porque el cantón tiene varias zonas en el mismo escalón y el " +
      "plan les fija valores distintos. Pase el puntero sobre una celda para ver de qué zonas sale.");
    cont.appendChild(pie);
  }

  // Lee la tabla y escribe en palabras lo que se ve. Nada de esto está escrito a mano: sale de
  // comparar los valores, así que se mantiene solo cuando entren cantones nuevos.
  function pintarHallazgos() {
    var cont = document.getElementById("hallazgos");
    cont.innerHTML = "";
    var param = PARAMS.filter(function (x) { return x.id === elegido; })[0];
    var datos = agrupar(DATOS.zonas, elegido);
    var lineas = [];

    DATOS.transecto.zonas.slice().sort(function (a, b) { return a.orden - b.orden; }).forEach(function (esc) {
      var fila = datos[esc.id];
      if (!fila) return;
      var cs = Object.keys(fila);
      if (cs.length < 2) return;
      var tope = cs.map(function (c) {
        var vs = fila[c].map(function (x) { return x.v; });
        return { canton: c, max: Math.max.apply(null, vs), min: Math.min.apply(null, vs) };
      });
      tope.sort(function (a, b) { return b.max - a.max; });
      var alto = tope[0], bajo = tope[tope.length - 1];
      if (alto.max === bajo.max) return;
      var veces = bajo.max > 0 ? (alto.max / bajo.max) : null;
      var cuanto = veces && veces >= 2 ? "más del doble"
                 : veces && veces >= 1.5 ? "cerca de vez y media más" : null;
      var frase;
      if (param.menosEsMas) {
        // En lote y frente mínimos la lectura se invierte: el número más ALTO es el más
        // restrictivo, porque obliga a lotes más grandes. Decir "llega a" acá sería al revés.
        frase = "En " + esc.id + " (" + esc.nombre.toLowerCase() + "), " + alto.canton +
          " exige " + alto.max + " " + param.u + " y " + bajo.canton + " solo " + bajo.max +
          " " + param.u + ": " + bajo.canton + " deja fraccionar más fino";
        if (cuanto) frase += " (" + alto.canton + " pide " + cuanto + ")";
      } else {
        frase = "En " + esc.id + " (" + esc.nombre.toLowerCase() + "), " + alto.canton +
          " llega a " + alto.max + " " + param.u + " y " + bajo.canton + " a " + bajo.max + " " + param.u;
        if (cuanto) frase += " — " + cuanto;
      }
      frase += ".";
      lineas.push(frase);
    });

    if (!lineas.length) return;
    var h2 = document.createElement("h2");
    tituloConIcono(h2, '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
      "Lo que salta a la vista");
    cont.appendChild(h2);
    var ul = document.createElement("ul");
    ul.className = "cmp-hallazgos";
    lineas.forEach(function (l) {
      var li = document.createElement("li");
      texto(li, l);
      ul.appendChild(li);
    });
    cont.appendChild(ul);
  }

  // Honestidad sobre el dato: cuántas zonas de cada cantón tienen este parámetro cargado.
  function pintarCobertura() {
    var cont = document.getElementById("cobertura");
    cont.innerHTML = "";
    var param = PARAMS.filter(function (x) { return x.id === elegido; })[0];
    var porCanton = {};
    DATOS.zonas.forEach(function (z) {
      porCanton[z.canton] = porCanton[z.canton] || { con: 0, total: 0, sinRevisar: 0 };
      porCanton[z.canton].total++;
      if (!z.revisado) porCanton[z.canton].sinRevisar++;
      var p = (z.parametros || {})[param.id] || {};
      if (p.estado === "ok" && p.v !== null && p.v !== undefined) porCanton[z.canton].con++;
    });

    var h2 = document.createElement("h2");
    tituloConIcono(h2, '<path d="M3 3v18h18"/><path d="M7 16l4-5 3 3 5-7"/>', "Qué tan completo está el dato");
    cont.appendChild(h2);
    var p = document.createElement("p");
    p.className = "mut";
    texto(p, "Cuántas zonas de cada cantón traen " + param.etq.toLowerCase() + ", sobre el total de zonas " +
      "traducidas. Lo que falta no es un cero: es un dato que el plan no fija, que viene vacío en la capa, " +
      "o que todavía no hemos leído del reglamento.");
    cont.appendChild(p);

    var ul = document.createElement("ul");
    ul.className = "cmp-cobertura";
    Object.keys(porCanton).sort().forEach(function (c) {
      var d = porCanton[c];
      var li = document.createElement("li");
      var b = document.createElement("b");
      texto(b, c);
      li.appendChild(b);
      var sp = document.createElement("span");
      texto(sp, " — " + d.con + " de " + d.total + " zonas");
      li.appendChild(sp);
      var barra = document.createElement("span");
      barra.className = "cmp-barra";
      var relleno = document.createElement("span");
      relleno.style.width = Math.round((d.con / d.total) * 100) + "%";
      barra.appendChild(relleno);
      li.appendChild(barra);
      if (d.sinRevisar) {
        var av = document.createElement("span");
        av.className = "mut";
        texto(av, d.sinRevisar === d.total
          ? " Ninguna de sus " + d.total + " equivalencias la ha revisado todavía una persona."
          : " " + d.sinRevisar + " de sus " + d.total + " equivalencias todavía no las ha revisado una persona.");
        li.appendChild(av);
      }
      ul.appendChild(li);
    });
    cont.appendChild(ul);
  }

  function pintarFuentes() {
    var cont = document.getElementById("fuentes");
    cont.innerHTML = "";
    var h2 = document.createElement("h2");
    tituloConIcono(h2, '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
      "De dónde sale");
    cont.appendChild(h2);
    var ul = document.createElement("ul");
    (DATOS.planes.planes || []).forEach(function (pl) {
      var tiene = DATOS.zonas.some(function (z) { return z.plan === pl.id; });
      if (!tiene) return;
      var li = document.createElement("li");
      var b = document.createElement("b");
      texto(b, pl.canton);
      li.appendChild(b);
      var sp = document.createElement("span");
      texto(sp, " — " + pl.titulo + (pl.gaceta ? " · " + pl.gaceta : ""));
      li.appendChild(sp);
      ul.appendChild(li);
    });
    cont.appendChild(ul);
  }

  function pintarTodo() {
    pintarControles();
    pintarTabla();
    pintarHallazgos();
    pintarCobertura();
  }

  Promise.all([pedir("datos/transecto.json"), pedir("datos/planes.json"), pedir("datos/zonas.json")])
    .then(function (r) {
      DATOS = { transecto: r[0], planes: r[1], zonas: r[2].zonas || [] };
      pintarTodo();
      pintarFuentes();
    })
    .catch(function (e) {
      var cont = document.getElementById("tabla");
      var p = document.createElement("p");
      p.className = "mut";
      texto(p, "No se pudieron cargar los datos: " + e.message);
      cont.appendChild(p);
    });
})();
