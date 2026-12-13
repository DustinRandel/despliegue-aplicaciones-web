/* Apellido (y usuario) del alumno en los comandos.
   En los ejemplos aparece «garcia» (o «tuapellido») como apellido y, en las prácticas que lo usan, «alumno» como usuario
   de Debian. Si el alumno escribe los suyos en las cajas de arriba de la página, se cambian en todo el código de la
   web, así que el botón de copiar ya copia el comando personalizado. Se guardan en el navegador (localStorage) y valen
   para todas las páginas. Cada caja solo sale en las páginas cuyo código lleva su palabra de ejemplo. Solo afecta a
   la web, no al PDF. */
(function () {
  "use strict";

  // Antes y después de la palabra no puede haber otra letra (también ñ y vocales con tilde) ni cifra
  var CAMPOS = [
    {
      id: "fp-usuario",
      // «alumno» sale en muchas prácticas con otro sentido (C:\Users\alumno, ls -l...): el usuario solo se personaliza aquí
      paginas: /T2-practica-(proxy|balanceo)/,
      clave: "daw-usuario",
      clase: "fp-usuario",
      ejemplo: /(?<![\p{L}\p{N}_])(alumno)(?![\p{L}\p{N}_])/gu,
      soloMarcador: /^\s*alumno\s*$/,
      etiqueta: "Tu usuario",
      autocompletar: "username",
      placeholder: "alumno",
      ayuda: "tu usuario de Debian",
      // Como un usuario de Linux: minúsculas, cifras, guion y guion bajo
      permitidos: /[^a-z0-9_-]/g
    },
    {
      id: "fp-apellido",
      clave: "daw-apellido",
      clase: "fp-apellido",
      ejemplo: /\b(garcia|tuapellido|Garcia)\b/g,
      soloMarcador: /^\s*(garcia|tuapellido|Garcia)\s*$/,
      etiqueta: "Tu apellido",
      autocompletar: "family-name",
      placeholder: "garcia",
      ayuda: "tu primer apellido",
      // Igual que el hostname: minúsculas, sin acentos, sin ñ, sin espacios y solo el primer apellido
      permitidos: /[^a-z0-9]/g
    }
  ];

  function normalizar(campo, texto) {
    var primero = (texto || "").trim().split(/\s+/)[0] || "";
    return primero.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(campo.permitidos, "");
  }

  function leer(campo) {
    try { return localStorage.getItem(campo.clave) || ""; } catch (e) { return ""; }
  }

  function guardar(campo, valor) {
    try {
      if (valor) localStorage.setItem(campo.clave, valor); else localStorage.removeItem(campo.clave);
    } catch (e) { /* navegación privada: funciona igual en esta página */ }
  }

  // Bloques de código, código en línea y título de los bloques (la ruta del fichero), salvo el código en línea que es
  // solo la palabra de ejemplo («cambia `garcia` por…»)
  function zonasDeCodigo(raiz, campo) {
    return Array.prototype.filter.call(raiz.querySelectorAll("pre code, code, .highlight > .filename"), function (el) {
      if (el.tagName === "CODE" && el.closest("pre") && el.parentElement.tagName !== "PRE") return false;  // ya va en su <pre>
      if (el.tagName === "CODE" && !el.closest("pre") && campo.soloMarcador.test(el.textContent)) return false;
      return true;
    });
  }

  // La primera vez parte cada aparición en su propio <span>, guardando el texto original
  function preparar(raiz, campo) {
    zonasDeCodigo(raiz, campo).forEach(function (el) {
      var paseo = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
      var nodos = [];
      while (paseo.nextNode()) nodos.push(paseo.currentNode);
      nodos.forEach(function (nodo) {
        if (nodo.parentElement && nodo.parentElement.closest(".fp-apellido, .fp-usuario")) return;
        var texto = nodo.nodeValue;
        campo.ejemplo.lastIndex = 0;
        if (!campo.ejemplo.test(texto)) return;
        var trozos = document.createDocumentFragment();
        var ultimo = 0;
        campo.ejemplo.lastIndex = 0;
        texto.replace(campo.ejemplo, function (palabra) {
          var pos = arguments[arguments.length - 2];
          if (pos > ultimo) trozos.appendChild(document.createTextNode(texto.slice(ultimo, pos)));
          var span = document.createElement("span");
          span.className = campo.clase;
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
    return raiz.querySelectorAll("." + campo.clase).length;
  }

  function aplicar(raiz, campo, valor) {
    raiz.querySelectorAll("." + campo.clase).forEach(function (span) {
      var original = span.getAttribute("data-original");
      if (!valor) span.textContent = original;
      else if (original.charAt(0) !== original.charAt(0).toLowerCase()) span.textContent = valor.charAt(0).toUpperCase() + valor.slice(1);
      else span.textContent = valor;
      span.classList.toggle("fp-apellido--puesto", !!valor);
    });
  }

  function caja(raiz, campos) {
    var div = document.createElement("div");
    div.className = "fp-caja-apellido";
    campos.forEach(function (campo) {
      var grupo = document.createElement("span");
      grupo.className = "fp-caja-apellido__campo";
      grupo.innerHTML =
        '<label for="' + campo.id + '">' + campo.etiqueta + "</label>" +
        '<input id="' + campo.id + '" type="text" autocomplete="' + campo.autocompletar + '" spellcheck="false" ' +
        'autocapitalize="off" placeholder="' + campo.placeholder + '">';
      var input = grupo.querySelector("input");
      input.value = leer(campo);
      input.addEventListener("input", function () {
        var valor = normalizar(campo, input.value);
        guardar(campo, valor);
        aplicar(raiz, campo, valor);
      });
      input.addEventListener("change", function () { input.value = normalizar(campo, input.value); });
      div.appendChild(grupo);
    });
    var ayuda = document.createElement("span");
    ayuda.className = "fp-caja-apellido__ayuda";
    var que = campos.map(function (c) { return c.ayuda; }).join(" y ");
    ayuda.textContent = "Escribe " + que + " y los comandos de la web " + (campos.length > 1 ? "los" : "lo") +
      " llevarán puestos al copiarlos. Se guarda en este navegador.";
    if (campos.length === 1) ayuda.textContent = ayuda.textContent.replace("puestos", "puesto");
    div.appendChild(ayuda);
    return div;
  }

  function iniciar() {
    var raiz = document.querySelector(".md-content__inner");
    if (!raiz || raiz.querySelector(".fp-caja-apellido")) return;
    var usados = CAMPOS.filter(function (campo) {
      if (campo.paginas && !campo.paginas.test(location.pathname)) return false;
      return preparar(raiz, campo) > 0;
    });
    if (!usados.length) return;  // página sin comandos personalizables: no se pone la caja
    var h1 = raiz.querySelector("h1");
    var div = caja(raiz, usados);
    if (h1) h1.insertAdjacentElement("afterend", div); else raiz.insertBefore(div, raiz.firstChild);
    usados.forEach(function (campo) { aplicar(raiz, campo, normalizar(campo, leer(campo))); });
  }

  // Si otra pestaña cambia el apellido o el usuario, esta también se actualiza
  window.addEventListener("storage", function (e) {
    var raiz = document.querySelector(".md-content__inner");
    if (!raiz) return;
    CAMPOS.forEach(function (campo) {
      if (e.key !== campo.clave) return;
      var input = document.getElementById(campo.id);
      if (input) input.value = e.newValue || "";
      aplicar(raiz, campo, normalizar(campo, e.newValue));
    });
  });

  if (window.document$ && typeof window.document$.subscribe === "function") window.document$.subscribe(iniciar);
  else if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
