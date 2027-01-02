/* ORDENA — portada pública: mapa nacional de estado de los planes reguladores.

   Qué hace, en corto:
     1. pide dos archivos al Worker (el estado de los planes por cantón y la cédula de los
        84 cantones, que es la que dice a qué provincia pertenece cada uno),
     2. le pone un color a cada cantón según si tiene plan y de qué año es,
     3. lo dibuja en un mapa y arma la tabla por provincia.

   No necesita cuenta: todo lo que usa es público (listado del INVU + La Gaceta). */
(function () {
  "use strict";

  var ANIO = new Date().getFullYear();

  // Los cinco estados con los que se pinta el mapa. El orden es el de la leyenda.
  var ESTADOS = [
    { id: "sin",   color: "#CFC9BC", texto: "Sin plan regulador ni trámite en el INVU" },
    { id: "elab",  color: "#E0C07A", texto: "Sin plan, en elaboración" },
    { id: "viejo", color: "#C8553D", texto: "Plan vigente de más de 25 años" },
    { id: "medio", color: "#BA7031", texto: "Plan vigente de 11 a 25 años" },
    { id: "nuevo", color: "#159B75", texto: "Plan vigente de 10 años o menos" }
  ];
  var POR_ID = {};
  ESTADOS.forEach(function (e) { POR_ID[e.id] = e; });

  // Orden habitual de las provincias de Costa Rica, empezando por San José.
  var PROVINCIAS = ["San José", "Alajuela", "Cartago", "Heredia", "Guanacaste", "Puntarenas", "Limón"];

  // Compara nombres de cantón sin depender de tildes ni mayúsculas (cada institución los
  // escribe distinto; es el mismo problema que resuelve cantones.json en las otras apps).
  function clave(s) {
    return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
  }

  // Versión de clave() para el enlace de la URL: minúsculas, sin tildes, con guiones en vez
  // de espacios — para que cada cantón tenga una dirección propia que se pueda compartir o
  // guardar (#canton=san-jose), sin depender de encontrarlo primero en el mapa o la tabla.
  function slugCanton(s) {
    return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }

  // ¿Hay un trámite abierto en el INVU? Se lee del texto del estado, sin resumirlo.
  // Ojo con "Sin Proceso en el INVU": esa frase contiene la palabra "proceso" pero significa
  // justo lo contrario, así que se descarta primero.
  function tramiteAbierto(cat) {
    var t = clave(cat);
    if (/SIN PROCESO/.test(t)) return false;
    return /PROCESO|ACTUALIZACION|REVISION|ACOMPANAMIENTO|SUBSANACION/.test(t);
  }

  function clasificar(p) {
    if (!p.si) {
      return /ELABORACION|APROBADO POR INVU/.test(clave(p.cat)) ? "elab" : "sin";
    }
    if (!p.anno) return "medio"; // tiene plan pero el listado no trae año
    var edad = ANIO - p.anno;
    if (edad <= 10) return "nuevo";
    if (edad <= 25) return "medio";
    return "viejo";
  }

  function pedir(archivo) {
    return fetch("/api/publico/" + archivo, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status + " al leer " + archivo);
      return r.json();
    });
  }

  function texto(el, s) { el.textContent = s == null ? "" : String(s); }
  // Ícono de línea antes del texto de un título, en el mismo lenguaje visual que
  // planoexactocr.com: un solo trazo (currentColor), sin relleno.
  function tituloConIcono(h, pathsSvg, txt) {
    h.innerHTML = '<span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
      pathsSvg + '</svg></span>';
    h.appendChild(document.createTextNode(txt));
  }

  // ---------- Leyenda ----------
  function pintarLeyenda() {
    var ul = document.getElementById("leyenda");
    ul.innerHTML = "";
    ESTADOS.forEach(function (e) {
      var li = document.createElement("li");
      var sw = document.createElement("span");
      sw.className = "sw";
      sw.style.background = e.color;
      li.appendChild(sw);
      li.appendChild(document.createTextNode(e.texto));
      ul.appendChild(li);
    });
    var li = document.createElement("li");
    var sw = document.createElement("span");
    sw.className = "sw rayado";
    sw.style.background = "var(--panel)";
    li.appendChild(sw);
    li.appendChild(document.createTextNode("Rayado: con trámite abierto en el INVU"));
    ul.appendChild(li);
  }

  // ---------- Cifras de arriba ----------
  function pintarCifras(filas) {
    var cont = document.getElementById("cifras");
    var conPlan = filas.filter(function (f) { return f.p.si; });
    var nuevos = filas.filter(function (f) { return f.estado === "nuevo"; }).length;
    var viejos = filas.filter(function (f) { return f.estado === "viejo"; }).length;
    var tramite = filas.filter(function (f) { return f.tramite; }).length;
    var licitacion = filas.filter(function (f) { return f.licitacion; }).length;
    var actualizando = filas.filter(function (f) { return f.actualizacion; }).length;
    var conCostero = filas.filter(function (f) { return f.costero; }).length;

    // Mediana de antigüedad entre los que sí tienen plan y año.
    var anios = conPlan.map(function (f) { return f.p.anno; }).filter(Boolean).sort(function (a, b) { return a - b; });
    var mediana = anios.length ? anios[Math.floor(anios.length / 2)] : null;

    var cajas = [
      { n: conPlan.length + " de " + filas.length, t: "cantones con plan regulador vigente" },
      { n: nuevos, t: "con plan de 10 años o menos" },
      { n: viejos, t: "con plan de más de 25 años" },
      { n: mediana ? String(mediana) : "—", t: "año del plan típico (mediana)" },
      { n: tramite, t: "con trámite abierto en el INVU" },
      { n: licitacion, t: "con licitación real en SICOP para su plan regulador" },
      { n: actualizando, t: "con una actualización de su plan documentada aquí" },
      { n: conCostero, t: "con plan regulador costero (PRC) en alguna playa — otro instrumento, no el del cantón" }
    ];
    cont.innerHTML = "";
    cajas.forEach(function (c) {
      var d = document.createElement("div");
      d.className = "caja";
      var n = document.createElement("span"); n.className = "n"; texto(n, c.n);
      var t = document.createElement("span"); t.className = "t"; texto(t, c.t);
      d.appendChild(n); d.appendChild(t);
      cont.appendChild(d);
    });
  }

  // ---------- Ficha del cantón ----------
  // ¿La dirección lleva al documento mismo o apenas al sitio donde hay que buscarlo?
  // Un .pdf (o .doc/.zip) es el documento; una dirección sin ruta real ("https://munisc.go.cr/")
  // es la portada del sitio. Se decide por la forma de la dirección, no por la bandera de
  // confianza: una cosa es si el documento es el vigente y otra si el enlace llega a él.
  function esDocumentoDirecto(url) {
    try {
      var ruta = new URL(url).pathname.replace(/\/+$/, "");
      if (!ruta || ruta === "") return false;
      if (/\.(pdf|docx?|zip|rar|xlsx?)$/i.test(ruta)) return true;
      // Rutas con varios segmentos (p. ej. /ResultadosNormativa/Informacion) apuntan a algo
      // concreto aunque no terminen en .pdf; un solo segmento suele ser una sección.
      return ruta.split("/").filter(Boolean).length >= 2;
    } catch (e) { return false; }
  }

  // Dibuja una línea de enlace diciendo a dónde lleva de verdad.
  function lineaEnlace(enlace, etiqueta) {
    var p = document.createElement("p");
    var a = document.createElement("a");
    a.href = enlace.url; a.target = "_blank"; a.rel = "noopener";
    var directo = esDocumentoDirecto(enlace.url);
    texto(a, directo ? etiqueta + " →" : etiqueta + ": buscar en el sitio →");
    p.appendChild(a);
    if (!directo) {
      var aviso = document.createElement("span");
      aviso.className = "mut";
      texto(aviso, " (lleva a la portada del sitio, no al documento)");
      p.appendChild(aviso);
    }
    if (enlace.titulo) {
      var s = document.createElement("span");
      s.className = "mut";
      texto(s, " — " + enlace.titulo);
      p.appendChild(s);
    }
    return p;
  }

  var licitacionesActualizado = ""; // se llena al cargar datos/licitaciones.json, abajo
  var fichaEl = document.getElementById("ficha");
  var fichaCuerpo = document.getElementById("fichaCuerpo");
  // Mini-mapa de sectores PRC dentro de la ficha (ver más abajo): el mapa de Leaflet solo puede
  // crearse cuando su contenedor ya tiene tamaño real, es decir, después de quitar el "hidden"
  // de la ficha — por eso queda pendiente hasta ese punto, y se guarda la instancia anterior
  // para poder destruirla antes de crear la siguiente (si no, se acumulan mapas invisibles).
  var fichaMapaCosteroPendiente = null;
  var fichaMapaCostero = null;
  var COLOR_ESTADO_COSTERO = {
    vigente: "#3f6b36", vigente_segun_ict: "#3f6b36",
    propuesta: "#9a6a1f", revisar_si_fue_derogado: "#9a6a1f",
    derogado: "#9a4a2f",
    sin_confirmar: "#7a7467"
  };
  function pintarMiniMapaCostero(cont, secs) {
    if (fichaMapaCostero) { fichaMapaCostero.remove(); fichaMapaCostero = null; }
    if (typeof L === "undefined") return;
    // Sin control de zoom: es una vista previa de 200px, no un mapa para explorar — para eso
    // está "Ver ficha completa" en cada punto.
    var mapa = L.map(cont, { scrollWheelZoom: false, zoomControl: false, attributionControl: true });
    fichaMapaCostero = mapa;
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
      attribution: "&copy; Esri · Ubicaciones: OpenStreetMap (Nominatim) · Estado: ICT / SINALEVI",
      maxZoom: 16, maxNativeZoom: 16
    }).addTo(mapa);
    var puntos = [];
    secs.forEach(function (s) {
      if (!s.ubicacion) return;
      var color = COLOR_ESTADO_COSTERO[s.estado] || COLOR_ESTADO_COSTERO.sin_confirmar;
      var aprox = s.ubicacion.precision !== "playa";
      var m = L.circleMarker([s.ubicacion.lat, s.ubicacion.lon], {
        radius: aprox ? 6 : 7,
        color: aprox ? "rgba(0,0,0,.45)" : "#24201b",
        weight: aprox ? 1.5 : 1,
        dashArray: aprox ? "3 2" : null,
        fillColor: color,
        fillOpacity: aprox ? 0.45 : 0.9
      });
      var popHtml = "<b>" + String(s.sector).replace(/[<>&]/g, "") + "</b>" +
        (aprox ? "<br><span style=\"opacity:.7\">Ubicación aproximada (centro del cantón)</span>" : "");
      // Enlaces directos a la cartografía/norma de ESTE sector cuando se tienen (datos/
      // costeros.json, campo "documentos"); si no, al menos el título de lo que el ICT
      // publica, y siempre un enlace a la ficha completa en costeros.html (con el sector
      // ya buscado), que es donde vive el detalle que no cabe en un popup.
      if (s.documentos && s.documentos.length) {
        popHtml += "<br>" + s.documentos.map(function (doc) {
          return "<a href=\"" + String(doc.url).replace(/[<>&"]/g, "") + "\" target=\"_blank\" rel=\"noopener\">" +
            String(doc.titulo).replace(/[<>&]/g, "") + " →</a>";
        }).join("<br>");
      } else if (s.documentosICT && s.documentosICT.length) {
        popHtml += "<br><span style=\"opacity:.7\">Publica el ICT: " + String(s.documentosICT.join("; ")).replace(/[<>&]/g, "") + "</span>";
      }
      popHtml += "<br><a href=\"costeros.html?q=" + encodeURIComponent(s.sector) + "\">Ver ficha completa →</a>";
      m.bindPopup(popHtml);
      m.addTo(mapa);
      puntos.push([s.ubicacion.lat, s.ubicacion.lon]);
    });
    if (puntos.length) {
      try { mapa.fitBounds(puntos, { padding: [14, 14], maxZoom: 13 }); }
      catch (e) { mapa.setView([9.9, -84.5], 8); }
    }
  }
  var cambiandoHashInterno = false; // evita que abrirFicha() y el listener de hashchange se disparen entre sí
  document.getElementById("fichaCerrar").addEventListener("click", function () {
    fichaEl.hidden = true;
    cambiandoHashInterno = true;
    history.pushState(null, "", location.pathname + location.search);
    cambiandoHashInterno = false;
  });

  function fila(dl, etiqueta, valor) {
    var dt = document.createElement("dt"); texto(dt, etiqueta);
    var dd = document.createElement("dd");
    if (valor == null || valor === "") { dd.className = "nd"; texto(dd, "no reportado"); }
    else texto(dd, valor);
    dl.appendChild(dt); dl.appendChild(dd);
  }

  function abrirFicha(f) {
    var p = f.p;
    fichaCuerpo.innerHTML = "";
    fichaMapaCosteroPendiente = null;
    var h = document.createElement("h3"); texto(h, p.canton);
    var pr = document.createElement("p"); pr.className = "prov"; texto(pr, f.prov || "");
    fichaCuerpo.appendChild(h); fichaCuerpo.appendChild(pr);

    // Todo este bloque habla del plan regulador TERRITORIAL (PRT): el del cantón, bajo la Ley
    // de Planificación Urbana. Los planes costeros (PRC) van en su propia sección más abajo,
    // porque son otro instrumento y no se pueden leer como si fueran lo mismo.
    var tituloPRT = document.createElement("p");
    tituloPRT.className = "titulo-instrumento";
    tituloPRT.innerHTML = "<b>Plan regulador territorial (PRT)</b>";
    var subPRT = document.createElement("span");
    subPRT.className = "mut";
    texto(subPRT, " — del cantón, bajo la Ley de Planificación Urbana");
    tituloPRT.appendChild(subPRT);
    fichaCuerpo.appendChild(tituloPRT);

    var dl = document.createElement("dl");
    fila(dl, "Plan vigente", p.si ? "Sí" : "No");
    fila(dl, "Año", p.anno || null);
    if (p.si && p.anno) fila(dl, "Antigüedad", (ANIO - p.anno) + " años");
    fila(dl, "Cobertura", p.escala === "NO" ? null : p.escala);
    fichaCuerpo.appendChild(dl);

    // El texto del estado se muestra completo, sin resumir: es el dato del INVU.
    var est = document.createElement("p");
    est.className = "gaceta";
    est.innerHTML = "<b>Estado según el INVU:</b> ";
    est.appendChild(document.createTextNode(p.cat || "no reportado"));
    fichaCuerpo.appendChild(est);

    // Segunda fuente para lo mismo: el seguimiento por cantón que mantiene el Colegio de
    // Ingenieros Topógrafos a partir de datos de MIVAH e INVU. Se consulta EN VIVO desde el
    // navegador de quien visita, sin guardar copia, igual que se hace con la zonificación de
    // Escazú: así el dato se mantiene solo y no republicamos nada que no sea nuestro.
    // Vale la pena aunque se solape con el INVU, porque dice cosas que el listado no dice: en
    // qué fase va el proceso, si la municipalidad tiene acompañamiento del INVU, y una
    // observación escrita a mano que a veces nombra hasta la consultora a cargo.
    var cajaSeg = document.createElement("div");
    cajaSeg.className = "enlaces-doc seguimiento-doc";
    cajaSeg.hidden = false;
    var cargandoSeg = document.createElement("p");
    cargandoSeg.className = "mut";
    cargandoSeg.innerHTML = '<span class="ic" aria-hidden="true" style="margin-right:5px;vertical-align:-2px">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M12 21s7-7.6 7-12.5A7 7 0 1 0 5 8.5C5 13.4 12 21 12 21z"/><circle cx="12" cy="8.5" r="2.4"/></svg></span>';
    cargandoSeg.appendChild(document.createTextNode("Consultando el seguimiento del Colegio de Ingenieros Topógrafos…"));
    cajaSeg.appendChild(cargandoSeg);
    fichaCuerpo.appendChild(cajaSeg);
    pedirSeguimiento(p.canton).then(function (s) {
      cajaSeg.innerHTML = "";
      if (!s) { cajaSeg.hidden = true; return; }
      cajaSeg.hidden = false;
      var tit = document.createElement("p");
      tit.innerHTML = "<b>Seguimiento del proceso</b>";
      var sub = document.createElement("span");
      sub.className = "mut";
      texto(sub, " — Colegio de Ingenieros Topógrafos, con datos de MIVAH e INVU" +
        (s.version ? ", al " + s.version : ""));
      tit.appendChild(sub);
      cajaSeg.appendChild(tit);

      var dls = document.createElement("dl");
      fila(dls, "Cobertura del plan", s.estado_pr);
      fila(dls, "Situación", s.clasificacion);
      // El campo trae prefijos de orden como "1-" o "3-" que no aportan nada a quien lee.
      fila(dls, "Fase del proceso", (s.proceso || "").replace(/^\s*\d+(\.\d+)?\s*-\s*/, "") || null);
      fila(dls, "Acompañamiento del INVU", s.acompa_invu);
      cajaSeg.appendChild(dls);

      if (s.observ) {
        var obs = document.createElement("p");
        obs.className = "mut";
        texto(obs, s.observ);
        cajaSeg.appendChild(obs);
      }

      // Cuando las dos fuentes oficiales no coinciden, eso es información, no un error que
      // haya que esconder: se señala y se deja que quien lee saque su conclusión.
      var invuDice = p.si;
      var cfiaDice = s.estado_pr === "PR Total" || s.estado_pr === "PR Parcial";
      if (invuDice !== cfiaDice) {
        var choca = document.createElement("p");
        choca.className = "mut aviso-discrepa";
        texto(choca, "Ojo: las dos fuentes no coinciden. El listado del INVU da este cantón como " +
          (invuDice ? "CON" : "SIN") + " plan regulador vigente, y este seguimiento lo clasifica como «" +
          s.estado_pr + "». Puede ser por la fecha de corte de cada uno, o porque miden cosas " +
          "distintas: el INVU reporta vigencia y este seguimiento reporta cobertura del territorio.");
        cajaSeg.appendChild(choca);
      }
    });

    // Actualización en curso que se sabe por otra vía (trabajo profesional, anuncios
    // municipales, la consultora a cargo), más allá de lo que dice el listado del INVU
    // arriba — ver datos/actualizaciones.json. Va primero porque es lo más nuevo que se sabe
    // de este plan, antes de entrar a lo ya publicado (Gacetas) o lo que se investigó por
    // fuera (licitación, enlaces).
    if (f.actualizacion && f.actualizacion.actualizaciones && f.actualizacion.actualizaciones.length) {
      var cajaAct = document.createElement("div");
      cajaAct.className = "enlaces-doc actualizacion-doc";
      var tituloAct = document.createElement("p");
      tituloAct.innerHTML = "<b>Actualización del plan regulador" +
        (f.actualizacion.actualizaciones.length > 1 ? " (de más antigua a más reciente)" : "") + ":</b>";
      cajaAct.appendChild(tituloAct);
      var ulAct = document.createElement("ul");
      ulAct.className = "gacetas-lista";
      f.actualizacion.actualizaciones.forEach(function (a) {
        var liAct = document.createElement("li");
        var partes = [];
        partes.push(a.etapa || "Etapa no reportada");
        if (a.fecha) partes.push(a.fecha);
        if (a.fuente) partes.push("fuente: " + a.fuente);
        texto(liAct, partes.join(" — "));
        if (a.nota) {
          var notaSpan = document.createElement("span");
          texto(notaSpan, " " + a.nota);
          liAct.appendChild(notaSpan);
        }
        if (a.enlace) {
          var aAct = document.createElement("a");
          aAct.href = a.enlace; aAct.target = "_blank"; aAct.rel = "noopener";
          texto(aAct, " ver fuente →");
          liAct.appendChild(document.createTextNode(" "));
          liAct.appendChild(aAct);
        }
        ulAct.appendChild(liAct);
      });
      cajaAct.appendChild(ulAct);
      var avisoAct = document.createElement("p");
      avisoAct.className = "mut";
      texto(avisoAct, "Esto es información aparte del trámite que reporta el INVU arriba: puede ir más adelantada (o más atrasada) que esa categoría.");
      cajaAct.appendChild(avisoAct);
      fichaCuerpo.appendChild(cajaAct);
    }

    if (p.pub) {
      var gac = GACETAS[p.canton] || null;
      if (gac && gac.publicaciones && gac.publicaciones.length) {
        var gTit = document.createElement("p");
        gTit.className = "gaceta";
        gTit.innerHTML = "<b>Publicaciones en La Gaceta" + (gac.publicaciones.length > 1 ? " (de más antigua a más reciente)" : "") + ":</b>";
        fichaCuerpo.appendChild(gTit);
        var ulGac = document.createElement("ul");
        ulGac.className = "gacetas-lista";
        gac.publicaciones.forEach(function (pu) {
          var liGac = document.createElement("li");
          var partes = [];
          if (pu.alcance) partes.push("Alcance N°" + pu.alcance);
          partes.push(pu.gaceta ? "Gaceta N°" + pu.gaceta : "Gaceta sin número reportado");
          partes.push(pu.fecha);
          var linea = partes.join(" — ");
          if (pu.nota) linea += " (" + pu.nota + ")";
          texto(liGac, linea);
          ulGac.appendChild(liGac);
        });
        fichaCuerpo.appendChild(ulGac);
        if (gac.revisar) {
          var avisoGac = document.createElement("p");
          avisoGac.className = "mut";
          texto(avisoGac, "El separado automático de esta lista no quedó seguro del todo; texto original del INVU: " + gac.original);
          fichaCuerpo.appendChild(avisoGac);
        }
      } else {
        var g = document.createElement("p");
        g.className = "gaceta";
        g.innerHTML = "<b>Publicación en La Gaceta:</b> ";
        g.appendChild(document.createTextNode(p.pub));
        fichaCuerpo.appendChild(g);
      }
    }

    if (f.tieneZonificacion) {
      var a = document.createElement("p");
      a.style.marginTop = "12px";
      a.innerHTML = '<a href="visor.html?canton=' + encodeURIComponent(p.canton) + '">Ver su zonificación en el visor normativo →</a>';
      fichaCuerpo.appendChild(a);
    }

    // Planes reguladores COSTEROS (datos/costeros.json). Sección aparte y rotulada, porque es
    // otro instrumento: Ley 6043 en vez de Ley 4240, aprobado por ICT + INVU, y cubre solo la
    // zona restringida de la ZMT de una playa. Tener PRC no es tener el cantón planificado, y
    // por eso tampoco entra en el índice ni en el ranking.
    if (f.costero && f.costero.sectores && f.costero.sectores.length) {
      var secs = f.costero.sectores;
      var cajaCos = document.createElement("div");
      cajaCos.className = "enlaces-doc costero-doc";

      var tituloCos = document.createElement("p");
      tituloCos.innerHTML = "<b>Plan regulador costero (PRC) — " + secs.length +
        (secs.length === 1 ? " sector" : " sectores") + "</b>";
      var subCos = document.createElement("span");
      subCos.className = "mut";
      texto(subCos, " — zona marítimo terrestre, bajo la Ley 6043, aprobado por ICT e INVU");
      tituloCos.appendChild(subCos);
      cajaCos.appendChild(tituloCos);

      // Resumen por estado antes de la lista. Con cantones como Santa Cruz (19 sectores) o
      // Puntarenas y Osa (14 cada uno), volcar la lista entera de entrada es un muro de texto:
      // primero el conteo, y el detalle queda plegado para quien lo quiera.
      var cuenta = { vigente: 0, publicado: 0, propuesta: 0, derogado: 0, sinConfirmar: 0 };
      secs.forEach(function (s) {
        if (s.estado === "vigente") cuenta.vigente++;
        else if (s.estado === "vigente_segun_ict") cuenta.publicado++;
        else if (s.estado === "propuesta") cuenta.propuesta++;
        else if (s.estado === "derogado") cuenta.derogado++;
        else cuenta.sinConfirmar++;
      });
      var resumen = [];
      if (cuenta.vigente) resumen.push(cuenta.vigente + " con vigencia confirmada");
      if (cuenta.publicado) resumen.push(cuenta.publicado + " publicados en La Gaceta");
      if (cuenta.propuesta) resumen.push(cuenta.propuesta + " en propuesta");
      if (cuenta.derogado) resumen.push(cuenta.derogado + " derogados");
      if (cuenta.sinConfirmar) resumen.push(cuenta.sinConfirmar + " sin vigencia confirmada");
      if (resumen.length) {
        var pRes = document.createElement("p");
        pRes.className = "mut";
        texto(pRes, resumen.join(" · "));
        cajaCos.appendChild(pRes);
      }

      // Ubicación preliminar de cada sector, ya que se encuentran con este clic: si hay algún
      // sector con coordenadas (datos/costeros.json, campo ubicacion), se dibuja un mini-mapa
      // antes del detalle sector por sector — no hace falta desplegarlo para verlos.
      if (secs.some(function (s) { return s.ubicacion; })) {
        var mapaCosCont = document.createElement("div");
        mapaCosCont.className = "mapa-costero mini";
        cajaCos.appendChild(mapaCosCont);
        var pistaMapaCos = document.createElement("p");
        pistaMapaCos.className = "mut";
        pistaMapaCos.innerHTML = "Ubicación preliminar de cada sector (no es el polígono real del plan). " +
          "Mapa completo y buscable en <a href=\"costeros.html\">costeros.html</a>.";
        cajaCos.appendChild(pistaMapaCos);
        fichaMapaCosteroPendiente = { cont: mapaCosCont, secs: secs };
      }

      var detCos = document.createElement("details");
      var sumCos = document.createElement("summary");
      texto(sumCos, "Ver el detalle sector por sector");
      detCos.appendChild(sumCos);

      var ulCos = document.createElement("ul");
      ulCos.className = "gacetas-lista";
      secs.forEach(function (s) {
        var liCos = document.createElement("li");
        var fuerte = document.createElement("b");
        texto(fuerte, s.sector);
        liCos.appendChild(fuerte);
        var detalle = [];
        if (s.integral) detalle.push("plan integral (PRI): cubre varias playas");
        detalle.push(s.estado === "vigente" ? "vigente"
          : s.estado === "vigente_segun_ict" ? "publicado en La Gaceta según el ICT"
          : s.estado === "propuesta" ? "propuesta, no es plan aprobado"
          : s.estado === "revisar_si_fue_derogado" ? "puede haber sido sustituido por un plan posterior"
          : s.estado === "derogado" ? "derogado: se confirmó que ya no rige"
          : "el ICT publica el documento pero no aclara si está vigente");
        if (s.gaceta) detalle.push(s.gaceta);
        var sp = document.createElement("span");
        texto(sp, " — " + detalle.join(" · "));
        liCos.appendChild(sp);
        // Las notas traen, después de "||", la bitácora interna de cuándo y cómo se verificó
        // el dato. Eso es para nosotros, no para quien visita: acá se muestra solo lo de antes.
        var notaPublica = (s.nota || "").split("||")[0].trim();
        if (notaPublica) {
          var notaCos = document.createElement("span");
          notaCos.className = "mut";
          texto(notaCos, " " + notaPublica);
          liCos.appendChild(notaCos);
        }
        // Títulos de los archivos que el ICT publica para ese sector (datos/costeros.json).
        if (s.documentosICT && s.documentosICT.length) {
          var pDocs = document.createElement("span");
          pDocs.className = "mut";
          texto(pDocs, " Publica el ICT: " + s.documentosICT.join("; ") + ".");
          liCos.appendChild(pDocs);
        }
        (s.documentos || []).forEach(function (doc) {
          var aDoc = document.createElement("a");
          aDoc.href = doc.url; aDoc.target = "_blank"; aDoc.rel = "noopener";
          texto(aDoc, doc.titulo + " →");
          liCos.appendChild(document.createElement("br"));
          liCos.appendChild(aDoc);
        });
        ulCos.appendChild(liCos);
      });
      detCos.appendChild(ulCos);
      cajaCos.appendChild(detCos);

      var avisoCos = document.createElement("p");
      avisoCos.className = "mut";
      texto(avisoCos, "Un PRC regula solo la franja de playa, no el cantón: por eso no entra en el índice de intensidad urbana ni en el ranking, que son cantonales. El ICT no publica la cartografía en formato SIG, solo PDF y láminas en imagen.");
      cajaCos.appendChild(avisoCos);
      fichaCuerpo.appendChild(cajaCos);
    }

    // Leyes especiales que exceptúan la ZMT (datos/costeros.json, regimenesEspeciales): no
    // dependen de que el cantón tenga PRC — Liberia, por ejemplo, no tiene ninguno, pero sí
    // tiene el Polo Turístico Golfo de Papagayo bajo su propia ley. Se muestra aparte, nunca
    // mezclado con el conteo de sectores de PRC de arriba.
    if (f.regimenes && f.regimenes.length) {
      var cajaReg = document.createElement("div");
      cajaReg.className = "enlaces-doc costero-doc";

      var tituloReg = document.createElement("p");
      tituloReg.innerHTML = "<b>Otra ley especial de la ZMT en este cantón</b>";
      cajaReg.appendChild(tituloReg);

      var ulReg = document.createElement("ul");
      ulReg.className = "gacetas-lista";
      f.regimenes.forEach(function (r) {
        var liReg = document.createElement("li");
        var bReg = document.createElement("b");
        texto(bReg, r.nombre);
        liReg.appendChild(bReg);
        var pReg = document.createElement("p");
        pReg.className = "mut";
        texto(pReg, r.comoFunciona + (r.base ? " (" + r.base + ")" : ""));
        liReg.appendChild(pReg);
        ulReg.appendChild(liReg);
      });
      cajaReg.appendChild(ulReg);
      fichaCuerpo.appendChild(cajaReg);
    }

    // Licitación real en SICOP para el plan regulador (datos/licitaciones.json), independiente
    // del estado que reporta el INVU: a veces el INVU todavía no refleja que ya hay un concurso
    // o un contrato en curso para hacer o actualizar el plan.
    if (f.licitacion && f.licitacion.length) {
      var cajaLic = document.createElement("div");
      cajaLic.className = "enlaces-doc";
      var tituloLic = document.createElement("p");
      tituloLic.innerHTML = "<b>Licitación en SICOP para el plan regulador:</b>";
      cajaLic.appendChild(tituloLic);
      f.licitacion.forEach(function (lic) {
        var pLic = document.createElement("p");
        pLic.className = "gaceta";
        var linea = lic.numero + " — " + lic.descripcion + ". Estado: " + lic.estado +
          ". Publicado " + lic.publicado + (lic.apertura ? ", apertura " + lic.apertura : "") + ".";
        texto(pLic, linea);
        cajaLic.appendChild(pLic);
      });
      var notaLic = document.createElement("p");
      notaLic.className = "mut";
      texto(notaLic, "Revisado a mano en SICOP (sicop.go.cr)" + (licitacionesActualizado ? " el " + licitacionesActualizado : "") + "; no se actualiza solo.");
      cajaLic.appendChild(notaLic);
      fichaCuerpo.appendChild(cajaLic);
    }

    // Mientras no haya zonificación propia en ORDENA, al menos se enlaza el reglamento y la
    // cartografía tal como se encontraron (ver datos/enlaces.json) — mejor un enlace sin
    // verificar que ningún enlace, siempre que diga la verdad de a dónde lleva: varios de
    // estos enlaces son la portada del sitio municipal, no el documento, y prometer
    // "Reglamento (PDF)" para dejar al usuario en una página de inicio es peor que no
    // prometer nada. lineaEnlace() distingue los dos casos.
    if (f.enlaces && (f.enlaces.reglamento || f.enlaces.cartografia)) {
      var caja = document.createElement("div");
      caja.className = "enlaces-doc";
      if (f.enlaces.confianza === "sin_verificar") {
        var av = document.createElement("p");
        av.className = "nota-zona duda";
        texto(av, "Enlace encontrado en una búsqueda, sin confirmar que sea el texto vigente.");
        caja.appendChild(av);
      }
      if (f.enlaces.reglamento) {
        caja.appendChild(lineaEnlace(f.enlaces.reglamento, "Reglamento"));
      }
      if (f.enlaces.cartografia) {
        caja.appendChild(lineaEnlace(f.enlaces.cartografia, "Cartografía"));
      }
      if (f.enlaces.nota) {
        var n2 = document.createElement("p"); n2.className = "mut"; texto(n2, f.enlaces.nota);
        caja.appendChild(n2);
      }
      fichaCuerpo.appendChild(caja);
    }

    // Enlace directo a esta ficha: así cada municipalidad tiene su propia dirección para
    // compartir o guardar, aunque todavía no tenga visor normativo.
    var slug = slugCanton(p.canton);
    var compartir = document.createElement("div");
    compartir.className = "compartir";
    var btCopiar = document.createElement("button");
    btCopiar.type = "button";
    texto(btCopiar, "Copiar enlace a esta ficha");
    btCopiar.addEventListener("click", function () {
      var url = location.origin + location.pathname + "#canton=" + slug;
      var hecho = function () {
        texto(btCopiar, "Enlace copiado ✓");
        setTimeout(function () { texto(btCopiar, "Copiar enlace a esta ficha"); }, 2200);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(hecho, hecho);
      } else {
        hecho();
      }
    });
    compartir.appendChild(btCopiar);
    fichaCuerpo.appendChild(compartir);

    fichaEl.hidden = false;
    if (!cambiandoHashInterno) {
      cambiandoHashInterno = true;
      history.pushState(null, "", "#canton=" + slug);
      cambiandoHashInterno = false;
    }
    fichaEl.scrollIntoView({ behavior: "smooth", block: "start" });

    // Recién ahora el contenedor del mini-mapa tiene tamaño real (la ficha dejó de estar
    // "hidden"); Leaflet necesita eso para calcular los tiles. requestAnimationFrame espera
    // un refresco de pantalla, que es cuando el navegador ya aplicó el cambio de "hidden".
    if (fichaMapaCosteroPendiente) {
      var pend = fichaMapaCosteroPendiente;
      requestAnimationFrame(function () { pintarMiniMapaCostero(pend.cont, pend.secs); });
    } else if (fichaMapaCostero) {
      fichaMapaCostero.remove(); fichaMapaCostero = null;
    }
  }

  // ---------- Tabla por provincia ----------
  // La matriz del estado de los planes, cantón por cantón.
  //
  // Decisiones de forma, porque antes costaba leerla y compararla:
  //   1. El orden POR DEFECTO dentro de cada provincia es el OFICIAL, por código de cantón
  //      (101, 102, 103...), no alfabético. Es el orden en que la gente que trabaja el tema los
  //      tiene en la cabeza, y permite encontrar un cantón por su número.
  //   2. Cada columna dice UNA cosa. Antes la columna "Plan" encadenaba estado, trámite,
  //      licitación, actualización y costeros separados por puntos, y las mismas banderas se
  //      repetían pegadas al nombre: la fila quedaba en un párrafo ilegible y el ojo no podía
  //      comparar hacia abajo. Ahora cada tipo de información tiene su columna fija, así que
  //      se escanea en vertical.
  //   3. Cualquier encabezado se puede usar para ordenar (clic = ordena; otro clic = invierte),
  //      y hay botones para quedarse solo con un estado del plan (Vigente / En elaboración /
  //      No tiene). Al ordenar por una columna distinta de "#" la tabla deja de agruparse por
  //      provincia (no tendría sentido comparar "el más viejo" provincia por provincia) y pasa a
  //      una sola lista con el nombre de la provincia como dato aparte; un enlace la regresa al
  //      agrupamiento oficial.
  var matrizEstado = { filtro: null, sortCol: null, sortDir: 1 };

  var MATRIZ_COLS = [
    { t: "#",          ord: "cod",        ayuda: "Número del cantón dentro de la provincia, en el orden oficial.", dirDefecto: 1 },
    { t: "Cantón",     ord: "canton",     ayuda: "", dirDefecto: 1 },
    { t: "Plan",       ord: "plan",       ayuda: "Si el cantón tiene plan regulador vigente.", dirDefecto: -1 },
    { t: "Año",        ord: "anno",       num: true, ayuda: "Año del plan vigente.", dirDefecto: -1 },
    { t: "Antigüedad", ord: "antiguedad", num: true, ayuda: "Años cumplidos desde que rige.", dirDefecto: -1 },
    { t: "Cobertura",  ord: "cobertura",  ayuda: "Si el plan cubre todo el cantón o solo una parte.", dirDefecto: 1 },
    { t: "En curso",   ord: "curso",      ayuda: "Señales de que el plan se está haciendo o actualizando ahora.", dirDefecto: -1 },
    { t: "Costeros",   ord: "costeros",   num: true, ayuda: "Sectores con plan regulador costero (Ley 6043). Es otro instrumento, no el plan del cantón.", dirDefecto: -1 }
  ];

  // Filtro por estado del plan: "si" = Vigente, "elab" = En elaboración, "no" = No tiene,
  // null = todos. Una sola categoría a la vez, como una pestaña.
  function filaPasaFiltro(f) {
    if (matrizEstado.filtro === "si")   return !!f.p.si;
    if (matrizEstado.filtro === "elab") return !f.p.si && f.estado === "elab";
    if (matrizEstado.filtro === "no")   return !f.p.si && f.estado !== "elab";
    return true;
  }

  // El valor por el que se compara cada columna al ordenar. Separado de cómo se dibuja la
  // celda (abajo), porque "Año" se dibuja como "2014" pero "Antigüedad" se ordena por el
  // número de años, no por el texto "11 años".
  function matrizValorOrden(f, ord, codDe) {
    switch (ord) {
      case "cod":        { var c = codDe[clave(f.p.canton)]; return c ? Number(c) : 99999; }
      case "canton":     return f.p.canton || "";
      case "plan":       return f.p.si ? 2 : (f.estado === "elab" ? 1 : 0);
      case "anno":       return f.p.anno || 0;
      case "antiguedad": return (f.p.si && f.p.anno) ? (ANIO - f.p.anno) : -1;
      case "cobertura":  return (f.p.escala && f.p.escala !== "NO") ? f.p.escala : "";
      case "curso":      return (f.tramite ? 1 : 0) + (f.licitacion ? 1 : 0) + (f.actualizacion ? 1 : 0);
      case "costeros":   return f.costero && f.costero.sectores ? f.costero.sectores.length : 0;
      default:           return 0;
    }
  }

  function matrizComparar(a, b, ord, dir, codDe) {
    var va = matrizValorOrden(a, ord, codDe), vb = matrizValorOrden(b, ord, codDe);
    var r = (typeof va === "string" || typeof vb === "string")
      ? String(va).localeCompare(String(vb), "es")
      : (va - vb);
    // Desempate siempre por nombre de cantón, para que el orden no "baile" entre cantones
    // iguales en la columna elegida cada vez que se vuelve a dibujar.
    if (!r) r = a.p.canton.localeCompare(b.p.canton, "es");
    return r * dir;
  }

  function pintarProvincias(filas, codDe) {
    dibujarMatriz(document.getElementById("porProvincia"), filas, codDe);
  }

  function dibujarMatriz(cont, filas, codDe) {
    cont.innerHTML = "";

    // El título va fuera de la tabla, antes de la leyenda, porque un <caption> se dibuja
    // dentro del marco y quedaría después de ella. La tabla conserva igual su caption, pero
    // oculto a la vista, para que un lector de pantalla siga anunciándola con nombre.
    var titulo = document.createElement("h2");
    titulo.className = "mat-titulo";
    tituloConIcono(titulo, '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/>',
      "Cantón por cantón, por provincia y en el orden oficial");
    cont.appendChild(titulo);

    // Leyenda de las marcas, antes de la tabla: así la matriz se explica sola y no hay que
    // ir a buscar qué significa cada chip.
    var ley = document.createElement("div");
    ley.className = "mat-leyenda";
    [
      { cls: "mat-plan si",   t: "Vigente",     d: "tiene plan regulador rigiendo" },
      { cls: "mat-plan elab", t: "En elaboración", d: "lo está haciendo" },
      { cls: "mat-chip t",    t: "trámite",     d: "trámite abierto en el INVU" },
      { cls: "mat-chip l",    t: "SICOP",       d: "licitación real en SICOP" },
      { cls: "mat-chip a",    t: "actualiz.",   d: "actualización documentada por otra vía" },
      { cls: "mat-ordena",    t: "en ORDENA",   d: "su zonificación ya está traducida" }
    ].forEach(function (m) {
      var sp = document.createElement("span");
      sp.className = "mat-ley-item";
      var chip = document.createElement("span");
      chip.className = m.cls;
      texto(chip, m.t);
      sp.appendChild(chip);
      var d = document.createElement("span");
      d.className = "mut";
      texto(d, " " + m.d);
      sp.appendChild(d);
      ley.appendChild(sp);
    });
    cont.appendChild(ley);

    // Controles: filtro por estado del plan (como pestañas, una categoría a la vez) y, si hay
    // un orden activo distinto del oficial, un enlace para quitarlo y volver al agrupamiento
    // por provincia.
    var controles = document.createElement("div");
    controles.className = "mat-controles";

    var totalN = filas.length;
    var conteoSi = filas.filter(function (f) { return f.p.si; }).length;
    var conteoElab = filas.filter(function (f) { return !f.p.si && f.estado === "elab"; }).length;
    var conteoNo = totalN - conteoSi - conteoElab;

    var filtros = document.createElement("div");
    filtros.className = "mat-filtros";
    filtros.setAttribute("role", "group");
    filtros.setAttribute("aria-label", "Filtrar por estado del plan");
    [
      { id: null,   t: "Todos",          n: totalN },
      { id: "si",   t: "Vigente",        n: conteoSi },
      { id: "elab", t: "En elaboración", n: conteoElab },
      { id: "no",   t: "No tiene",       n: conteoNo }
    ].forEach(function (f) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "mat-filtro" + (matrizEstado.filtro === f.id ? " activo" : "");
      if (matrizEstado.filtro === f.id) b.setAttribute("aria-pressed", "true");
      texto(b, f.t + " ");
      var n = document.createElement("span");
      n.className = "n";
      texto(n, "(" + f.n + ")");
      b.appendChild(n);
      b.addEventListener("click", function () {
        matrizEstado.filtro = f.id;
        dibujarMatriz(cont, filas, codDe);
      });
      filtros.appendChild(b);
    });
    controles.appendChild(filtros);

    if (matrizEstado.sortCol) {
      var quitar = document.createElement("button");
      quitar.type = "button";
      quitar.className = "mat-quitar-orden";
      texto(quitar, "↩ Volver al orden oficial por provincia");
      quitar.addEventListener("click", function () {
        matrizEstado.sortCol = null;
        dibujarMatriz(cont, filas, codDe);
      });
      controles.appendChild(quitar);
    }
    cont.appendChild(controles);

    var tabla = document.createElement("table");
    tabla.className = "matriz-planes";
    var cap = document.createElement("caption");
    cap.className = "sr-only";
    texto(cap, "Cantón por cantón, por provincia y en el orden oficial");
    tabla.appendChild(cap);

    var thead = document.createElement("thead");
    var trh = document.createElement("tr");
    MATRIZ_COLS.forEach(function (c) {
      var th = document.createElement("th");
      if (c.num) th.className = "num";
      th.className = (th.className ? th.className + " " : "") + "ord";
      if (matrizEstado.sortCol === c.ord) th.className += " ord-activo";
      if (c.ayuda) th.title = c.ayuda;
      texto(th, c.t);
      var fl = document.createElement("span");
      fl.className = "fl";
      texto(fl, matrizEstado.sortCol === c.ord ? (matrizEstado.sortDir === 1 ? "▲" : "▼") : "⇅");
      th.appendChild(fl);
      th.addEventListener("click", function () {
        if (matrizEstado.sortCol === c.ord) {
          matrizEstado.sortDir = -matrizEstado.sortDir;
        } else {
          matrizEstado.sortCol = c.ord;
          matrizEstado.sortDir = c.dirDefecto || 1;
        }
        dibujarMatriz(cont, filas, codDe);
      });
      trh.appendChild(th);
    });
    thead.appendChild(trh);
    tabla.appendChild(thead);

    // Construye una fila de cantón. mostrarProv agrega el nombre de la provincia junto al
    // cantón: solo hace falta cuando la tabla ya no está agrupada por provincia (orden activo).
    function construirFila(f, mostrarProv) {
      var p = f.p;
      var r = document.createElement("tr");

      // # — el número del cantón dentro de su provincia, sacado del código oficial
      var cod = codDe[clave(p.canton)];
      var c0 = document.createElement("td");
      c0.className = "num mat-num";
      texto(c0, cod ? String(Number(String(cod).slice(1))) : "—");
      if (cod) c0.title = "Código de cantón " + cod;
      r.appendChild(c0);

      // Cantón — nombre, el punto de estado, y la única marca que no es "proceso":
      // si su zonificación ya está traducida en ORDENA.
      var c1 = document.createElement("td");
      var punto = document.createElement("span");
      punto.className = "punto";
      punto.style.background = POR_ID[f.estado].color;
      punto.title = POR_ID[f.estado].texto;
      c1.appendChild(punto);
      c1.appendChild(document.createTextNode(p.canton));
      if (mostrarProv) {
        var provSpan = document.createElement("span");
        provSpan.className = "mat-prov-inline mut";
        texto(provSpan, " · " + f.prov);
        c1.appendChild(provSpan);
      }
      if (f.tieneZonificacion) {
        var marca = document.createElement("span");
        marca.className = "mat-ordena";
        marca.title = "Su zonificación ya está traducida a la escala del transecto: se puede ver en el visor normativo.";
        texto(marca, "en ORDENA");
        c1.appendChild(marca);
      }
      r.appendChild(c1);

      // Plan — una sola palabra, sin encadenar nada más
      var c2 = document.createElement("td");
      var estadoTxt = p.si ? "Vigente" : (f.estado === "elab" ? "En elaboración" : "No tiene");
      var chip = document.createElement("span");
      chip.className = "mat-plan " + (p.si ? "si" : f.estado === "elab" ? "elab" : "no");
      texto(chip, estadoTxt);
      c2.appendChild(chip);
      r.appendChild(c2);

      var c3 = document.createElement("td"); c3.className = "num"; texto(c3, p.anno || "—"); r.appendChild(c3);

      var c4 = document.createElement("td"); c4.className = "num";
      if (p.si && p.anno) {
        var edad = ANIO - p.anno;
        texto(c4, edad + " años");
        // Un plan de más de veinte años es, en la práctica, un plan desactualizado: se marca
        // para que se note al recorrer la columna.
        if (edad >= 20) { c4.className += " mat-viejo"; c4.title = "Más de veinte años: en la práctica es un plan desactualizado."; }
      } else texto(c4, "—");
      r.appendChild(c4);

      var c5 = document.createElement("td");
      texto(c5, p.escala && p.escala !== "NO" ? p.escala : "—");
      r.appendChild(c5);

      // En curso — posiciones fijas, siempre en el mismo orden, para poder comparar en
      // vertical. Si no aplica, no se dibuja nada en esa posición.
      var c6 = document.createElement("td");
      c6.className = "mat-curso";
      [
        { hay: f.tramite,       etq: "trámite",  cls: "t", ayuda: "El listado del INVU reporta un trámite abierto para este plan." },
        { hay: f.licitacion,    etq: "SICOP",    cls: "l", ayuda: "Hay una licitación real en SICOP para el plan regulador de este cantón." },
        { hay: f.actualizacion, etq: "actualiz.", cls: "a", ayuda: "Hay una actualización documentada por otra vía, más allá de lo que reporta el INVU." }
      ].forEach(function (m) {
        if (!m.hay) return;
        var s = document.createElement("span");
        s.className = "mat-chip " + m.cls;
        s.title = m.ayuda;
        texto(s, m.etq);
        c6.appendChild(s);
      });
      if (!c6.childNodes.length) { c6.className += " vacio"; texto(c6, "—"); }
      r.appendChild(c6);

      // Costeros — solo el número. El detalle vive en la ficha y en costeros.html.
      var c7 = document.createElement("td");
      c7.className = "num";
      var nCos = f.costero && f.costero.sectores ? f.costero.sectores.length : 0;
      if (nCos) {
        var b = document.createElement("b");
        b.className = "mat-costero";
        b.title = nCos + (nCos === 1 ? " sector" : " sectores") + " con plan regulador costero. Es otro instrumento (Ley 6043) y no significa que el cantón esté planificado.";
        texto(b, String(nCos));
        c7.appendChild(b);
      } else { c7.className += " vacio"; texto(c7, "—"); }
      r.appendChild(c7);

      // Clic en la fila: abre la ficha y, si el mapa ya está dibujado, centra ese cantón.
      r.addEventListener("click", function () {
        abrirFicha(f);
        if (f.capa && f.capa.getBounds) {
          try { f.capa._map.fitBounds(f.capa.getBounds(), { padding: [30, 30] }); } catch (e) { /* el mapa todavía no está listo */ }
        }
      });
      return r;
    }

    var tbody = document.createElement("tbody");
    var filtradas = filas.filter(filaPasaFiltro);

    if (matrizEstado.sortCol) {
      // Orden activo: una sola lista, sin separar por provincia (no tendría sentido comparar
      // "el más viejo" provincia por provincia), con el nombre de la provincia como dato junto
      // al cantón para no perder ese contexto.
      filtradas
        .slice()
        .sort(function (a, b) { return matrizComparar(a, b, matrizEstado.sortCol, matrizEstado.sortDir, codDe); })
        .forEach(function (f) { tbody.appendChild(construirFila(f, true)); });
    } else {
      // Sin orden activo: el agrupamiento oficial por provincia, cantones en su código oficial.
      PROVINCIAS.forEach(function (prov) {
        var dela = filtradas.filter(function (f) { return f.prov === prov; })
          .sort(function (a, b) {
            // orden oficial: por código de cantón. Si a algún cantón le faltara el código, cae
            // al final por nombre en vez de desordenar el resto.
            var ca = codDe[clave(a.p.canton)], cb = codDe[clave(b.p.canton)];
            if (ca && cb) return Number(ca) - Number(cb);
            if (ca) return -1;
            if (cb) return 1;
            return a.p.canton.localeCompare(b.p.canton, "es");
          });
        if (!dela.length) return;

        var conPlan = dela.filter(function (f) { return f.p.si; }).length;
        var enCurso = dela.filter(function (f) { return f.tramite || f.licitacion || f.actualizacion; }).length;
        var tr = document.createElement("tr");
        tr.className = "prov-fila";
        var td = document.createElement("td");
        td.colSpan = MATRIZ_COLS.length;
        var nomProv = document.createElement("b");
        texto(nomProv, prov);
        td.appendChild(nomProv);
        var resumen = document.createElement("span");
        resumen.className = "prov-resumen";
        texto(resumen, conPlan + " de " + dela.length + " con plan vigente" +
          (enCurso ? " · " + enCurso + " con proceso en curso" : ""));
        td.appendChild(resumen);
        tr.appendChild(td);
        tbody.appendChild(tr);

        dela.forEach(function (f) { tbody.appendChild(construirFila(f, false)); });
      });
    }
    tabla.appendChild(tbody);
    cont.appendChild(tabla);

    if (!filtradas.length) {
      var vacio = document.createElement("p");
      vacio.className = "mut";
      texto(vacio, "Ningún cantón coincide con ese filtro.");
      cont.appendChild(vacio);
    }

    var pie = document.createElement("p");
    pie.className = "mut";
    texto(pie, (matrizEstado.sortCol
      ? "Tabla ordenada por la columna marcada; haga clic en un encabezado para cambiar el orden o invertirlo. "
      : "El número de la primera columna es el del cantón dentro de su provincia, en el orden oficial. ") +
      "Haga clic en cualquier fila para ver su ficha completa. Las columnas «En curso» y " +
      "«Costeros» hablan de cosas distintas: la primera, del plan del cantón; la segunda, de planes " +
      "costeros, que son otro instrumento y cubren solo una franja de playa.");
    cont.appendChild(pie);
  }

  // ---------- Ranking nacional de Índice de Intensidad Urbana ----------
  // Separado del resto del bootstrap: usa un endpoint propio (/api/publico/ranking-iiu.json)
  // que calcula el índice del lado del servidor, porque /api/capa (de donde sale en el visor)
  // pide cuenta y esta portada es pública. No bloquea el resto de la página si tarda o falla.
  function cargarRankingIIU() {
    var cont = document.getElementById("rankingIIU");
    if (!cont) return;
    Promise.all([pedir("ranking-iiu.json"), fetch("datos/transecto.json", { cache: "no-store" }).then(function (r) { return r.json(); })])
      .then(function (res) {
        pintarRankingIIU(cont, res[0].cantones || [], res[1]);
      })
      .catch(function () {
        cont.innerHTML = "";
      });
  }

  function pintarRankingIIU(cont, cantones, transecto) {
    cont.innerHTML = "";
    var clasificados = cantones.filter(function (c) { return c.iiu != null; })
      .sort(function (a, b) { return b.iiu - a.iiu; });
    if (!clasificados.length) return;

    function colorDe(orden) {
      var zs = transecto.zonas || [];
      var z = zs.reduce(function (mejor, zz) {
        return (mejor == null || Math.abs(zz.orden - orden) < Math.abs(mejor.orden - orden)) ? zz : mejor;
      }, null);
      return z ? z.color : "#888";
    }

    var h = document.createElement("h2");
    tituloConIcono(h, '<path d="M3 3v18h18"/><path d="M7 16l4-5 3 3 5-7"/>', "Ranking de Índice de Intensidad Urbana");
    cont.appendChild(h);
    var intro = document.createElement("p"); intro.className = "mut";
    texto(intro, "Solo entre los cantones que ya tienen su zonificación traducida al transecto en el visor normativo (" +
      clasificados.length + " por ahora). Es el mismo número que ve el visor por cantón, calculado en vivo: el promedio " +
      "del escalón del transecto (R0 a R2b en lo rural, T3 a T6 en lo urbano, con NR como nodo rural intermedio) de cada zona, ponderado por su área. Zona " +
      "Especial y zonas sin equivalencia quedan fuera del promedio.");
    cont.appendChild(intro);

    var tabla = document.createElement("table");
    var thead = document.createElement("thead");
    var trh = document.createElement("tr");
    ["Cantón", "Índice de Intensidad Urbana", "Área clasificada"].forEach(function (t, i) {
      var th = document.createElement("th");
      if (i > 0) th.className = "num";
      texto(th, t);
      trh.appendChild(th);
    });
    thead.appendChild(trh);
    tabla.appendChild(thead);

    var tbody = document.createElement("tbody");
    clasificados.forEach(function (c) {
      var tr = document.createElement("tr");

      var c1 = document.createElement("td");
      texto(c1, c.canton);
      tr.appendChild(c1);

      var c2 = document.createElement("td"); c2.className = "num";
      var barra = document.createElement("div"); barra.className = "iiu-barra";
      var relleno = document.createElement("div"); relleno.className = "relleno";
      relleno.style.width = (c.iiu / c.ejeMax * 100).toFixed(1) + "%";
      relleno.style.background = colorDe(c.iiu);
      barra.appendChild(relleno);
      var cifra = document.createElement("span"); cifra.className = "cifra"; texto(cifra, c.iiu.toFixed(1) + "/" + c.ejeMax);
      c2.appendChild(barra); c2.appendChild(cifra);
      tr.appendChild(c2);

      var c3 = document.createElement("td"); c3.className = "num";
      texto(c3, c.pctClasificada.toFixed(0) + "% del área" + (c.pctClasificada < 90 ? " (parcial)" : ""));
      tr.appendChild(c3);

      tbody.appendChild(tr);
    });
    tabla.appendChild(tbody);
    cont.appendChild(tabla);

    var nota = document.createElement("p"); nota.className = "mut"; nota.style.marginTop = "8px"; nota.style.fontSize = "12.5px";
    texto(nota, "Cuando un cantón marca \"(parcial)\" es porque buena parte de su área todavía no tiene equivalencia " +
      "asignada: el índice describe solo la porción clasificada, no el cantón entero.");
    cont.appendChild(nota);
  }

  // ---------- Mapa ----------
  function pintarMapa(geo, filas, porClave) {
    // El control de zoom se reubica arriba a la derecha porque el buscador flotante ya ocupa
    // arriba a la izquierda (ver .mapa-flot en ordena.css).
    var mapa = L.map("mapa", { scrollWheelZoom: false, zoomControl: false, attributionControl: true });
    L.control.zoom({ position: "topright" }).addTo(mapa);
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
      attribution: '&copy; Esri · Estado de los planes: INVU y La Gaceta',
      maxZoom: 16,
      maxNativeZoom: 16
    }).addTo(mapa);

    var capa = L.geoJSON(geo, {
      style: function (feat) {
        var f = porClave[clave(feat.properties.canton)];
        var e = f ? POR_ID[f.estado] : POR_ID.sin;
        return {
          color: "#073B32",
          weight: f && f.tramite ? 2.2 : 0.8,
          dashArray: f && f.tramite ? "5 4" : null,
          fillColor: e.color,
          fillOpacity: 0.82
        };
      },
      onEachFeature: function (feat, lyr) {
        var f = porClave[clave(feat.properties.canton)];
        if (!f) return;
        f.capa = lyr;
        lyr.bindTooltip(f.p.canton + " · " + (f.p.si ? (f.p.anno || "año no reportado") : "sin plan"), { sticky: true });
        lyr.on("click", function () { abrirFicha(f); });
        lyr.on("mouseover", function () { lyr.setStyle({ fillOpacity: 0.95 }); });
        lyr.on("mouseout", function () { lyr.setStyle({ fillOpacity: 0.82 }); });
      }
    }).addTo(mapa);

    try { mapa.fitBounds(capa.getBounds(), { padding: [12, 12] }); }
    catch (e) { mapa.setView([9.9, -84.1], 8); }
  }

  // ---------- Ir directo a una municipalidad (buscador + enlace #canton=…) ----------
  // Se arma recién cuando filas/porSlug ya existen (después de cargar los datos), pero el
  // hash de la URL puede venir desde antes (alguien pegó un enlace): por eso se revisa acá,
  // una vez que ya hay con qué resolverlo, y no en el arranque de la página.
  function activarNavegacionCantones(filas, porSlug) {
    var form = document.getElementById("irCantonForm");
    var input = document.getElementById("irCanton");
    var datalist = document.getElementById("listaCantones");

    datalist.innerHTML = "";
    filas.slice().sort(function (a, b) { return a.p.canton.localeCompare(b.p.canton, "es"); })
      .forEach(function (f) {
        var op = document.createElement("option");
        op.value = f.p.canton;
        datalist.appendChild(op);
      });

    function irA(nombreOSlug) {
      var s = slugCanton(nombreOSlug);
      var f = porSlug[s];
      if (!f) {
        // Puede que haya escrito el nombre sin elegirlo del datalist: busca por coincidencia
        // de clave exacta antes de rendirse.
        f = filas.filter(function (x) { return clave(x.p.canton) === clave(nombreOSlug); })[0] || null;
      }
      if (f) abrirFicha(f);
      return !!f;
    }

    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var ok = irA(input.value);
      if (ok) input.value = "";
    });

    window.addEventListener("hashchange", function () {
      if (cambiandoHashInterno) return;
      var m = /^#canton=(.+)$/.exec(location.hash);
      if (m) irA(decodeURIComponent(m[1]));
    });

    // Si la página se abrió con un enlace directo a un cantón (#canton=…), abrilo ya.
    var m0 = /^#canton=(.+)$/.exec(location.hash);
    if (m0) irA(decodeURIComponent(m0[1]));
  }

  // ---------- Arranque ----------
  pintarLeyenda();

  // Enlaces a reglamento/cartografía por cantón (datos/enlaces.json): no pasa por el proxy
  // /api/publico/ porque es un archivo propio de ORDENA, no del sitio principal. Si falla,
  // la portada sigue funcionando igual, solo sin esos enlaces.
  function pedirEnlaces() {
    return fetch("datos/enlaces.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : { cantones: {} }; })
      .catch(function () { return { cantones: {} }; });
  }

  // Licitaciones reales en SICOP para "plan regulador" (datos/licitaciones.json): igual que
  // enlaces.json, es un archivo propio de ORDENA, revisado a mano (SICOP bloquea el acceso
  // automatizado), no algo que el Worker calcule. Si falla, la portada sigue sin esa señal.
  function pedirLicitaciones() {
    return fetch("datos/licitaciones.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : { cantones: {} }; })
      .catch(function () { return { cantones: {} }; });
  }

  // Cronología de publicaciones en La Gaceta (datos/gacetas.json), parseada del mismo texto
  // libre que ya trae planes_reguladores.geojson en p.pub — ver scripts/parsear_gacetas_ordena.py.
  // Archivo propio de ORDENA (no del Worker principal): si falla, la ficha sigue mostrando el
  // texto crudo de p.pub como hacía antes.
  function pedirGacetas() {
    return fetch("datos/gacetas.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : { cantones: {} }; })
      .catch(function () { return { cantones: {} }; });
  }

  // Actualizaciones en curso que se saben por fuera del listado del INVU (datos/actualizaciones.json):
  // archivo propio de ORDENA, revisado a mano. Si falla o está vacío, la ficha sigue igual, solo
  // sin esa sección.
  function pedirActualizaciones() {
    return fetch("datos/actualizaciones.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : { cantones: {} }; })
      .catch(function () { return { cantones: {} }; });
  }

  // Planes reguladores COSTEROS (datos/costeros.json): otro instrumento, bajo la Ley 6043,
  // aprobado por ICT + INVU y limitado a la zona restringida de la ZMT de una playa. Se
  // muestran aparte del plan territorial del cantón, nunca mezclados con él.
  function pedirCosteros() {
    return fetch("datos/costeros.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : { cantones: {} }; })
      .catch(function () { return { cantones: {} }; });
  }

  // Seguimiento del proceso de plan regulador por cantón, consultado EN VIVO contra la capa
  // pública del Colegio de Ingenieros Topógrafos (derivada de MIVAH e INVU, según sus propios
  // metadatos). No se guarda copia: la capa permite consultas desde otro origen, así que la
  // pide el navegador de quien visita. Si el servicio está caído o cambia, la ficha se dibuja
  // igual sin esta sección — por eso todo el bloque va en un catch que devuelve null.
  var SEGUIMIENTO = null; // se pide una sola vez y se guarda en memoria para toda la sesión
  function pedirSeguimiento(canton) {
    if (!SEGUIMIENTO) {
      var base = "https://services6.arcgis.com/j6OiZLnfzdHniNFa/arcgis/rest/services/" +
                 "Estado_Planes_Reguladores_WFL1/FeatureServer/0/query";
      var campos = "canton,cod_canton,estado_pr,proceso,clasificacion,acompa_invu,version,observ";
      SEGUIMIENTO = fetch(base + "?where=1%3D1&outFields=" + campos +
                          "&returnGeometry=false&resultRecordCount=200&f=json")
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          var porCanton = {};
          ((j && j.features) || []).forEach(function (f) {
            if (f.attributes && f.attributes.canton) porCanton[clave(f.attributes.canton)] = f.attributes;
          });
          return porCanton;
        })
        .catch(function () { return {}; });
    }
    return SEGUIMIENTO.then(function (m) { return m[clave(canton)] || null; });
  }

  cargarRankingIIU();

  var GACETAS = {}; // se llena al cargar datos/gacetas.json, usado en abrirFicha más abajo

  Promise.all([pedir("planes_reguladores.geojson"), pedir("cantones.json"), pedir("cobertura.json"), pedirEnlaces(), pedirLicitaciones(), pedirGacetas(), pedirActualizaciones(), pedirCosteros()])
    .then(function (res) {
      var geo = res[0];
      var cantones = res[1].cantones || [];
      var cobertura = res[2].cantones || [];
      var ENLACES = res[3].cantones || {};
      var LICITACIONES = res[4].cantones || {};
      licitacionesActualizado = res[4].actualizado || "";
      GACETAS = res[5].cantones || {};
      var ACTUALIZACIONES = res[6].cantones || {};
      var COSTEROS = res[7].cantones || {};

      // Leyes especiales que exceptúan la ZMT de la Ley 6043 (datos/costeros.json,
      // regimenesEspeciales): no son un PRC, pero igual que un PRC es información sobre el
      // régimen costero del cantón, así que se muestra junto a él en la ficha. Se indexan por
      // cantón a partir de la lista "cantones" de cada régimen.
      var REGIMENES_POR_CANTON = {};
      Object.keys(res[7].regimenesEspeciales || {}).forEach(function (clavex) {
        if (clavex === "_nota") return;
        var r = res[7].regimenesEspeciales[clavex];
        (r.cantones || []).forEach(function (nombreCanton) {
          var k = clave(nombreCanton);
          if (!REGIMENES_POR_CANTON[k]) REGIMENES_POR_CANTON[k] = [];
          REGIMENES_POR_CANTON[k].push(r);
        });
      });

      var provDe = {};
      // El código oficial de cada cantón (101, 102, ...) es lo que da el orden de la matriz:
      // el primer dígito es la provincia y los dos siguientes el número del cantón dentro de
      // ella. Sale de datos/cantones.json, el mismo archivo de donde ya salía la provincia.
      var codDe = {};
      cantones.forEach(function (c) {
        provDe[clave(c.nombre)] = c.prov;
        if (c.cod) codDe[clave(c.nombre)] = c.cod;
        (c.alias || []).forEach(function (a) {
          provDe[clave(a)] = c.prov;
          if (c.cod) codDe[clave(a)] = c.cod;
        });
      });

      // Cantones de los que ORDENA ya tiene la zonificación traducida. Viene del catálogo
      // (datos/planes.json) a través de /api/publico/cobertura.json, así que se actualiza solo
      // cada vez que se agrega un cantón: no hay una lista que mantener a mano acá.
      var CON_ZONIFICACION = {};
      cobertura.forEach(function (c) {
        if (c.conGeometria > 0) CON_ZONIFICACION[clave(c.canton)] = true;
      });

      var filas = (geo.features || []).map(function (feat) {
        var p = feat.properties || {};
        var k = clave(p.canton);
        var lic = LICITACIONES[k] || null;
        return {
          p: p,
          prov: provDe[k] || "",
          estado: clasificar(p),
          tramite: tramiteAbierto(p.cat),
          tieneZonificacion: !!CON_ZONIFICACION[k],
          enlaces: ENLACES[k] || null,
          licitacion: lic && lic.tieneLicitacion ? lic.licitaciones : null,
          actualizacion: ACTUALIZACIONES[k] || null,
          costero: COSTEROS[k] || null,
          regimenes: REGIMENES_POR_CANTON[k] || null
        };
      });

      var porClave = {};
      var porSlug = {};
      filas.forEach(function (f) {
        porClave[clave(f.p.canton)] = f;
        porSlug[slugCanton(f.p.canton)] = f;
      });

      pintarCifras(filas);
      pintarMapa(geo, filas, porClave);
      pintarProvincias(filas, codDe);
      activarNavegacionCantones(filas, porSlug);
    })
    .catch(function (e) {
      var cont = document.getElementById("cifras");
      cont.innerHTML = "";
      var d = document.createElement("div");
      d.className = "caja";
      texto(d, "No se pudo cargar el estado de los planes reguladores. " + e.message);
      cont.appendChild(d);
    });
})();
