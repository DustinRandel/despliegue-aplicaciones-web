/* Apellido del alumno en los comandos.
   En los ejemplos aparece «garcia» (o «tuapellido»). Si el alumno escribe su apellido en la caja de arriba de la
   página, se cambia en todo el código de la web, así que el botón de copiar ya copia el comando con su apellido.
   Se guarda en el navegador (localStorage) y vale para todas las páginas. Solo afecta a la web, no al PDF. */
(function () {
  "use strict";

  var CLAVE = "daw-apellido";
  var EJEMPLO = /\b(garcia|tuapellido|Garcia)\b/g;
  var SOLO_MARCADOR = /^\s*(garcia|tuapellido|Garcia)\s*$/;

  // Igual que el hostname: minúsculas, sin acentos, sin ñ, sin espacios y solo el primer apellido
  function normalizar(texto) {
    var primero = (texto || "").trim().split(/\s+/)[0] || "";
    return primero.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  function leer() {
    try { return localStorage.getItem(CLAVE) || ""; } catch (e) { return ""; }
  }

  function guardar(valor) {
    try {
      if (valor) localStorage.setItem(CLAVE, valor); else localStorage.removeItem(CLAVE);
    } catch (e) { /* navegación privada: funciona igual en esta página */ }
  }

  // Bloques de código y código en línea, salvo el que es solo la palabra de ejemplo («cambia `garcia` por…»)
  function zonasDeCodigo(raiz) {
    return Array.prototype.filter.call(raiz.querySelectorAll("pre code, code"), function (el) {
      if (el.closest("pre") && el.parentElement.tagName !== "PRE") return false;  // ya va dentro de su <pre>
      if (!el.closest("pre") && SOLO_MARCADOR.test(el.textContent)) return false;
      return true;
    });
  }

  // La primera vez parte cada aparición en su propio <span>, guardando el texto original
  function preparar(raiz) {
    zonasDeCodigo(raiz).forEach(function (el) {
      var paseo = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
      var nodos = [];
      while (paseo.nextNode()) nodos.push(paseo.currentNode);
      nodos.forEach(function (nodo) {
        var texto = nodo.nodeValue;
        EJEMPLO.lastIndex = 0;
        if (!EJEMPLO.test(texto)) return;
        var trozos = document.createDocumentFragment();
        var ultimo = 0;
        texto.replace(EJEMPLO, function (palabra, _g, pos) {
          if (pos > ultimo) trozos.appendChild(document.createTextNode(texto.slice(ultimo, pos)));
          var span = document.createElement("span");
          span.className = "fp-apellido";
          span.setAttribute("data-original", palabra);
          span.textContent = palabra;
          trozos.appendChild(span);
          ultimo = pos + palabra.length;
          return palabra;
        });
        if (ultimo < texto.length) trozos.appendChild(document.createTextNode(texto.slice(ultimo)));
        nodo.parentNode.replaceChild(trozos, nodo);
      });
    });
    return raiz.querySelectorAll(".fp-apellido").length;
  }

  function aplicar(raiz, apellido) {
    raiz.querySelectorAll(".fp-apellido").forEach(function (span) {
      var original = span.getAttribute("data-original");
      if (!apellido) span.textContent = original;
      else if (original === "Garcia") span.textContent = apellido.charAt(0).toUpperCase() + apellido.slice(1);
      else span.textContent = apellido;
      span.classList.toggle("fp-apellido--puesto", !!apellido);
    });
  }

  function caja(raiz) {
    var div = document.createElement("div");
    div.className = "fp-caja-apellido";
    div.innerHTML =
      '<label for="fp-apellido">Tu apellido</label>' +
      '<input id="fp-apellido" type="text" autocomplete="family-name" spellcheck="false" placeholder="garcia">' +
      '<span class="fp-caja-apellido__ayuda">Escribe tu primer apellido y los comandos de la web lo llevarán puesto ' +
      "al copiarlos. Se guarda en este navegador.</span>";
    var input = div.querySelector("input");
    input.value = leer();
    input.addEventListener("input", function () {
      var valor = normalizar(input.value);
      guardar(valor);
      aplicar(raiz, valor);
    });
    input.addEventListener("change", function () { input.value = normalizar(input.value); });
    return div;
  }

  function iniciar() {
    var raiz = document.querySelector(".md-content__inner");
    if (!raiz || raiz.querySelector(".fp-caja-apellido")) return;
    if (!preparar(raiz)) return;  // página sin comandos con apellido: no se pone la caja
    var h1 = raiz.querySelector("h1");
    var div = caja(raiz);
    if (h1) h1.insertAdjacentElement("afterend", div); else raiz.insertBefore(div, raiz.firstChild);
    aplicar(raiz, normalizar(leer()));
  }

  // Si otra pestaña cambia el apellido, esta también se actualiza
  window.addEventListener("storage", function (e) {
    if (e.key !== CLAVE) return;
    var raiz = document.querySelector(".md-content__inner");
    var input = document.getElementById("fp-apellido");
    if (!raiz) return;
    if (input) input.value = e.newValue || "";
    aplicar(raiz, normalizar(e.newValue));
  });

  if (window.document$ && typeof window.document$.subscribe === "function") window.document$.subscribe(iniciar);
  else if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
