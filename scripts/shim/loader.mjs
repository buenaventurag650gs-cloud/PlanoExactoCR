// Enlaza los módulos "cloudflare:*" a sustitutos locales, solo para las pruebas en Node.
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const sustitutos = {
  "cloudflare:email": new URL("./cloudflare-email.mjs", import.meta.url).href,
};

registerHooks({
  resolve(especificador, contexto, siguiente) {
    if (sustitutos[especificador]) return { url: sustitutos[especificador], shortCircuit: true };
    return siguiente(especificador, contexto);
  },
});
