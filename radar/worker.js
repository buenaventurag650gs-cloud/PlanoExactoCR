// RADAR (by PlanoExacto) — programa de adquisiciones y presupuesto municipal.
// Acceso por correo, sin contraseña: quien quiere entrar escribe su correo y recibe un
// enlace de un solo uso. La cuenta queda pendiente hasta que el admin la active desde
// planoexactocr.com/admin. Toda la lógica (tabla radar_usuarios, enlaces, sesiones y
// pantallas) vive en ../app-acceso.js, compartida con las demás apps de la familia y
// leída por el mismo D1 (binding DB) que usa el admin de PlanoExactoCR.
import { initDB, manejarAcceso, exigirCuenta } from "../app-acceso.js";

const CFG = {
  app: "radar",
  cookie: "rdr_u",
  marca: "RADAR",
  etiqueta: "RADAR",
  acento: "anil",
  icono: "correo-icono-radar.png",
  sub: "Qué va a comprar cada municipalidad, meses antes de que lo licite.",
};

export default {
  async fetch(request, env) {
    if (!env.DB) return new Response("Falta la base de datos (D1).", { status: 503 });
    await initDB(env, CFG.app);

    const resp = await manejarAcceso(request, env, CFG);
    if (resp) return resp;

    const { us, redir } = await exigirCuenta(request, env, CFG);
    if (!us) return redir;

    const activo = await env.ASSETS.fetch(request);

    // El navegador se quedaba con el JS viejo después de un despliegue: se corregía
    // algo, entraba el build, y la pantalla seguía mostrando lo de antes. Con
    // "no-cache" el navegador igual guarda el archivo, pero pregunta al servidor si
    // cambió antes de usarlo; si no cambió responde 304 y no se baja de nuevo. Así
    // nunca se ve una versión vieja y no se pierde el ahorro del caché.
    const ruta = new URL(request.url).pathname;
    if (/\.(js|css|json)$/.test(ruta)) {
      const copia = new Response(activo.body, activo);
      copia.headers.set("Cache-Control", "no-cache");
      return copia;
    }
    return activo;
  },
};
