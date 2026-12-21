// Prueba del flujo de acceso por correo contra una base SQLite real en memoria.
import { DatabaseSync } from "node:sqlite";
import { initDB, pedirEnlace, usarEnlace, usuarioActual, tabla } from "../app-acceso.js";

const db = new DatabaseSync(":memory:");
class Stmt {
  constructor(sql, args = []) { this.sql = sql; this.args = args; }
  bind(...a) { return new Stmt(this.sql, a); }
  async first() { return db.prepare(this.sql).all(...this.args)[0] ?? null; }
  async all() { return { results: db.prepare(this.sql).all(...this.args) }; }
  async run() { db.prepare(this.sql).run(...this.args); return { success: true }; }
}
const correos = [];
globalThis.fetch = async (url, opts) => { correos.push(JSON.parse(opts.body)); return { ok: true }; };

const env = { DB: { prepare: (s) => new Stmt(s) }, RESEND_API_KEY: "test", AVISOS_A: "admin@planoexactocr.com", DOMINIO: "planoexactocr.com" };
const APP = "observa", COOKIE = "obsv_u", BASE = "https://observa.planoexactocr.com";
const token = (c) => (c.text.match(/auth\/correo\?t=([A-Za-z0-9_-]+)/) || [])[1];
const fila = () => db.prepare(`SELECT * FROM ${tabla(APP)} WHERE correo = ?`).all("maria@muni.go.cr")[0];

let fallos = 0;
const ok = (cond, msg) => { console.log((cond ? "  ok  " : "FALLA ") + msg); if (!cond) fallos++; };

await initDB(env, APP);

// 1. Correo mal escrito
ok((await pedirEnlace(env, APP, { correo: "maria@" }, BASE, "OBSERVA")).error, "rechaza un correo incompleto");

// 2. Primera solicitud
let r = await pedirEnlace(env, APP, { correo: "maria@muni.go.cr", nombre: "María" }, BASE, "OBSERVA");
ok(r.ok, "acepta la primera solicitud");
ok(correos.length === 2, "manda 2 correos: el enlace a María y el aviso al admin");
ok(correos[1].to === "admin@planoexactocr.com", "el aviso va al correo del admin");
ok(fila() && fila().activo === 0, "la cuenta nace pendiente (activo = 0)");
ok(fila().probado === 0, "todavía no está probado el correo");

// 3. Abrir el enlace sin estar activa
const t1 = token(correos[0]);
let u = await usarEnlace(env, APP, COOKIE, t1);
ok(u.pendiente === true, "abrir el enlace sin activación muestra 'pendiente'");
ok(fila().probado === 1, "abrir el enlace deja el correo probado");

// 4. El enlace no se puede reusar
ok((await usarEnlace(env, APP, COOKIE, t1)).error, "el mismo enlace no sirve dos veces");

// 5. El admin activa a mano
db.prepare(`UPDATE ${tabla(APP)} SET activo = 1 WHERE correo = ?`).run("maria@muni.go.cr");
correos.length = 0;
r = await pedirEnlace(env, APP, { correo: "maria@muni.go.cr" }, BASE, "OBSERVA");
ok(r.ok && correos.length === 1, "la segunda vez solo manda el enlace, sin avisar al admin");

const u2 = await usarEnlace(env, APP, COOKIE, token(correos[0]));
ok(u2.ok && !!u2.cookie, "con la cuenta activa, el enlace deja entrar");

// 6. La galleta sirve para identificarse
const galleta = u2.cookie.split(";")[0];
const quien = await usuarioActual(env, APP, COOKIE, new Request(BASE + "/", { headers: { cookie: galleta } }));
ok(quien && quien.correo === "maria@muni.go.cr", "la sesión identifica a María");

// 7. Una galleta manipulada no sirve
const trucha = galleta.slice(0, -4) + "aaaa";
ok(!(await usuarioActual(env, APP, COOKIE, new Request(BASE + "/", { headers: { cookie: trucha } }))), "una galleta alterada no sirve");

// 8. Límite de enlaces
let bloqueado = false;
for (let i = 0; i < 6; i++) { const x = await pedirEnlace(env, APP, { correo: "spam@x.com" }, BASE, "OBSERVA"); if (x.error && /varios enlaces/.test(x.error)) bloqueado = true; }
ok(bloqueado, "corta después de varios enlaces seguidos al mismo correo");

// 9. Las apps no comparten cuentas
await initDB(env, "pulso");
ok(!db.prepare(`SELECT * FROM pulso_usuarios WHERE correo = ?`).all("maria@muni.go.cr")[0], "María no existe en PULSO aunque exista en OBSERVA");

console.log(fallos ? `\n${fallos} prueba(s) fallaron` : "\nTodas las pruebas pasaron");
process.exit(fallos ? 1 : 0);
