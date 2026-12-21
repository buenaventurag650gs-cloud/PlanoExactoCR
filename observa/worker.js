// OBSERVA (by PlanoExacto) — observatorio de actividad y costo de construcción por cantón.
// Acceso con cuenta propia (correo + contraseña): toda cuenta nueva queda pendiente de
// aprobación manual (el admin la activa desde planoexactocr.com/admin). La lógica de
// cuentas (tabla observa_usuarios, sesiones) vive en ../app-acceso.js, compartida con
// PULSO y leída por el mismo D1 (binding DB) que usa el admin de PlanoExactoCR.
import { initDB, usuarioActual, registrar, entrar, borrarSesion } from "../app-acceso.js";

const APP = "observa";
const COOKIE = "obsv_u";
const MARCA = "OBSERVA";

const pagina = (titulo, cuerpo) => `<!doctype html>
<html lang="es" data-app="jacaranda">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titulo} · OBSERVA</title>
<link rel="icon" type="image/svg+xml" href="https://planoexactocr.com/assets/img/favicon.svg">
<link rel="stylesheet" href="https://planoexactocr.com/assets/familia.css">
<style>
  body{display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px}
  .caja{width:100%;max-width:380px}
  .caja h1{font-size:22px;margin:0 0 4px}
  .caja p.sub{color:var(--muted);margin:0 0 20px;font-size:14px}
  .campo{margin-bottom:14px}
  .campo label{display:block;font-size:13px;font-weight:600;margin-bottom:5px}
  .campo input{width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--line);font-size:15px;background:var(--panel);color:inherit}
  .btn{width:100%;padding:11px;border-radius:10px;border:none;background:var(--accent);color:var(--accent-text);font-weight:700;font-size:15px;cursor:pointer}
  .aviso{background:color-mix(in oklab, var(--accent) 10%, var(--panel));border:1px solid var(--line);border-radius:10px;padding:10px 12px;font-size:13.5px;margin-bottom:16px}
  .err{background:#fde8e8;color:#8a1f1f;border-radius:10px;padding:10px 12px;font-size:13.5px;margin-bottom:16px}
  .alt{text-align:center;margin-top:16px;font-size:13.5px}
  .alt a{color:var(--accent-text);font-weight:600;text-decoration:none}
  .wm{font-weight:800;font-size:19px;display:block;text-align:center;margin-bottom:22px;color:var(--accent-text);text-decoration:none}
</style>
</head>
<body>
<div class="caja">
  <a class="wm" href="https://planoexactocr.com/">OBSERVA<i>.</i></a>
  ${cuerpo}
</div>
</body>
</html>`;

function paginaEntrar({ error, volver }) {
  const v = volver ? `<input type="hidden" name="volver" value="${volver.replace(/"/g, "&quot;")}">` : "";
  return pagina("Entrar", `
    <h1>Entrar a OBSERVA</h1>
    <p class="sub">Observatorio de actividad y costo de construcción por cantón.</p>
    ${error ? `<div class="err">${error}</div>` : ""}
    <form method="POST" action="/api/cuenta/entrar">
      ${v}
      <div class="campo"><label>Correo</label><input type="email" name="correo" required autofocus></div>
      <div class="campo"><label>Contraseña</label><input type="password" name="clave" required></div>
      <button class="btn" type="submit">Entrar</button>
    </form>
    <p class="alt">¿No tenés cuenta? <a href="/registro">Pedí acceso</a></p>
  `);
}
function paginaRegistro({ error, ok }) {
  if (ok) return pagina("Cuenta creada", `
    <h1>Listo</h1>
    <div class="aviso">Tu cuenta quedó registrada. Te avisamos por correo apenas esté activa.</div>
    <p class="alt"><a href="/entrar">Volver a entrar</a></p>
  `);
  return pagina("Pedir acceso", `
    <h1>Pedir acceso a OBSERVA</h1>
    <p class="sub">Tu cuenta queda pendiente hasta que la activemos.</p>
    ${error ? `<div class="err">${error}</div>` : ""}
    <form method="POST" action="/api/cuenta/crear">
      <div class="campo"><label>Nombre</label><input type="text" name="nombre"></div>
      <div class="campo"><label>Correo</label><input type="email" name="correo" required autofocus></div>
      <div class="campo"><label>Contraseña</label><input type="password" name="clave" required minlength="8"></div>
      <button class="btn" type="submit">Pedir acceso</button>
    </form>
    <p class="alt">¿Ya tenés cuenta? <a href="/entrar">Entrar</a></p>
  `);
}

async function leerForm(request) {
  const ct = request.headers.get("content-type") || "";
  if (ct.includes("application/json")) return request.json().catch(() => ({}));
  const fd = await request.formData().catch(() => null);
  if (!fd) return {};
  const o = {}; for (const [k, v] of fd.entries()) o[k] = v; return o;
}
const quiereJSON = (request) => (request.headers.get("accept") || "").includes("application/json");

export default {
  async fetch(request, env, ctx) {
    const u = new URL(request.url);
    const p = u.pathname;
    if (!env.DB) return new Response("Falta la base de datos (D1).", { status: 503 });
    await initDB(env, APP);

    if (p === "/entrar") return new Response(paginaEntrar({ volver: u.searchParams.get("volver") }), { headers: { "content-type": "text/html; charset=utf-8" } });
    if (p === "/registro") return new Response(paginaRegistro({}), { headers: { "content-type": "text/html; charset=utf-8" } });

    if (p === "/salir") return new Response(null, { status: 303, headers: { Location: "/entrar", "Set-Cookie": borrarSesion(COOKIE) } });

    if (p === "/api/cuenta/crear" && request.method === "POST") {
      const b = await leerForm(request);
      const r = await registrar(env, APP, b);
      if (quiereJSON(request)) return new Response(JSON.stringify(r), { status: r.error ? 400 : 200, headers: { "content-type": "application/json" } });
      return new Response(paginaRegistro(r.error ? { error: r.error } : { ok: true }), { status: r.error ? 400 : 200, headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (p === "/api/cuenta/entrar" && request.method === "POST") {
      const b = await leerForm(request);
      const r = await entrar(env, APP, COOKIE, b);
      if (quiereJSON(request)) return new Response(JSON.stringify(r), { status: r.error ? 401 : 200, headers: Object.assign({ "content-type": "application/json" }, r.cookie ? { "Set-Cookie": r.cookie } : {}) });
      if (r.error) return new Response(paginaEntrar({ error: r.error, volver: b.volver }), { status: 401, headers: { "content-type": "text/html; charset=utf-8" } });
      const destino = (typeof b.volver === "string" && b.volver.startsWith("/")) ? b.volver : "/";
      return new Response(null, { status: 303, headers: { Location: destino, "Set-Cookie": r.cookie } });
    }

    // A partir de aquí, todo pasa por el candado: sin cuenta activa, a /entrar.
    const us = await usuarioActual(env, APP, COOKIE, request);
    if (!us || !us.activo) {
      return new Response(null, { status: 302, headers: { Location: "/entrar?volver=" + encodeURIComponent(p + u.search) } });
    }
    return env.ASSETS.fetch(request);
  },
};
