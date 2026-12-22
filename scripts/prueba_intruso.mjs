// Reproduce exactamente lo que hizo el bot que se registró en CALIBRA el 22/12/2026:
// un correo desechable y publicidad metida en el campo "nombre". La pregunta que
// responde esta prueba es una sola: ¿puede entrar a la app sin que lo activen?
//
// Se corre contra una base SQLite real en memoria y las funciones reales del módulo.
import { DatabaseSync } from "node:sqlite";
import { initDB, pedirEnlace, usarEnlace, usuarioActual, exigirCuenta, tabla } from "../app-acceso.js";

const db = new DatabaseSync(":memory:");
class Stmt {
  constructor(sql, args = []) { this.sql = sql; this.args = args; }
  bind(...a) { return new Stmt(this.sql, a); }
  async first() { return db.prepare(this.sql).all(...this.args)[0] ?? null; }
  async all() { return { results: db.prepare(this.sql).all(...this.args) }; }
  async run() { db.prepare(this.sql).run(...this.args); return { success: true }; }
}
const correos = [];
globalThis.fetch = async (_u, o) => { correos.push(JSON.parse(o.body)); return { ok: true }; };

const env = { DB: { prepare: (s) => new Stmt(s) }, RESEND_API_KEY: "test",
              AVISOS_A: "admin@planoexactocr.com", DOMINIO: "planoexactocr.com" };
const APP = "calibrador", COOKIE = "calibra_u", BASE = "https://calibra.planoexactocr.com";
const CFG = { app: APP, cookie: COOKIE };

const INTRUSO = "2ry~e95v0d4d2y@merepost.com";
const NOMBRE_SPAM = "* * * SCAM SERVICE 24/7: https://myxa.cc/ * * * hs=055126858875f922e18014aca484f";

const casos = [];
const probar = (n, ok) => { casos.push(ok); console.log((ok ? "  ok   " : " FALLA ") + n); };

await initDB(env, APP);

// 1. El bot pide entrar
const r1 = await pedirEnlace(env, APP, { correo: INTRUSO, nombre: NOMBRE_SPAM }, BASE, "CALIBRA");
probar("el registro se acepta (no se revela si existe o no)", r1.ok === true);

const fila = () => db.prepare(`SELECT * FROM ${tabla(APP)} WHERE correo = ?`).all(INTRUSO)[0];
probar("la cuenta queda INACTIVA al crearse", fila().activo === 0);

// 2. El bot abre su enlace de un solo uso (controla ese buzón, así que puede)
const suyo = correos.find((c) => c.to === INTRUSO);
const t = (suyo.text.match(/auth\/correo\?t=([A-Za-z0-9_-]+)/) || [])[1];
const r2 = await usarEnlace(env, APP, COOKIE, t);
probar("abrir el enlace NO entrega sesión", !r2.cookie && r2.pendiente === true);
probar("queda marcado como correo comprobado, pero sigue inactivo", fila().probado === 1 && fila().activo === 0);

// 3. Intenta entrar a la app con lo que tenga
const sinNada = await exigirCuenta({ headers: { get: () => null } }, env, CFG);
probar("sin sesión, la app lo manda a /entrar", !sinNada.us && sinNada.redir.status === 302);

// 4. Un token inventado y el mismo token reusado
probar("un enlace inventado no sirve", (await usarEnlace(env, APP, COOKIE, "inventado".repeat(3))).error !== undefined);
probar("el mismo enlace no sirve dos veces", (await usarEnlace(env, APP, COOKIE, t)).error !== undefined);

// 5. Solo la activación manual abre la puerta
db.prepare(`UPDATE ${tabla(APP)} SET activo = 1 WHERE correo = ?`).run(INTRUSO);
const r3 = await pedirEnlace(env, APP, { correo: INTRUSO }, BASE, "CALIBRA");
const t2 = (correos.filter((c) => c.to === INTRUSO).pop().text.match(/auth\/correo\?t=([A-Za-z0-9_-]+)/) || [])[1];
const r4 = await usarEnlace(env, APP, COOKIE, t2);
probar("ya activado a mano, SÍ entra (la activación es la llave)", r3.ok && !!r4.cookie);

// 6. El aviso al admin llega, pero ya sin la publicidad (ver defensas abajo)
const alAdmin = correos.filter((c) => c.to === env.AVISOS_A);
probar("te llega el aviso del registro", alAdmin.length === 1 && alAdmin[0].html.includes(INTRUSO));
probar("sin la publicidad que traía el nombre", !alAdmin[0].html.includes("myxa.cc"));

const fallos = casos.filter((x) => !x).length;
console.log(fallos ? `\n${fallos} prueba(s) fallaron` : "\nOK: el candado aguantó. Sin activación manual no hay entrada.");
if (fallos) process.exit(1);

// ---- Las dos defensas que se agregaron después de este incidente ----
console.log("\nDefensas nuevas:");
const casos2 = [];
const probar2 = (n, ok) => { casos2.push(ok); console.log((ok ? "  ok   " : " FALLA ") + n); };

// a) la publicidad en el nombre ya no llega al buzón
correos.length = 0;
await pedirEnlace(env, APP, { correo: "otro@merepost.com", nombre: NOMBRE_SPAM }, BASE, "CALIBRA");
const aviso = correos.find((c) => c.to === env.AVISOS_A);
probar2("el nombre con publicidad se descarta", !aviso.html.includes("myxa.cc"));
probar2("el aviso igual llega, con el correo", aviso.html.includes("otro@merepost.com"));
probar2("la cuenta se crea igual (no se rechaza a nadie)",
        !!db.prepare(`SELECT 1 FROM ${tabla(APP)} WHERE correo = ?`).all("otro@merepost.com")[0]);

// b) techo de cuentas nuevas por hora
let frenado = 0, creadas = 0;
for (let i = 0; i < 40; i++) {
  const r = await pedirEnlace(env, APP, { correo: `bot${i}@merepost.com` }, BASE, "CALIBRA");
  if (r.ok) creadas++; else frenado++;
}
const total = db.prepare(`SELECT COUNT(*) AS n FROM ${tabla(APP)}`).all()[0].n;
probar2(`la avalancha se frena: de 40 intentos pasaron ${creadas} y se frenaron ${frenado}`, frenado > 15);
probar2(`nunca se pasa del techo de 20 cuentas nuevas por hora (hay ${total})`, total <= 20);

// c) pero quien YA tiene cuenta activa sigue entrando durante la avalancha
const r5 = await pedirEnlace(env, APP, { correo: INTRUSO }, BASE, "CALIBRA");
probar2("una cuenta que ya existe no queda bloqueada por el techo", r5.ok === true);

const f2 = casos2.filter((x) => !x).length;
console.log(f2 ? `\n${f2} fallaron` : "\nOK: las dos defensas funcionan");
if (f2) process.exit(1);
