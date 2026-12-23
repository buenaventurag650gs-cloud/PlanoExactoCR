// PULSO VIAL (by PlanoExacto) — reporte de conteo vehicular por dron (TPD).
// Acceso por correo, sin contraseña: quien quiere entrar escribe su correo y recibe un
// enlace de un solo uso. La cuenta queda pendiente hasta que el admin la active desde
// planoexactocr.com/admin. Toda la lógica (tabla pulso_usuarios, enlaces, sesiones y
// pantallas) vive en ../app-acceso.js, compartida con las demás apps de la familia y
// leída por el mismo D1 (binding DB) que usa el admin de PlanoExactoCR.
import { initDB, manejarAcceso, exigirCuenta } from "../app-acceso.js";

const CFG = {
  app: "pulso",
  cookie: "pulso_u",
  marca: "PULSO",
  etiqueta: "PULSO VIAL",
  acento: "guayaba",
  icono: "correo-icono-pulso.png",
  sub: "Conteo vehicular y tránsito promedio diario a partir de video de dron.",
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
