// Prueba del camino de ingreso a REMATES entre los dos dominios.
//
// El problema que arregla: la galleta de sesión se guarda sin «Domain», así que vale
// solo para el host que la pone. El enlace del correo apuntaba a planoexactocr.com,
// la sesión quedaba ahí, y el redirector mandaba a remates.planoexactocr.com — donde
// esa galleta ya no viaja. La persona llegaba al mapa sin haber entrado (y antes, al
// landing). Acá se corre el Worker de verdad y se comprueba el camino completo.

import worker from "../worker.js";

const env = {
  SITE_PASSWORD: "clave-de-prueba",
  DOMINIO: "planoexactocr.com",
  DOMINIO_REMATES: "remates.planoexactocr.com",
};

let fallos = 0;
const comprobar = (titulo, condicion, detalle) => {
  console.log(`${condicion ? "ok  " : "MAL "} ${titulo}${condicion ? "" : "\n       " + detalle}`);
  if (!condicion) fallos++;
};

const pedir = (url) => worker.fetch(new Request(url, { redirect: "manual" }), env);

console.log("\n--- El enlace del correo abierto en el dominio principal ---\n");

const token = "TOKEN_DE_PRUEBA_1234567890";
const r1 = await pedir(`https://planoexactocr.com/auth/correo?t=${token}`);
const destino1 = r1.headers.get("location") || "";
comprobar(
  "se manda al subdominio de remates, no se procesa acá",
  r1.status === 302 && destino1.startsWith("https://remates.planoexactocr.com/auth/correo"),
  `respondió ${r1.status} hacia «${destino1}»`
);
comprobar(
  "el token llega intacto (se gasta allá, no acá)",
  destino1.includes(`t=${token}`),
  `destino: «${destino1}»`
);
comprobar(
  "no se crea ninguna sesión en el dominio principal",
  !r1.headers.get("set-cookie"),
  `set-cookie: ${r1.headers.get("set-cookie")}`
);

console.log("\n--- Google, que antes también perdía la sesión en el salto ---\n");

const r2 = await pedir("https://planoexactocr.com/auth/google?v=/mapa");
const destino2 = r2.headers.get("location") || "";
comprobar(
  "el ingreso con Google empieza ya en el subdominio",
  r2.status === 302 && destino2.startsWith("https://remates.planoexactocr.com/auth/google"),
  `respondió ${r2.status} hacia «${destino2}»`
);
comprobar(
  "conserva a dónde volver después de entrar",
  destino2.includes("v=%2Fmapa") || destino2.includes("v=/mapa"),
  `destino: «${destino2}»`
);

console.log("\n--- Las páginas que dependen de la sesión ---\n");

for (const ruta of ["/cuenta", "/expediente", "/mapa"]) {
  const r = await pedir(`https://planoexactocr.com${ruta}`);
  const d = r.headers.get("location") || "";
  comprobar(
    `${ruta} lleva al subdominio, donde sí existe la sesión`,
    (r.status === 301 || r.status === 302) && d === `https://remates.planoexactocr.com${ruta}`,
    `respondió ${r.status} hacia «${d}»`
  );
}

console.log("\n--- Lo que NO debe moverse ---\n");

const r3 = await pedir("https://remates.planoexactocr.com/auth/correo?t=abc");
comprobar(
  "en el subdominio el ingreso se procesa ahí mismo, no rebota",
  !(r3.status === 302 && (r3.headers.get("location") || "").includes("/auth/correo")),
  `respondió ${r3.status} hacia «${r3.headers.get("location")}»`
);

const r4 = await pedir("https://planoexactocr.com/auth/google/vuelta?code=x&state=y");
comprobar(
  "la vuelta de Google se queda donde Google la mandó (ahí está su galleta de estado)",
  !(r4.status === 302 && (r4.headers.get("location") || "").includes("remates.planoexactocr.com/auth/google/vuelta")),
  `respondió ${r4.status} hacia «${r4.headers.get("location")}»`
);

const r5 = await pedir("https://planoexactocr.com/privacidad");
comprobar(
  "las páginas públicas del dominio principal siguen en su sitio",
  !(r5.status === 301 && (r5.headers.get("location") || "").includes("remates.")),
  `respondió ${r5.status} hacia «${r5.headers.get("location")}»`
);

console.log(fallos === 0 ? "\nTodo bien.\n" : `\n${fallos} comprobación(es) mal.\n`);
process.exit(fallos === 0 ? 0 : 1);
