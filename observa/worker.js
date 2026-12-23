// OBSERVA (by PlanoExacto) — observatorio de actividad y costo de construcción por cantón.
// Acceso por correo, sin contraseña: quien quiere entrar escribe su correo y recibe un
// enlace de un solo uso. La cuenta queda pendiente hasta que el admin la active desde
// planoexactocr.com/admin. Toda la lógica (tabla observa_usuarios, enlaces, sesiones y
// pantallas) vive en ../app-acceso.js, compartida con las demás apps de la familia y
// leída por el mismo D1 (binding DB) que usa el admin de PlanoExactoCR.
import { initDB, manejarAcceso, exigirCuenta } from "../app-acceso.js";

const CFG = {
  app: "observa",
  cookie: "obsv_u",
  marca: "OBSERVA",
  etiqueta: "OBSERVA",
  acento: "jacaranda",
  icono: "correo-icono-observa.png",
  sub: "Observatorio de actividad y costo de construcción por cantón.",
};

export default {
  async fetch(request, env) {
    if (!env.DB) return new Response("Falta la base de datos (D1).", { status: 503 });
    await initDB(env, CFG.app);

    const resp = await manejarAcceso(request, env, CFG);
    if (resp) return resp;

    const { us, redir } = await exigirCuenta(request, env, CFG);
    if (!us) return redir;
    return env.ASSETS.fetch(request);
  },
};
