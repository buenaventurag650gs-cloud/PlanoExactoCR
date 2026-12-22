// PULSO — modo claro/oscuro.
// Mismo mecanismo que familia.css: <html data-theme="dark|light"> fuerza un modo;
// sin eso, sigue el sistema (prefers-color-scheme) solo. Usa la misma llave de
// localStorage que el mapa principal (px-theme) para que la preferencia sea una
// sola en toda la familia de apps.
//
// Este primer bloque corre de inmediato (script normal, no "defer", colocado en
// <head> antes de familia.css) para fijar data-theme ANTES de la primera pintada
// y evitar el parpadeo de un tema cambiando al otro.
(function () {
  try {
    var t = localStorage.getItem("px-theme");
    if (t === "dark" || t === "light") document.documentElement.dataset.theme = t;
  } catch (e) {}
})();

document.addEventListener("DOMContentLoaded", function () {
  var SOL = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2 12h2M20 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4"></path></svg>';
  var LUNA = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M20.4 14.7A8.5 8.5 0 1 1 9.3 3.6a7 7 0 0 0 11.1 11.1Z"></path></svg>';

  function oscuroActivo() {
    var t = document.documentElement.dataset.theme;
    if (t === "dark") return true;
    if (t === "light") return false;
    try { return matchMedia("(prefers-color-scheme: dark)").matches; } catch (e) { return false; }
  }

  function pintarBoton(btn) {
    var d = oscuroActivo();
    // El ícono anuncia a dónde se pasa al pulsar (sol = "ir a modo claro").
    btn.innerHTML = d ? SOL : LUNA;
    btn.title = d ? "Cambiar a colores claros" : "Cambiar a colores oscuros";
    btn.setAttribute("aria-label", btn.title);
  }

  var botones = document.querySelectorAll("#bTema");
  botones.forEach(function (btn) {
    pintarBoton(btn);
    btn.addEventListener("click", function () {
      var nuevo = oscuroActivo() ? "light" : "dark";
      document.documentElement.dataset.theme = nuevo;
      try { localStorage.setItem("px-theme", nuevo); } catch (e) {}
      botones.forEach(pintarBoton);
    });
  });

  try {
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () {
      botones.forEach(pintarBoton);
    });
  } catch (e) {}
});
