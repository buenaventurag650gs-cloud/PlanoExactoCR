// Acceso con cuenta (correo + contraseña) para las apps satélite de PlanoExacto
// (OBSERVA, PULSO, …). Cada app tiene su propia tabla de usuarios — un mismo correo
// en dos apps son dos cuentas distintas, sin relación entre sí — pero todas comparten
// esta misma lógica y la misma base D1 que ya usa planoexactocr (binding "DB"), para
// que el admin de PlanoExactoCR pueda ver y activar cuentas de cualquier app desde un
// solo panel. Aprobación manual: toda cuenta nueva queda con activo=0 hasta que el
// admin la active a mano.

const enc = new TextEncoder();
const b64u = (bytes) => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const b64uDec = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const igual = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const azar = (n) => b64u(crypto.getRandomValues(new Uint8Array(n)));
export const CORREO_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function leerCookie(request, n) {
  const c = request.headers.get("cookie") || "";
  const m = c.match(new RegExp("(?:^|;\\s*)" + n + "=([^;]+)"));
  return m ? m[1] : null;
}
const galleta = (n, v, edad) => `${n}=${v}; Path=/; Max-Age=${edad}; HttpOnly; Secure; SameSite=Lax`;

async function hmac(clave, msg) {
  const k = await crypto.subtle.importKey("raw", enc.encode(clave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
async function hashClave(clave, salB64) {
  const sal = salB64 ? b64uDec(salB64) : crypto.getRandomValues(new Uint8Array(16));
  const k = await crypto.subtle.importKey("raw", enc.encode(clave), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: 100000 }, k, 256);
  return { hash: b64u(new Uint8Array(bits)), sal: b64u(sal) };
}

// Nombre de tabla por app. Lista fija para no interpolar nombres de tabla desde afuera.
export const APPS = ["observa", "pulso", "atlas", "calibrador", "escucha"];
export const tabla = (app) => app + "_usuarios";

// Una promesa por app y por "instancia" del Worker (se repite fría en cada cold start,
// pero no en cada petición), igual que el `listo` del worker.js principal.
const listoPorApp = {};
export async function initDB(env, app) {
  if (listoPorApp[app]) return listoPorApp[app];
  return (listoPorApp[app] = (async () => {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS config (k TEXT PRIMARY KEY, v TEXT)").run().catch(() => {});
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS ${tabla(app)} (
      id INTEGER PRIMARY KEY AUTOINCREMENT, correo TEXT UNIQUE NOT NULL, nombre TEXT,
      hash TEXT NOT NULL, sal TEXT NOT NULL, activo INTEGER NOT NULL DEFAULT 0,
      creado TEXT, ultimo TEXT, nota TEXT)`).run().catch(() => {});
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS intentos_apps (app TEXT NOT NULL, correo TEXT NOT NULL, ts INTEGER NOT NULL)").run().catch(() => {});
  })().catch((e) => { delete listoPorApp[app]; throw e; }));
}

async function secretoApp(env, app) {
  const k = "secreto_" + app;
  let row = await env.DB.prepare("SELECT v FROM config WHERE k = ?").bind(k).first();
  if (!row) {
    await env.DB.prepare("INSERT OR IGNORE INTO config (k, v) VALUES (?, ?)").bind(k, azar(32)).run();
    row = await env.DB.prepare("SELECT v FROM config WHERE k = ?").bind(k).first();
  }
  return row.v;
}

export async function crearSesion(env, app, cookieName, u) {
  const sec = await secretoApp(env, app);
  const DURACION = 60 * 60 * 24 * 60; // 60 días
  const exp = Date.now() + DURACION * 1000;
  const payload = u.id + "." + exp;
  const firma = b64u(await hmac(sec, payload));
  return galleta(cookieName, payload + "." + firma, DURACION);
}
export const borrarSesion = (cookieName) => galleta(cookieName, "", 0);

export async function usuarioActual(env, app, cookieName, request) {
  const v = leerCookie(request, cookieName);
  if (!v) return null;
  const partes = v.split(".");
  if (partes.length !== 3) return null;
  const [id, exp, firma] = partes;
  if (!id || !exp || Date.now() > Number(exp)) return null;
  const sec = await secretoApp(env, app);
  const esperada = b64u(await hmac(sec, id + "." + exp));
  if (!igual(firma, esperada)) return null;
  const us = await env.DB.prepare(`SELECT * FROM ${tabla(app)} WHERE id = ?`).bind(Number(id)).first();
  return us || null;
}

// Registro: queda pendiente (activo=0) hasta que el admin lo active.
export async function registrar(env, app, { correo, clave, nombre }) {
  correo = String(correo || "").trim().toLowerCase().slice(0, 120);
  clave = String(clave || "");
  nombre = String(nombre || "").trim().slice(0, 80);
  if (!CORREO_OK.test(correo)) return { error: "Revisa el correo: parece incompleto." };
  if (clave.length < 8) return { error: "La contraseña debe tener al menos 8 caracteres." };
  const existe = await env.DB.prepare(`SELECT id FROM ${tabla(app)} WHERE correo = ?`).bind(correo).first();
  if (existe) return { error: "Ya existe una cuenta con ese correo." };
  const h = await hashClave(clave), ahora = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO ${tabla(app)} (correo, nombre, hash, sal, creado, ultimo) VALUES (?,?,?,?,?,?)`)
    .bind(correo, nombre, h.hash, h.sal, ahora, ahora).run();
  return { ok: true };
}

// Entrar: exige activo=1. Límite simple de intentos para no permitir fuerza bruta.
export async function entrar(env, app, cookieName, { correo, clave }) {
  correo = String(correo || "").trim().toLowerCase().slice(0, 120);
  clave = String(clave || "");
  const desde = Date.now() - 15 * 60 * 1000;
  await env.DB.prepare("DELETE FROM intentos_apps WHERE ts < ?").bind(desde).run();
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM intentos_apps WHERE app = ? AND correo = ?").bind(app, correo).first();
  if (n && n.n >= 8) return { error: "Demasiados intentos. Espera 15 minutos." };
  const us = await env.DB.prepare(`SELECT * FROM ${tabla(app)} WHERE correo = ?`).bind(correo).first();
  if (!us || !igual((await hashClave(clave, us.sal)).hash, us.hash)) {
    await env.DB.prepare("INSERT INTO intentos_apps (app, correo, ts) VALUES (?, ?, ?)").bind(app, correo, Date.now()).run();
    return { error: "El correo o la contraseña no coinciden." };
  }
  if (!us.activo) return { error: "Tu cuenta todavía no está activada. Te avisamos apenas quede lista." };
  await env.DB.batch([
    env.DB.prepare("DELETE FROM intentos_apps WHERE app = ? AND correo = ?").bind(app, correo),
    env.DB.prepare(`UPDATE ${tabla(app)} SET ultimo = ? WHERE id = ?`).bind(new Date().toISOString(), us.id),
  ]);
  return { ok: true, cookie: await crearSesion(env, app, cookieName, us) };
}
