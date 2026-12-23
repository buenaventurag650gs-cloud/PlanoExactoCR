// OBSERVA — mapa coroplético por indicador, en dos niveles territoriales.
// Geometría: se reutiliza la misma que ya sirve planoexactocr.com y que lee atlas/app.js
// (cantones.geojson, distritos.geojson) — no se duplica el archivo. Pero sí se usa una
// versión simplificada (cantones_liviano.geojson, distritos_liviano.geojson) para la
// carga inicial, y solo se trae la precisa del IGN cuando el usuario hace zoom a una
// zona puntual (ver NIVELES, UMBRAL_ZOOM_FINO y cambiarResolucion más abajo).
// Indicadores propios: observa/datos/indicador_zona.json y indicador_distrito.json.

// "fuente" agrupa el selector de indicador en subcategorías (<optgroup>). Hoy casi todo
// sale del CFIA; MIVAH/INVU/BCCR quedan listados aparte para cuando se conecten más
// indicadores de esas fuentes (p. ej. el déficit habitacional ya vive en el Atlas, no
// aquí, y el índice de precios del BCCR sigue pendiente — ver LEEME.md).
const FUENTES_GRUPO = ["CFIA", "MIVAH / INEC", "Hacienda (ONT)", "CCSS", "INEC (nacional)", "MIVAH (Censo 2011)"];

const ETIQUETAS = {
  intencion_construccion: {
    nombre: "Intención de construcción",
    unidad: "m²",
    fuente: "CFIA",
    detalle: "m² que el CFIA registra en trámite de construcción (dato preliminar: aún no cruzado con obras aprobadas del INEC).",
  },
  participacion_habitacional: {
    nombre: "Peso de la vivienda",
    unidad: "%",
    fuente: "CFIA",
    detalle: "Porcentaje del área registrada ante el CFIA que es vivienda. El resto es comercio, industria, bodegas, obra pública.",
  },
  vivienda_interes_social: {
    nombre: "Vivienda de interés social",
    unidad: "m²",
    fuente: "CFIA",
    detalle: "m² de casa de interés social registrados ante el CFIA. Se identifica por la subobra declarada, no por la exoneración (que también cubre escuelas, puentes y carreteras).",
  },
  participacion_obra_nueva: {
    nombre: "Obra nueva",
    unidad: "%",
    fuente: "CFIA",
    detalle: "Porcentaje del área que es obra nueva. Lo que falta para 100% es remodelación, ampliación y obra temporal.",
  },
  densificacion: {
    nombre: "Densificación",
    unidad: "pisos",
    fuente: "CFIA",
    detalle: "Pisos promedio por proyecto. Solo se publica donde al menos 5 proyectos traen el dato registrado.",
  },
  composicion_comercial: {
    nombre: "Composición: comercial",
    unidad: "%",
    fuente: "CFIA",
    detalle: "Porcentaje del área registrada ante el CFIA que es obra comercial (columna \"Obra\" del permiso).",
  },
  composicion_industrial: {
    nombre: "Composición: industrial",
    unidad: "%",
    fuente: "CFIA",
    detalle: "Porcentaje del área registrada ante el CFIA que es obra industrial.",
  },
  composicion_institucional: {
    nombre: "Composición: institucional",
    unidad: "%",
    fuente: "CFIA",
    detalle: "Porcentaje del área registrada ante el CFIA que es institucional o de salud (gobierno, educación, clínicas y hospitales).",
  },
  composicion_otros_usos: {
    nombre: "Composición: otros usos",
    unidad: "%",
    fuente: "CFIA",
    detalle: "Porcentaje del área en el resto de usos: turístico, agroindustrial, deportivo, religioso, sanitario, urbanístico y obras complementarias.",
  },
  participacion_apartamento: {
    nombre: "Apartamento vs. casa",
    unidad: "%",
    fuente: "CFIA",
    detalle: "Del área habitacional registrada ante el CFIA, porcentaje que es apartamento o condominio (el resto es casa, según la columna \"SubObra\" del permiso).",
  },
  fuga_constructiva: {
    nombre: "Fuga constructiva",
    unidad: "m²",
    fuente: "MIVAH / INEC",
    detalle: "m² de vivienda nueva en trámite ante el CFIA menos m² de vivienda nueva que el INEC/MIVAH reportó construida ese año. Positivo sugiere construcción sin trámite o trámites que no se concretan; negativo, trámites de años anteriores que se terminan de construir. Solo en los años con Compendio del MIVAH (2016-2018 y 2023-2024; no hay edición 2019-2022).",
  },
  costo_m2_construccion: {
    nombre: "Costo de construcción",
    unidad: "₡/m²",
    fuente: "MIVAH / INEC",
    detalle: "Valor declarado de la vivienda nueva entre su área, según el Compendio Estadístico de Vivienda del MIVAH (fuente: INEC). Solo en los años con esa edición (2016-2018 y 2023-2024).",
  },
  valor_terreno_mercado: {
    nombre: "Valor de terreno (mercado)",
    unidad: "US$/m²",
    fuente: "Hacienda (ONT)",
    detalle: "Mediana de referencias de valor de terreno del ONT. Histórico real pero discontinuo: solo 2007-2009 y 2015-2022. No está ajustado por calidad, así que no debe leerse como una serie de precios.",
  },
  plusvalia_anual: {
    nombre: "Plusvalía (cambio anual)",
    unidad: "%/año",
    fuente: "Hacienda (ONT)",
    detalle: "Cuánto subió por año el valor del terreno entre el levantamiento viejo del ONT y el nuevo. El ONT no mide el país entero cada año: levanta cantón por cantón en fechas distintas, así que cada zona tiene su propio par de años (de 2007-2009 a 2015-2022) y por eso todo se expresa por año, que es lo único comparable entre zonas. Es cambio nominal en dólares: parte de ese porcentaje es inflación del propio dólar, no plusvalía. Ojo con el punto de partida: las zonas que más suben en porcentaje casi siempre son las que arrancaron más baratas — véalo junto a \"Valor de terreno al inicio\".",
  },
  plusvalia_relativa: {
    nombre: "Plusvalía relativa al país",
    unidad: "pp/año",
    fuente: "Hacienda (ONT)",
    detalle: "Puntos porcentuales por año por encima (positivo) o por debajo (negativo) de la mediana nacional en el mismo ejercicio. Responde algo distinto al indicador anterior: no \"cuánto subió\", sino \"cuánto subió de más\". Separa la zona que subió porque todo el país subió, de la que de verdad se valorizó.",
  },
  valor_terreno_base: {
    nombre: "Valor de terreno al inicio",
    unidad: "US$/m²",
    fuente: "Hacienda (ONT)",
    detalle: "El valor con el que arranca el cálculo de plusvalía (levantamiento viejo del ONT, 2007-2009 según el cantón). Sirve para leer bien el porcentaje: un terreno que pasa de $1 a $8/m² sube muchísimo en porcentaje y sigue siendo barato.",
  },
  valor_terreno_ont_vigente: {
    nombre: "Valor de terreno (ONT, vigente)",
    unidad: "₡/m²",
    fuente: "Hacienda (ONT)",
    detalle: "Mediana de ₡/m² de las zonas homogéneas vigentes de Hacienda. A diferencia de \"Valor de terreno (mercado)\" (que viene de muestras puntuales históricas en dólares, congeladas en 2022), este indicador lo construye OBSERVA mes a mes: un robot propio revisa la plataforma del ONT y guarda un periodo nuevo solo cuando detecta un cambio real en algún cantón o distrito, nunca cada mes porque sí. Empieza con un solo periodo (el mes en que arrancó este seguimiento) y va densificándose con el tiempo — no se rellena ni se completa hacia atrás.",
  },
  poblacion_adscrita: {
    nombre: "Población adscrita",
    unidad: "personas",
    fuente: "CCSS",
    detalle: "Población adscrita a EBAIS (el área de cobertura de cada ATAP), según el Dashboard de Población Adscrita de la CCSS. Es una proyección 2019-2050, no un conteo censal: los años antes de hoy también son estimaciones del modelo, no un dato observado. A nivel de cantón es la suma de sus distritos.",
  },
  indice_precios_edificios: {
    nombre: "Índice de precios: edificios (nacional)",
    unidad: "índice",
    fuente: "INEC (nacional)",
    detalle: "Índice de Precios de Edificios del INEC (boletín mensual IPCONS). Es un dato NACIONAL único — el INEC no lo desglosa por cantón ni distrito — por eso el mapa se pinta de un solo color: lo que varía aquí es el tiempo, no el territorio. Útil para ver la tendencia del costo de construir en el historial de cualquier zona.",
  },
  indice_precios_vivienda_interes_social: {
    nombre: "Índice de precios: vivienda de interés social (nacional)",
    unidad: "índice",
    fuente: "INEC (nacional)",
    detalle: "Índice de Precios de Viviendas de Interés Social del INEC (boletín mensual IPCONS). Es un dato NACIONAL único — el INEC no lo desglosa por cantón ni distrito — por eso el mapa se pinta de un solo color: lo que varía aquí es el tiempo, no el territorio.",
  },
  deficit_habitacional: {
    nombre: "Déficit habitacional",
    unidad: "viviendas",
    fuente: "MIVAH (Censo 2011)",
    detalle: "Déficit habitacional total: cuantitativo (faltan viviendas) más cualitativo (las que hay, pero en mal estado o con hacinamiento). Censo 2011 (MIVAH/INEC) — es una sola foto, no una serie: no existe otro censo con este desglose por distrito.",
  },
  peso_deficit_habitacional: {
    nombre: "Peso del déficit habitacional",
    unidad: "%",
    fuente: "MIVAH (Censo 2011)",
    detalle: "Déficit habitacional como porcentaje del total de hogares de la zona. Censo 2011 (MIVAH/INEC).",
  },
  deficit_cuantitativo: {
    nombre: "Déficit cuantitativo",
    unidad: "viviendas",
    fuente: "MIVAH (Censo 2011)",
    detalle: "Viviendas que faltan (hogares sin una vivienda propia o en viviendas no recuperables). Censo 2011 (MIVAH/INEC).",
  },
  deficit_cualitativo: {
    nombre: "Déficit cualitativo",
    unidad: "viviendas",
    fuente: "MIVAH (Censo 2011)",
    detalle: "Viviendas que existen pero no cumplen condiciones mínimas: mal estado físico o hacinamiento. Censo 2011 (MIVAH/INEC).",
  },
  viviendas_mal_estado: {
    nombre: "Viviendas en mal estado",
    unidad: "viviendas",
    fuente: "MIVAH (Censo 2011)",
    detalle: "Viviendas en mal estado físico (parte del déficit cualitativo). Censo 2011 (MIVAH/INEC).",
  },
  viviendas_regular_con_hacinamiento: {
    nombre: "Viviendas regulares con hacinamiento",
    unidad: "viviendas",
    fuente: "MIVAH (Censo 2011)",
    detalle: "Viviendas en estado físico regular, con hacinamiento (parte del déficit cualitativo). Censo 2011 (MIVAH/INEC).",
  },
  viviendas_buen_estado_con_hacinamiento: {
    nombre: "Viviendas en buen estado con hacinamiento",
    unidad: "viviendas",
    fuente: "MIVAH (Censo 2011)",
    detalle: "Viviendas en buen estado físico, pero con hacinamiento (parte del déficit cualitativo: tener buena casa no quita el hacinamiento). Censo 2011 (MIVAH/INEC).",
  },
  total_viviendas_ocupadas: {
    nombre: "Total de viviendas ocupadas",
    unidad: "viviendas",
    fuente: "MIVAH (Censo 2011)",
    detalle: "Total de viviendas individuales ocupadas. Censo 2011 (MIVAH/INEC).",
  },
  total_hogares: {
    nombre: "Total de hogares",
    unidad: "hogares",
    fuente: "MIVAH (Censo 2011)",
    detalle: "Total de hogares (un hogar puede compartir vivienda con otro). Censo 2011 (MIVAH/INEC).",
  },
};

// Dos resoluciones de geometría por nivel. OBSERVA es un mapa coroplético de país
// completo, no una herramienta catastral: no necesita el trazo preciso del IGN
// 1:5.000 (geoFino, el mismo que usa atlas/app.js) salvo cuando el usuario hace zoom
// a una zona puntual. "liviano" es ese mismo trazo simplificado con mapshaper
// (-simplify dp, topología compartida para que los límites entre zonas sigan
// calzando) — 84 cantones y 494 distritos idénticos, solo con menos vértices.
// La carga inicial siempre usa "liviano" (cantones: 2,0 MB → 300 kB; distritos:
// 4,3 MB → 685 kB); geoFino se trae una sola vez, bajo demanda, al cruzar
// UMBRAL_ZOOM_FINO (ver más abajo).
const NIVELES = {
  canton: {
    datos: "datos/indicador_zona.json",
    geoLiviano: "https://planoexactocr.com/data/cantones_liviano.geojson",
    geoFino: "https://planoexactocr.com/data/cantones.geojson",
    nombre: (p) => p.k,
  },
  distrito: {
    datos: "datos/indicador_distrito.json",
    geoLiviano: "https://planoexactocr.com/data/distritos_liviano.geojson",
    geoFino: "https://planoexactocr.com/data/distritos.geojson",
    nombre: (p) => `${p.d}, ${p.k}`,
  },
};
const UMBRAL_ZOOM_FINO = 11; // vista inicial es zoom 8 (país completo); 11 ya es escala de cantón/distrito individual

// Escala de intensidad: se arma con el acento de la app (--a-l de familia.css), de casi papel a casi tinta.
function hexARgb(h) { h = h.replace("#", ""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); }
function mezcla(a, b, t) { // t = parte de a
  const A = hexARgb(a), B = hexARgb(b);
  return "#" + A.map((v, i) => Math.round(v * t + B[i] * (1 - t)).toString(16).padStart(2, "0")).join("");
}
function leerToken(nombre, defecto) {
  return getComputedStyle(document.documentElement).getPropertyValue(nombre).trim() || defecto;
}
const ACENTO = leerToken("--a-l", "#8177C9");
const ESCALA = [
  mezcla(ACENTO, "#FFFFFF", 0.25),
  mezcla(ACENTO, "#FFFFFF", 0.45),
  mezcla(ACENTO, "#FFFFFF", 0.75),
  ACENTO,
  mezcla(ACENTO, "#0B1210", 0.62),
];

// Hay indicadores donde el cero significa algo y lo que importa es de qué lado
// cae cada zona, no solo cuánto. La escala de intensidad de arriba no sirve
// para esos: pinta -8 y +2 con tonos del mismo color y hay que ir a la leyenda
// para saber cuál es cuál. Estos llevan dos rampas opuestas con el corte en
// cero — terracota del lado negativo (el contrapunto cálido de familia.css,
// así que no se inventa color nuevo) y el acento del positivo.
const TERRA = leerToken("--terra", "#C8553D");
const ESCALA_DIVERGENTE = [
  mezcla(TERRA, "#0B1210", 0.68),
  TERRA,
  mezcla(TERRA, "#FFFFFF", 0.38),
  mezcla(ACENTO, "#FFFFFF", 0.38),
  ACENTO,
  mezcla(ACENTO, "#0B1210", 0.68),
];
const INDICADORES_DIVERGENTES = new Set([
  "plusvalia_relativa",  // + = se valorizó más que el país; - = menos
  "fuga_constructiva",   // + = más trámite que obra reportada; - = al revés
]);

function escalaDe(indicador) {
  return INDICADORES_DIVERGENTES.has(indicador) ? ESCALA_DIVERGENTE : ESCALA;
}

// Cortes por cuantiles, no por fracción del máximo. La construcción está muy
// concentrada: a nivel de distrito, unos pocos (Liberia, Osa) tienen valores
// enormes y una escala lineal los pinta oscuros y deja los otros 490 del mismo
// tono pálido, como si no pasara nada en ellos. Con cuantiles cada clase lleva
// más o menos la misma cantidad de zonas y el mapa vuelve a distinguir.
function cortesPorCuantil(valores) {
  const ord = valores.filter((v) => typeof v === "number").sort((a, b) => a - b);
  if (!ord.length) return [];
  const cortes = [];
  for (let i = 1; i < ESCALA.length; i++) {
    cortes.push(ord[Math.floor((i / ESCALA.length) * (ord.length - 1))]);
  }
  return cortes;
}

// Cortes simétricos alrededor de cero, para los indicadores divergentes. Los
// cuantiles se sacan del valor absoluto, así que las clases quedan espejadas y
// el signo nunca depende de dónde cayó el reparto.
function cortesSimetricos(valores) {
  const abs = valores.filter((v) => typeof v === "number").map(Math.abs).sort((a, b) => a - b);
  if (!abs.length) return [];
  const q = (p) => abs[Math.floor(p * (abs.length - 1))];
  const cerca = q(0.4), lejos = q(0.78);
  return [-lejos, -cerca, 0, cerca, lejos];
}

function cortesDe(indicador, valores) {
  return INDICADORES_DIVERGENTES.has(indicador)
    ? cortesSimetricos(valores)
    : cortesPorCuantil(valores);
}

function colorPara(valor, cortes, escala = ESCALA) {
  if (valor === null || valor === undefined) return leerToken("--sin-datos", "#eeeeee");
  let i = 0;
  while (i < cortes.length && valor >= cortes[i]) i++;
  return escala[Math.min(i, escala.length - 1)];
}

function formatoValor(valor, indicador) {
  if (valor === null || valor === undefined) return "sin dato";
  const unidad = ETIQUETAS[indicador]?.unidad ?? "";
  return `${valor.toLocaleString("es-CR")} ${unidad}`;
}

// El JSON viene en formato compacto: cada fila es un arreglo y las columnas
// indicador, periodo y fuente son índices a los catálogos del propio archivo.
// Ver scripts/build_indicador_zona.py.
function decodificar(d) {
  // Las posiciones se leen del propio archivo, no se asumen.
  const col = Object.fromEntries(d.columnas.map((nombre, i) => [nombre, i]));
  const cI = col.indicador, cZ = col.codigo_zona, cP = col.periodo;
  const cV = col.valor, cC = col.cobertura, cF = col.fuente;
  const porZona = {};          // codigo -> indicador -> periodo -> {valor, cobertura, fuente}
  const periodos = {};         // indicador -> Set(periodo)
  const cobertura = {};        // indicador -> periodo -> cuántas zonas tienen dato

  for (const f of d.filas) {
    const indicador = d.claves_indicador[f[cI]];
    const codigo = f[cZ];
    const periodo = d.periodos[f[cP]];
    porZona[codigo] ??= {};
    porZona[codigo][indicador] ??= {};
    porZona[codigo][indicador][periodo] = {
      valor: f[cV], cobertura: f[cC], fuente: d.textos_fuente[f[cF]],
    };
    periodos[indicador] ??= new Set();
    periodos[indicador].add(periodo);
    cobertura[indicador] ??= {};
    cobertura[indicador][periodo] = (cobertura[indicador][periodo] ?? 0) + 1;
  }
  for (const k of Object.keys(periodos)) periodos[k] = [...periodos[k]].sort();
  return { porZona, periodos, cobertura, fechaCaptura: d.fecha_captura, indicadores: d.indicadores };
}

async function cargar() {
  const mapa = L.map("mapa", { zoomControl: true }).setView([9.7, -84.1], 8);
  L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    { attribution: "© Esri", maxZoom: 16, maxNativeZoom: 16 }
  ).addTo(mapa);

  const cache = {};
  async function nivelDatos(nivel) {
    if (!cache[nivel]) {
      const cfg = NIVELES[nivel];
      const [geoLiviano, crudo] = await Promise.all([
        fetch(cfg.geoLiviano).then((r) => r.json()),
        fetch(cfg.datos).then((r) => r.json()),
      ]);
      // geoLiviano: se queda fija, siempre disponible para volver a ella.
      // geo: la geometría activa para dibujar (arranca en liviano).
      // geoFino: null hasta que cambiarResolucion() la trae (una sola vez por nivel).
      cache[nivel] = { geo: geoLiviano, geoLiviano, geoFino: null, geoFinoPidiendo: false, ...decodificar(crudo), nombre: cfg.nombre };
    }
    return cache[nivel];
  }

  // Trae (una sola vez por nivel) la geometría fina del IGN y, si el nivel sigue
  // siendo el activo cuando llega, redibuja con ella. Vuelve a la liviana si el
  // usuario hace zoom-out otra vez, sin volver a pedirla (ambas quedan en caché).
  async function cambiarResolucion(nivel, fino) {
    const c = cache[nivel];
    if (!c) return;
    if (fino) {
      if (c.geoFino) {
        c.geo = c.geoFino;
      } else if (!c.geoFinoPidiendo) {
        c.geoFinoPidiendo = true; // evita pedir el archivo dos veces si el zoom oscila mientras carga
        try {
          c.geoFino = await fetch(NIVELES[nivel].geoFino).then((r) => r.json());
          c.geo = c.geoFino;
        } finally {
          c.geoFinoPidiendo = false;
        }
      } else {
        return; // ya hay una petición en curso; cuando llegue, geo quedará en fino igual
      }
    } else {
      c.geo = c.geoLiviano;
    }
    if (nivel === nivelActivo) dibujar();
  }

  let nivelActivo = "canton";
  let indicadorActivo = "intencion_construccion";
  let periodoActivo;
  let capa;
  let actual = await nivelDatos("canton");

  // Cambia de geometría liviana a fina (o viceversa) solo al cruzar el umbral, no en
  // cada pixel de zoom — mapa.getZoom() es un entero, así que esto ya corre poco.
  let finoActivo = false;
  function revisarResolucion() {
    const quiereFino = mapa.getZoom() >= UMBRAL_ZOOM_FINO;
    if (quiereFino === finoActivo) return;
    finoActivo = quiereFino;
    cambiarResolucion(nivelActivo, quiereFino);
  }
  mapa.on("zoomend", revisarResolucion);

  // Periodo por defecto: el de mejor cobertura, no el más reciente. En
  // valor_terreno_mercado el último año (2022) tiene menos zonas con dato que años
  // anteriores, y abrir ahí sería lo menos informativo. Con empate gana el más reciente.
  function periodoPorDefecto(indicador) {
    const cob = actual.cobertura[indicador] ?? {};
    const ps = actual.periodos[indicador] ?? [];
    const anioActual = new Date().getFullYear();
    return ps.reduce((mejor, p) => {
      const cp = cob[p] ?? -1, cm = cob[mejor] ?? -1;
      if (cp !== cm) return cp > cm ? p : mejor;
      // Empate en cobertura (p. ej. una serie proyectada donde todos los años
      // tienen dato en todas las zonas, como poblacion_adscrita): no abrir
      // automáticamente en el año más lejano, sino en el más cercano a hoy.
      const dp = Math.abs(parseInt(p, 10) - anioActual);
      const dm = Math.abs(parseInt(mejor, 10) - anioActual);
      return dp <= dm ? p : mejor;
    }, ps[0]);
  }

  function valoresActivos() {
    const vs = [];
    for (const porInd of Object.values(actual.porZona)) {
      const v = porInd[indicadorActivo]?.[periodoActivo]?.valor;
      if (typeof v === "number") vs.push(v);
    }
    return vs;
  }

  function filaDe(feature) {
    return actual.porZona[feature.properties.c]?.[indicadorActivo]?.[periodoActivo];
  }

  // La leyenda muestra los cortes reales de cada clase, no un "baja/alta" genérico:
  // como los cortes son cuantiles del periodo que se está viendo, cambian al cambiar
  // de indicador o de año, y sin los números no se sabría qué significa cada tono.
  const leyenda = L.control({ position: "bottomleft" });
  leyenda.onAdd = () => { leyenda._div = L.DomUtil.create("div", "leyenda"); return leyenda._div; };

  function corto(v) {
    if (Math.abs(v) >= 1e6) return (v / 1e6).toLocaleString("es-CR", { maximumFractionDigits: 1 }) + " M";
    if (Math.abs(v) >= 1000) return Math.round(v / 1000).toLocaleString("es-CR") + " mil";
    return v.toLocaleString("es-CR", { maximumFractionDigits: 2 });
  }

  function actualizarLeyenda(cortes) {
    if (!leyenda._div) return;
    const unidad = ETIQUETAS[indicadorActivo]?.unidad ?? "";
    const filas = escalaDe(indicadorActivo).map((color, i) => {
      const desde = i === 0 ? null : cortes[i - 1];
      const hasta = cortes[i];
      let txt;
      if (desde === null) txt = `menos de ${corto(hasta)}`;
      else if (hasta === undefined) txt = `${corto(desde)} o más`;
      else txt = `${corto(desde)} a ${corto(hasta)}`;
      return `<div><span class="cuadro" style="background:${color}"></span>${txt}</div>`;
    });
    leyenda._div.innerHTML = `<strong>${unidad}</strong>${filas.join("")}
      <div><span class="cuadro" style="background:var(--sin-datos)"></span>sin dato</div>`;
  }

  const NOMBRE_NIVEL = { canton: "cantones", distrito: "distritos" };

  // Cuántas zonas tienen dato en el periodo activo. Indicadores como valor_terreno_mercado
  // son un histórico real pero discontinuo (el ONT releva cantón por cantón, en fechas
  // propias de cada uno, no el país entero cada año): un año con pocas zonas coloreadas
  // no es un hueco del pipeline, es lo que de verdad pasó ese año. Se oculta cuando la
  // cobertura ya es completa, para no repetir "84 de 84" en los indicadores sin huecos.
  function actualizarCobertura() {
    const el = document.getElementById("cobertura-indicador");
    if (!el) return;
    const total = actual.geo.features?.length ?? 0;
    const n = actual.cobertura[indicadorActivo]?.[periodoActivo] ?? 0;
    if (!periodoActivo || total === 0 || n >= total) { el.hidden = true; return; }
    el.hidden = false;
    const nivel = NOMBRE_NIVEL[nivelActivo] ?? "zonas";
    el.textContent = `${n} de ${total} ${nivel} con dato en ${periodoActivo}`;
  }

  function dibujar() {
    const cortes = cortesDe(indicadorActivo, valoresActivos());
    const escala = escalaDe(indicadorActivo);
    actualizarLeyenda(cortes);
    actualizarCobertura();
    if (capa) mapa.removeLayer(capa);
    const pesoBase = nivelActivo === "distrito" ? 0.5 : 1;
    capa = L.geoJSON(actual.geo, {
      style: (feature) => ({
        className: "zona",
        fillColor: colorPara(filaDe(feature)?.valor, cortes, escala),
        weight: pesoBase,
        color: "#FCFBF8", // borde claro fijo: la base Esri es clara también en modo oscuro
        fillOpacity: 0.85,
      }),
      onEachFeature: (feature, layer) => {
        layer.on("click", () => abrirFicha(feature));
        layer.on("mouseover", () => layer.setStyle({ weight: pesoBase + 1.5 }));
        layer.on("mouseout", () => layer.setStyle({ weight: pesoBase }));
      },
    }).addTo(mapa);
    if (codigoAbierto != null) pintarFicha(); // refleja el nuevo indicador/periodo si la ficha está abierta
    if (compararAbierto) pintarComparar();
  }

  // ---------- ficha de detalle ----------
  const panel = document.getElementById("ficha");
  let codigoAbierto = null;
  let nombreAbierto = "";

  // Serie de TODOS los periodos del indicador para una zona, en orden -- con dato o sin
  // él. Es lo que alimenta el historial: deja ver dónde cae el periodo activo frente al
  // resto, y también dónde hay huecos (un periodo sin dato se pinta gris, nunca se oculta
  // ni se lee como cero).
  function construirHistorial(codigo, indicador) {
    const porPeriodo = actual.porZona[codigo]?.[indicador] ?? {};
    const periodos = actual.periodos[indicador] ?? [];
    return periodos.map((p) => ({ periodo: p, valor: porPeriodo[p]?.valor }));
  }

  // Gráfico de barras en SVG, sin librerías: una barra por periodo, con línea base en
  // cero (hay indicadores como fuga_constructiva que pueden ser negativos), la barra
  // del periodo activo resaltada en el color de acento de la familia, y una barra gris
  // chata para los periodos sin dato (nunca se dibujan como si fueran cero). Cada
  // columna es clicable: ver irAPeriodo más abajo.
  function graficoHistorial(serie, indicador) {
    if (serie.length < 2) return "";
    const unidad = ETIQUETAS[indicador]?.unidad ?? "";
    const W = 300, H = 120, padT = 10, padB = 18;
    const valores = serie.map((d) => d.valor).filter((v) => typeof v === "number");
    const max = Math.max(...valores, 0);
    const min = Math.min(...valores, 0);
    const rango = (max - min) || 1;
    const esc = (v) => H - padB - ((v - min) / rango) * (H - padT - padB);
    const y0 = esc(0);
    const paso = W / serie.length;
    const anchoBarra = Math.max(paso * 0.55, 3);
    // Con series largas (p. ej. 2019-2050, 32 periodos) una etiqueta por barra se
    // encima con la vecina; se muestra solo 1 de cada `salto`, más el periodo activo
    // aunque no le toque turno, para que siempre se vea cuál año está seleccionado.
    const salto = Math.max(1, Math.ceil(serie.length / 10));
    // Cada periodo es una <g> con su barra, su etiqueta y, encima de ambas, un rect
    // invisible que cubre toda la columna (no solo la barra angosta): es lo que de
    // verdad recibe el clic, para poder saltar a ese año desde el historial sin tener
    // que acertarle a una franja de pocos píxeles.
    const columnas = serie.map((d, i) => {
      const xCol = i * paso;
      const x = xCol + (paso - anchoBarra) / 2;
      const activa = d.periodo === periodoActivo;
      let barra;
      if (typeof d.valor !== "number") {
        // sin dato: barra chata gris apoyada en la base, no un valor inventado
        const altoVacio = 4;
        barra = `<rect x="${x.toFixed(1)}" y="${(y0 - altoVacio).toFixed(1)}" width="${anchoBarra.toFixed(1)}" height="${altoVacio}" rx="2"`
          + ` fill="var(--sin-datos)" opacity="${activa ? 1 : 0.7}"/>`;
      } else {
        const yVal = esc(d.valor);
        const y = Math.min(yVal, y0);
        const alto = Math.max(Math.abs(yVal - y0), 1.5);
        const color = activa ? "var(--accent)" : "var(--line)";
        barra = `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${anchoBarra.toFixed(1)}" height="${alto.toFixed(1)}" rx="2" fill="${color}"/>`;
      }
      const mostrarEtiqueta = i % salto === 0 || activa;
      // Etiqueta corta: solo el primer "token" (el año), para que periodos largos como
      // "2026 (parcial, ene-oct)" no se encimen con el vecino. El periodo completo va
      // en el título de la columna (abajo) y arriba, en el valor grande de la ficha.
      const corta = String(d.periodo).split(" ")[0];
      const etiqueta = mostrarEtiqueta
        ? `<text x="${(xCol + paso / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle" font-size="9"`
          + ` fill="${activa ? "var(--ink)" : "var(--muted)"}" font-weight="${activa ? 700 : 400}">${corta}</text>`
        : "";
      const titulo = typeof d.valor === "number"
        ? `${d.periodo}: ${d.valor.toLocaleString("es-CR")} ${unidad}`
        : `${d.periodo}: sin dato`;
      const hit = `<rect class="fhist-hit" data-periodo="${d.periodo}" x="${xCol.toFixed(1)}" y="0"`
        + ` width="${paso.toFixed(1)}" height="${H}" fill="transparent"><title>Ver ${titulo}</title></rect>`;
      return `<g class="fhist-col${activa ? " activa" : ""}">${barra}${etiqueta}${hit}</g>`;
    }).join("");
    const linea0 = min < 0 && max > 0
      ? `<line x1="0" y1="${y0.toFixed(1)}" x2="${W}" y2="${y0.toFixed(1)}" stroke="var(--line)" stroke-width="1"/>`
      : "";
    return `<svg class="fhist-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${linea0}${columnas}</svg>`;
  }

  // Clic en una columna del historial (ficha o comparador): salta el mapa — y el resto
  // de fichas abiertas — a ese periodo, en vez de obligar a ir hasta el selector de
  // arriba. "periodoActivo" es una sola variable global, así que un clic en cualquiera
  // de los historiales (ficha, columna A o B del comparador) mueve a todos por igual.
  function irAPeriodo(periodo) {
    const ps = actual.periodos[indicadorActivo] ?? [];
    if (!ps.includes(periodo) || periodo === periodoActivo) return;
    detenerReproduccion(); // el usuario tomó el control manualmente
    periodoActivo = periodo;
    document.getElementById("periodo").value = periodoActivo;
    dibujar();
    if (codigoAbierto != null) pintarFicha();
    if (compararAbierto) pintarComparar();
  }

  // Contenido compartido (valor del periodo activo + historial) entre la ficha de una
  // sola zona y cada columna del comparador: una sola fuente de verdad para el bloque.
  function contenidoValorHistorial(codigo) {
    const fila = actual.porZona[codigo]?.[indicadorActivo]?.[periodoActivo];
    const etiqueta = ETIQUETAS[indicadorActivo];
    const serie = construirHistorial(codigo, indicadorActivo);
    const grafico = graficoHistorial(serie, indicadorActivo);
    return (fila
      ? `<div class="fvalor"><span class="big">${formatoValor(fila.valor, indicadorActivo)}</span>`
        + `<span class="periodo">${periodoActivo}</span></div>`
        + `<div class="ffuente">${fila.fuente}${actual.fechaCaptura ? " · capturado " + actual.fechaCaptura : ""}</div>`
      : `<div class="fvalor sin-datos">${etiqueta.nombre}${periodoActivo ? ` (${periodoActivo})` : ""}: sin dato</div>`)
      + (serie.length >= 2 ? `<div class="fhist"><h3>Historial</h3>${grafico}</div>` : "");
  }

  function pintarFicha() {
    if (codigoAbierto == null) return;
    const etiqueta = ETIQUETAS[indicadorActivo];
    panel.innerHTML = `
      <div class="fhead">
        <div class="ftitle"><h2>${nombreAbierto}</h2><div class="where">${etiqueta.nombre}</div></div>
        <button type="button" class="x" id="fx" aria-label="Cerrar">✕</button>
      </div>
      <div class="fbody">${contenidoValorHistorial(codigoAbierto)}</div>`;
  }

  function abrirFicha(feature) {
    if (compararAbierto) cerrarComparar(); // los dos paneles ocupan el mismo lugar
    codigoAbierto = feature.properties.c;
    nombreAbierto = actual.nombre(feature.properties);
    pintarFicha();
    panel.classList.add("abierta");
    panel.setAttribute("aria-hidden", "false");
  }

  function cerrarFicha() {
    panel.classList.remove("abierta");
    panel.setAttribute("aria-hidden", "true");
    codigoAbierto = null;
  }

  panel.addEventListener("click", (e) => {
    if (e.target.closest("#fx")) { cerrarFicha(); return; }
    const hit = e.target.closest(".fhist-hit");
    if (hit) irAPeriodo(hit.dataset.periodo);
  });

  // ---------- comparar dos zonas ----------
  const panelComparar = document.getElementById("comparar");
  const selA = document.getElementById("czona-a");
  const selB = document.getElementById("czona-b");
  const cwhere = document.getElementById("cwhere");
  const ccontA = document.getElementById("ccontenido-a");
  const ccontB = document.getElementById("ccontenido-b");
  let compararAbierto = false;
  let zonaA = null, zonaB = null;

  // Lista de zonas del nivel activo, ordenada alfabéticamente, para los dos <select>.
  // Se reconstruye al abrir el comparador o al cambiar de nivel (cantón <-> distrito
  // usan espacios de código distintos, así que una selección vieja ya no vale).
  function repoblarComparador() {
    const opciones = (actual.geo.features ?? [])
      .map((f) => ({ codigo: f.properties.c, nombre: actual.nombre(f.properties) }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    const html = `<option value="">Elegir una zona…</option>`
      + opciones.map((o) => `<option value="${o.codigo}">${o.nombre}</option>`).join("");
    selA.innerHTML = html;
    selB.innerHTML = html;
    zonaA = zonaB = null;
    ccontA.innerHTML = "";
    ccontB.innerHTML = "";
  }

  function pintarComparar() {
    cwhere.textContent = `${ETIQUETAS[indicadorActivo].nombre} · ${periodoActivo ?? "sin periodo"}`;
    ccontA.innerHTML = zonaA != null ? contenidoValorHistorial(zonaA) : "";
    ccontB.innerHTML = zonaB != null ? contenidoValorHistorial(zonaB) : "";
  }

  function abrirComparar() {
    cerrarFicha(); // los dos paneles ocupan el mismo lugar
    compararAbierto = true;
    pintarComparar();
    panelComparar.classList.add("abierta");
    panelComparar.setAttribute("aria-hidden", "false");
  }

  function cerrarComparar() {
    compararAbierto = false;
    panelComparar.classList.remove("abierta");
    panelComparar.setAttribute("aria-hidden", "true");
  }

  document.getElementById("abrir-comparar").addEventListener("click", () => {
    if (compararAbierto) cerrarComparar(); else abrirComparar();
  });
  panelComparar.addEventListener("click", (e) => {
    if (e.target.closest("#cx")) { cerrarComparar(); return; }
    const hit = e.target.closest(".fhist-hit");
    if (hit) irAPeriodo(hit.dataset.periodo);
  });
  selA.addEventListener("change", () => { zonaA = selA.value || null; pintarComparar(); });
  selB.addEventListener("change", () => { zonaB = selB.value || null; pintarComparar(); });

  function repoblarIndicadores() {
    const sel = document.getElementById("indicador");
    const porFuente = new Map(FUENTES_GRUPO.map((f) => [f, []]));
    for (const [clave, e] of Object.entries(ETIQUETAS)) {
      if (!porFuente.has(e.fuente)) porFuente.set(e.fuente, []); // fuente nueva, no listada arriba: igual se muestra
      porFuente.get(e.fuente).push([clave, e]);
    }
    sel.innerHTML = [...porFuente.entries()].filter(([, items]) => items.length).map(([fuente, items]) => {
      const opciones = items.map(([clave, e]) => {
        const hay = (actual.periodos[clave] ?? []).length > 0;
        return `<option value="${clave}"${hay ? "" : " disabled"}>${e.nombre}${hay ? "" : " — sin datos"}</option>`;
      }).join("");
      return `<optgroup label="${fuente}">${opciones}</optgroup>`;
    }).join("");
    if (!(actual.periodos[indicadorActivo] ?? []).length) {
      indicadorActivo = Object.keys(ETIQUETAS).find((k) => (actual.periodos[k] ?? []).length) ?? indicadorActivo;
    }
    sel.value = indicadorActivo;
    document.getElementById("detalle-indicador").textContent = ETIQUETAS[indicadorActivo].detalle;
  }

  // ---------- reproducir periodos (visor dinámico) ----------
  // Recorre, uno a uno y en loop, todos los periodos disponibles del indicador activo,
  // repintando el mapa (y la ficha/comparador si están abiertos) en cada paso — para ver
  // de un vistazo cómo se ha movido ese rubro a través del tiempo, sin dar clic periodo
  // por periodo.
  const botonReproducir = document.getElementById("reproducir");
  let temporizadorReproduccion = null;

  function detenerReproduccion() {
    if (temporizadorReproduccion) { clearInterval(temporizadorReproduccion); temporizadorReproduccion = null; }
    botonReproducir.setAttribute("aria-pressed", "false");
    botonReproducir.textContent = "▶";
  }

  function alternarReproduccion() {
    if (temporizadorReproduccion) { detenerReproduccion(); return; }
    const ps = actual.periodos[indicadorActivo] ?? [];
    if (ps.length <= 1) return;
    botonReproducir.setAttribute("aria-pressed", "true");
    botonReproducir.textContent = "⏸";
    temporizadorReproduccion = setInterval(() => {
      const lista = actual.periodos[indicadorActivo] ?? [];
      const i = lista.indexOf(periodoActivo);
      periodoActivo = lista[(i + 1) % lista.length] ?? lista[0];
      document.getElementById("periodo").value = periodoActivo; // no dispara "change": no corta el loop
      dibujar();
    }, 1100);
  }

  botonReproducir.addEventListener("click", alternarReproduccion);

  function repoblarPeriodos() {
    const sel = document.getElementById("periodo");
    const ps = actual.periodos[indicadorActivo] ?? [];
    sel.innerHTML = ps.map((p) => `<option value="${p}">${p}</option>`).join("");
    periodoActivo = periodoPorDefecto(indicadorActivo);
    sel.value = periodoActivo ?? "";
    sel.disabled = ps.length <= 1;
    detenerReproduccion();
    botonReproducir.disabled = ps.length <= 1;
  }

  function refrescar() {
    repoblarIndicadores();
    repoblarPeriodos();
    repoblarComparador();
    dibujar();
  }

  leyenda.addTo(mapa); // antes del primer dibujo: si no, la leyenda nace vacía
  refrescar();

  document.getElementById("nivel").addEventListener("change", async (e) => {
    const sel = e.target;
    sel.disabled = true;
    try {
      nivelActivo = sel.value;
      cerrarFicha();
      cerrarComparar();
      actual = await nivelDatos(nivelActivo);
      if (finoActivo) await cambiarResolucion(nivelActivo, true); // ya se había cruzado el umbral: traer la fina de este nivel también
      refrescar();
    } finally {
      sel.disabled = false;
    }
  });

  document.getElementById("indicador").addEventListener("change", (e) => {
    indicadorActivo = e.target.value;
    document.getElementById("detalle-indicador").textContent = ETIQUETAS[indicadorActivo].detalle;
    repoblarPeriodos();
    dibujar();
  });

  document.getElementById("periodo").addEventListener("change", (e) => {
    detenerReproduccion(); // el usuario tomó el control manualmente
    periodoActivo = e.target.value;
    dibujar();
  });
}

cargar().catch((err) => {
  document.getElementById("mapa").innerHTML =
    `<p style="padding:24px">No se pudo cargar el mapa: ${err.message}</p>`;
});
