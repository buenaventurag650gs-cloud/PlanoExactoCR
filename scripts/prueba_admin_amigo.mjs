// Extrae la función admin() de worker.js y prueba la ruta de AMIGO:
//  - un GET a amigo/suscriptores debe leer la base de AMIGO (no caer en "Método no permitido")
//  - si la base no está conectada al Worker, debe avisarlo claro, no reventar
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

// Base de AMIGO simulada, con el mismo esquema que crea mesoameri.ca en src/storage.ts
const db = new DatabaseSync(":memory:");
db.prepare(`CREATE TABLE subscribers (email TEXT PRIMARY KEY, token TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', country TEXT, created_at TEXT NOT NULL,
  confirmed_at TEXT, topics TEXT NOT NULL DEFAULT '')`).run();
db.prepare(`INSERT INTO subscribers VALUES ('ana@muni.go.cr','t1','confirmed','CR','2026-12-01','2026-12-01','urbanismo')`).run();
db.prepare(`INSERT INTO subscribers VALUES ('luis@ing.cr','t2','pending','PA','2026-12-20',NULL,'')`).run();

class Stmt {
  constructor(sql, args = []) { this.sql = sql; this.args = args; }
  bind(...a) { return new Stmt(this.sql, a); }
  async first() { return db.prepare(this.sql).all(...this.args)[0] ?? null; }
  async all() { return { results: db.prepare(this.sql).all(...this.args) }; }
  async run() { db.prepare(this.sql).run(...this.args); return { success: true }; }
}

const json = (o, status) => ({ status, body: JSON.stringify(o) });
const leerJSON = async (request) => request.json().catch(() => null);
const APPS_SATELITE = ["observa", "pulso", "atlas", "calibrador", "escucha"];
const tablaApp = (app) => app + "_usuarios";
const initDBApp = async () => {};
const initDB = async () => {};
const admin = new Function("request", "env", "u", "json", "leerJSON", "APPS_SATELITE", "tablaApp", "initDBApp", "initDB",
  cuerpoAdmin.replace("async function admin(request, env, u) {", "return (async () => {") + ")()");

const u = new URL("https://planoexactocr.com/api/admin/amigo/suscriptores");
const request = { method: "GET" };

// 1) con la base conectada
const conBase = { DB: { prepare: (s) => new Stmt(s) }, DB_AMIGO: { prepare: (s) => new Stmt(s) } };
const r1 = await admin(request, conBase, u, json, leerJSON, APPS_SATELITE, tablaApp, initDBApp, initDB);
console.log("con base   → status:", r1.status, "| body:", r1.body.slice(0, 120));

// 2) sin la base conectada (si alguien publica sin el binding en wrangler.toml)
const sinBase = { DB: { prepare: (s) => new Stmt(s) } };
const r2 = await admin(request, sinBase, u, json, leerJSON, APPS_SATELITE, tablaApp, initDBApp, initDB);
console.log("sin base   → status:", r2.status, "| body:", r2.body);

const subs = r1.status === 200 ? JSON.parse(r1.body).suscriptores : [];
const bien = r1.status === 200 && subs.length === 2
  && subs[0].email === "luis@ing.cr"           // ordenados por fecha, el más nuevo primero
  && r2.status === 503;
console.log(bien ? "\nOK: la ruta de AMIGO responde bien en los dos casos" : "\nFALLA");
if (!bien) process.exit(1);
