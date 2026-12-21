// Simula una tabla creada ANTES de este cambio (con contraseña obligatoria y sin "probado")
// y comprueba que initDB la migra y que el flujo nuevo funciona sobre ella.
import { DatabaseSync } from "node:sqlite";
import { initDB, pedirEnlace, usarEnlace, tabla } from "../app-acceso.js";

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
const env = { DB: { prepare: (s) => new Stmt(s) }, RESEND_API_KEY: "test", AVISOS_A: "admin@planoexactocr.com" };

// --- Esquema VIEJO, tal como quedó en D1 la ronda pasada ---
db.prepare(`CREATE TABLE observa_usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT, correo TEXT UNIQUE NOT NULL, nombre TEXT,
  hash TEXT NOT NULL, sal TEXT NOT NULL, activo INTEGER NOT NULL DEFAULT 0,
  creado TEXT, ultimo TEXT, nota TEXT)`).run();
// Un usuario que ya se había registrado con contraseña y que ya estaba activado
db.prepare(`INSERT INTO observa_usuarios (correo, nombre, hash, sal, activo, creado) VALUES (?,?,?,?,1,?)`)
  .run("viejo@muni.go.cr", "Usuario viejo", "hashviejo", "salvieja", "2026-12-01");

let fallos = 0;
const ok = (c, m) => { console.log((c ? "  ok  " : "FALLA ") + m); if (!c) fallos++; };

await initDB(env, "observa");

const cols = db.prepare(`PRAGMA table_info(${tabla("observa")})`).all().map((c) => c.name);
ok(cols.includes("probado"), "initDB le agrega la columna 'probado' a la tabla vieja");

const viejo = db.prepare(`SELECT * FROM observa_usuarios WHERE correo = ?`).all("viejo@muni.go.cr")[0];
ok(viejo && viejo.activo === 1, "el usuario que ya existía sigue ahí y sigue activo");
ok(viejo.hash === "hashviejo", "no se le borró nada de lo que tenía");

// Un usuario nuevo tiene que poder entrar sin contraseña, en una tabla que la exige
const r = await pedirEnlace(env, "observa", { correo: "nuevo@muni.go.cr" }, "https://observa.planoexactocr.com", "OBSERVA");
ok(r.ok, "se puede registrar alguien nuevo aunque la tabla vieja exija contraseña");

// El usuario viejo entra por correo, sin usar su contraseña anterior
const r2 = await pedirEnlace(env, "observa", { correo: "viejo@muni.go.cr" }, "https://observa.planoexactocr.com", "OBSERVA");
const t = (correos.at(-1).text.match(/auth\/correo\?t=([A-Za-z0-9_-]+)/) || [])[1];
const u = await usarEnlace(env, "observa", "obsv_u", t);
ok(r2.ok && u.ok && !!u.cookie, "el usuario viejo entra por enlace, sin su contraseña anterior");

// initDB corre otra vez (cold start) sin romper nada
await initDB({ ...env, DB: { prepare: (s) => new Stmt(s) } }, "observa");
ok(db.prepare(`SELECT COUNT(*) AS n FROM observa_usuarios`).all()[0].n === 2, "volver a correr initDB no pierde datos");

console.log(fallos ? `\n${fallos} prueba(s) fallaron` : "\nTodas las pruebas pasaron");
process.exit(fallos ? 1 : 0);
