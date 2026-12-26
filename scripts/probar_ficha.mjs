// Prueba del render de la ficha sin navegador: monta el HTML real, le pasa los JSON
// reales desde disco en vez de fetch, y saca por pantalla los cuatro niveles del
// reporte para revisarlos de un vistazo. Sirve para ver si una cifra sale rara sin
// tener que esperar a que Cloudflare publique.
//
//   npm install jsdom          (no va en el repositorio)
//   node scripts/probar_ficha.mjs
import { JSDOM } from "jsdom";
import fs from "fs";

const html = fs.readFileSync("radar/index.html", "utf8");
const dom = new JSDOM(html, { runScripts: "outside-only", url: "https://radar.planoexactocr.com/" });
const { window } = dom;

window.fetch = async (ruta) => {
  const limpia = String(ruta).split("?")[0];
  const p = "radar/" + limpia;
  if (!fs.existsSync(p)) return { ok: false, status: 404 };
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(p, "utf8")) };
};
global.window = window; global.document = window.document; global.fetch = window.fetch;

window.eval(fs.readFileSync("radar/ficha.js", "utf8"));

const esperar = (ms) => new Promise(r => setTimeout(r, ms));
await esperar(300);

const doc = window.document;
const sel = doc.getElementById("f-canton");
console.log("cantones en el selector:", sel.options.length - 1);
console.log("chips de palabra clave:", doc.querySelectorAll("#f-atajos button").length);
console.log("aviso de cobertura:", (doc.getElementById("f-cobertura").textContent || "").slice(0, 60) + "…");

// elegir Belén
for (const o of sel.options) if (o.textContent.startsWith("Belén")) sel.value = o.value;
sel.dispatchEvent(new window.Event("change", { bubbles: true }));
await esperar(300);

const cuerpo = doc.getElementById("f-cuerpo");
console.log("\n--- NIVEL 1: cifras ---");
doc.querySelectorAll(".cifra").forEach(c => {
  console.log("  " + c.querySelector(".cifra-rotulo").textContent + ": " +
    c.querySelector(".cifra-dato").textContent + "  [" + (c.querySelector(".cifra-pie")?.textContent || "") + "]");
});
console.log("\n--- NIVEL 2: tabla (3 filas) ---");
[...doc.querySelectorAll(".tabla-anios tbody tr")].slice(0,3).forEach(tr => {
  console.log("  " + [...tr.children].map(td => td.textContent.trim().replace(/\s+/g," ")).join(" | "));
});
console.log("  filas totales:", doc.querySelectorAll(".tabla-anios tbody tr").length);
console.log("  barras con marca de país:", doc.querySelectorAll(".barra-pais").length);
console.log("\n--- NIVEL 3: temas ---");
doc.querySelectorAll(".tema").forEach(t => {
  console.log("  • " + t.querySelector("h4").textContent);
  const dx = t.querySelector(".dx"); if (dx) console.log("    dx: " + dx.textContent);
  t.querySelectorAll(".eslabon").forEach(e => {
    console.log("    [" + (e.classList.contains("activo") ? "x" : " ") + "] " +
      e.querySelector(".eslabon-rotulo").textContent + ": " +
      e.querySelector(".eslabon-dato").textContent.replace(/\s+/g, " "));
  });
});
console.log("\n--- NIVEL 4: detalle ---");
const det = doc.getElementById("f-crudo");
console.log("  existe:", !!det, "| abierto:", det?.open, "| cuerpo vacío al inicio:", doc.getElementById("f-crudo-cuerpo").innerHTML === "");
det.open = true; det.dispatchEvent(new window.Event("toggle"));
await esperar(600);
console.log("  tras abrirlo, bloques:", doc.querySelectorAll("#f-crudo-cuerpo .m-bloque").length);
doc.querySelectorAll("#f-crudo-cuerpo .m-bloque h4").forEach(h => console.log("    - " + h.textContent.replace(/\s+/g," ")));
