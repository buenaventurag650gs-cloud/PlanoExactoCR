// Sustituto de "cloudflare:email" para poder correr worker.js dentro de Node en las pruebas.
export class EmailMessage {
  constructor(from, to, raw) { this.from = from; this.to = to; this.raw = raw; }
}
