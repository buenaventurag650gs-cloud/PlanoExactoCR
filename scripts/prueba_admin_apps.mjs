// Extrae la función admin() de worker.js y prueba que un GET a apps/<app>/usuarios
// responda bien (y no caiga en el "Método no permitido" de más abajo).
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

const src = fs.readFileSync("../worker.js", "utf8");
const ini = src.indexOf("async function admin(request, env, u) {");
let depth = 0, fin = ini;
for (let i = ini; i < src.length; i++) {
  if (src[i] === "{") depth++;
  if (src[i] === "}") { depth--; if (depth === 0) { fin = i + 1; break; } }
}
const cuerpoAdmin = src.slice(ini, fin);

const db = new DatabaseSync(":memory:");
db.prepare(`CREATE TABLE config (k TEXT PRIMARY KEY, v TEXT)`).run();
db.prepare(`CREATE TABLE atlas_usuarios (id INTEGER PRIMARY KEY, correo TEXT, nombre TEXT, activo INTEGER DEFAULT 0, probado INTEGER DEFAULT 0, creado TEXT, ultimo TEXT, nota TEXT)`).run();
db.prepare(`INSERT INTO atlas_usuarios (correo, nombre, activo) VALUES ('maria@muni.go.cr','María',0)`).run();
class Stmt { constructor(sql, args = []) { this.sql = sql; this.args = args; } bind(...a) { return new Stmt(this.sql, a); } async first() { return db.prepare(this.sql).all(...this.args)[0] ?? null; } async all() { return { results: db.prepare(this.sql).all(...this.args) }; } async run() { db.prepare(this.sql).run(...this.args); return { success: true }; } }

const json = (o, status) => ({ status, body: JSON.stringify(o) });
const leerJSON = async (request) => request.json().catch(() => null);
const APPS_SATELITE = ["observa", "pulso", "atlas", "calibrador", "escucha"];
const tablaApp = (app) => app + "_usuarios";
const initDBApp = async () => {};

const initDB = async () => {};
const admin = new Function("request", "env", "u", "json", "leerJSON", "APPS_SATELITE", "tablaApp", "initDBApp", "initDB",
  cuerpoAdmin.replace("async function admin(request, env, u) {", "return (async () => {") + ")()");

const env = { DB: { prepare: (s) => new Stmt(s) } };
const u = new URL("https://planoexactocr.com/api/admin/apps/atlas/usuarios");
const request = { method: "GET" };

const r = await admin(request, env, u, json, leerJSON, APPS_SATELITE, tablaApp, initDBApp, initDB);
console.log("status:", r.status);
console.log("body:", r.body);
if (r.status === 200 && JSON.parse(r.body).usuarios?.length === 1) console.log("\nOK: el GET ya funciona");
else { console.log("\nFALLA"); process.exit(1); }
