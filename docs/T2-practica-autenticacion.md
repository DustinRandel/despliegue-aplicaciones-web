---
title: 'Práctica 2.3 - Autenticación y control de acceso'
---

<!--
NOTA PARA EL PROFESOR (no se muestra al alumnado):

ENTREGA (16/11/2026): cuenta como ejercicio, solo el documento de evidencias, sin demostración ni
entrevista (decisión del profesor para P2.2–P2.5).

Reescrita a partir de old.P1.2.md ("Práctica 2.2 – Autenticación en Nginx"). Cambios:
  - Va DESPUÉS de HTTPS (P2.2): la autenticación básica manda usuario y contraseña en base64, que no es cifrado.
    Se demuestra con curl -v (cabecera Authorization) y base64 -d.
  - htpasswd (paquete apache2-utils, solo utilidades: no instala Apache) con -B (bcrypt) en lugar del truco
    echo + openssl passwd -apr1 del original, que dejaba ficheros mal formados con facilidad.
  - Permisos del .htpasswd: root:www-data 640. Con 600, los trabajadores (www-data) no lo pueden leer y Nginx
    responde 500 (comprobado; sale "Permission denied" en el error.log). Es un buen ejercicio de diagnóstico.
  - Proteger solo una página: elements.html de la plantilla Phantom (web2), con location exacta (=).
    El original usaba contact.html de otra plantilla.
  - Restricción por IP con la IP REAL del anfitrión en la red Host-only (192.168.56.1), comprobada desde
    Windows (bloqueado) y desde la propia VM (permitido).
  - Cuestiones finales: las 3 de allow/deny/satisfy del original, corregidas (la 2 del original tenía un
    título roto). La 4 (web de Jeff Bezos) se sustituye por una sobre base64.

VALIDADA el 05/10/2026 (VM Debian 13.7, nginx 1.26.3). htpasswd -B genera bcrypt ($2y$05$) y nginx lo acepta.
  Comprobado: 600 en .htpasswd -> 500 + "Permission denied"; 640 root:www-data -> 200.

Validado en VM el 15/11/2026, a continuación de la P2.2 (nginx 1.26.3, curl 8.12.1 de Windows). Comprobados también
la tarea de satisfy (all: sin=401, mala=401, buena=200; any desde la IP permitida: 200 siempre) y la cuestión 5
(600 -> 500 y "[crit] open() "/etc/nginx/.htpasswd" failed (13: Permission denied)"). Cambios:
  - Apartado 4: el curl -v se lanza DESDE LA VM, que no resuelve web2.garcia.test: no salía nada. Ahora lleva
    --resolve web2.garcia.test:443:127.0.0.1 y el recuadro que explica --resolve se ha movido aquí, donde se usa
    por primera vez (el apartado 6 remite a él).
  - Apartado 3: añadida la cuarta prueba (usuario inexistente "nadie") que el registro de ejemplo ya mostraba, y
    salidas y registros reales de la prueba sobre la portada (se quita la nota de que eran de elements.html).
  - htpasswd -c crea el fichero 644, legible por todos: se dice antes del chmod, para que se vea por qué hace falta.
PENDIENTE DE CAPTURA: ventana de usuario y contraseña del navegador. Chrome sin ventana no la muestra: la hace el
profesor con su VM.
Validada paso a paso por el profesor el 01/12/2026 (VM Debian, Chrome en inglés, curl de Windows), apartados 2 a 6.
  Reescritos para que se entiendan: ir y venir del 401, permisos explicados, pasos con fichero y recarga, opciones
  del curl -v, caché del navegador, orden de allow/deny y satisfy con tablas de resultados para all y any.
-->

# Práctica 2.3 - Autenticación y control de acceso en Nginx

!!! tip "Cuándo se hace"
    En el **bloque 4** de la [teoría del Tema 2](T2-arquitectura-web.md), con la [práctica 2.2](T2-practica-https.md) terminada: tus dos sitios ya funcionan por HTTPS.

!!! abstract "Objetivos"
    Al terminar esta práctica deberás ser capaz de:

    1. Crear un fichero de usuarios y contraseñas para Nginx, con los permisos correctos.
    2. Proteger un sitio entero, o solo una parte, con autenticación básica de HTTP.
    3. Explicar por qué la autenticación básica solo es aceptable sobre HTTPS.
    4. Permitir o denegar el acceso según la IP del cliente.
    5. Combinar las dos condiciones (IP y contraseña) con `satisfy`.

!!! info "Antes de empezar"
    - La práctica 2.2 funciona: `web1` y `web2` responden por HTTPS y el HTTP te lleva a HTTPS.
    - Tienes la instantánea `p2.2-https`. Si algo se rompe sin remedio, vuelves a ella.

    En los ejemplos aparece `garcia`: escribe **tu** apellido en todos los comandos y ficheros.

!!! info "Dónde se escribe cada comando"
    Trabajas con dos equipos, y cada bloque de comandos lleva arriba una etiqueta con el suyo:

    - **Máquina virtual (por SSH)**: en la sesión SSH de tu Debian. El *prompt* es el de la máquina, `usuario@debian-tuapellido`.
    - **Tu ordenador**: en una terminal de tu propio equipo (PowerShell en Windows, Terminal en Linux o macOS) o en su navegador.

    Lo que cambia la configuración de Nginx o mira sus registros se hace en la máquina virtual. Lo que hace de visitante de la web (el navegador y casi todos los `curl`) se hace en tu ordenador. El apartado 2 va entero en la máquina virtual, igual que el 4; en el 3, el 5 y el 6 usas los dos. Los bloques sin etiqueta son lo que te tiene que salir o el contenido de un fichero.

---

## 1. Autenticación básica: qué es y qué no es

La **autenticación básica** de HTTP es la forma más sencilla de pedir usuario y contraseña. No hay que programar nada: lo hacen Nginx y el navegador entre los dos.

HTTP no recuerda nada de una petición a la siguiente. Cada vez que el navegador pide algo (la página, una hoja de estilos, una imagen), para el servidor es alguien nuevo. Es como un portero sin memoria: te pide la invitación cada vez que cruzas la puerta, aunque acabes de entrar.

Así es el ir y venir cuando entras en una zona protegida:

1. El navegador pide la página, sin usuario ni contraseña.
2. Nginx responde `401 Unauthorized` con la cabecera `WWW-Authenticate: Basic realm="Zona privada"`. Es su forma de decir «para entrar aquí, identifícate».
3. Al ver esa cabecera, el navegador te enseña la ventana de usuario y contraseña.
4. Repite la petición, ahora con la cabecera `Authorization: Basic …`, que lleva tu usuario y tu contraseña.
5. Si son buenos, Nginx responde `200 OK` con la página.
6. Para cada hoja de estilos, cada imagen y cada página siguiente, el navegador vuelve a mandar la cabecera `Authorization`.

El navegador se guarda el usuario y la contraseña y los manda él solo en cada petición. Por eso, una vez dentro, no te los vuelve a pedir, y por eso, para repetir una prueba, necesitarás una ventana de incógnito nueva.

No confundas el `401` con el `403`:

| Código | Qué quiere decir | En la puerta |
|---|---|---|
| `401 Unauthorized` | No sé quién eres: identifícate | «¿Tienes invitación?» |
| `403 Forbidden` | Sé quién eres, o de dónde vienes, y no puedes pasar | «Tú no entras» |

!!! danger "Base64 no es cifrado"
    El navegador manda usuario y contraseña en **base64**, que es solo otra forma de escribir el texto, no un cifrado: cualquiera lo deshace en un segundo. Por eso la autenticación básica **solo** se usa sobre HTTPS, y por eso esta práctica va después de la 2.2. Lo comprobarás en el apartado 4.

## 2. Crear los usuarios

Vas a crear dos usuarios: el primero con **tu nombre** y el segundo con **tu primer apellido**, los dos en minúsculas y sin tildes. En los ejemplos son `ana` y `garcia`: cámbialos por los tuyos en todos los comandos.

Las contraseñas no se guardan tal cual, sino su **hash**.

!!! info "Qué es un hash"
    Un hash es el resultado de pasar la contraseña por un cálculo que solo funciona en un sentido. Es como hacer un batido: de la fruta sale el batido, pero del batido no puedes volver a sacar la fruta.

    Nginx no guarda tu contraseña, guarda su hash. Cuando entras, calcula el hash de lo que has escrito y lo compara con el guardado: si coinciden, la contraseña es buena. Así, quien consiga el fichero no ve ninguna contraseña. Lo único que puede hacer es probar contraseñas una a una hasta dar con una que produzca el mismo hash, y por eso el fichero se protege igualmente (lo harás más abajo).

El fichero lo crea la herramienta `htpasswd`, del paquete `apache2-utils` (solo trae utilidades: no instala Apache):

```sh { .vm }
sudo apt install apache2-utils
```

!!! tip "Contraseñas para la práctica"
    Usa contraseñas inventadas, nunca una que uses de verdad: en el apartado 4 la vas a ver en claro. Por ejemplo, `daw1234` para el primer usuario y `daw5678` para el segundo. Que sean distintas te permite comprobar después que Nginx mira la contraseña de cada usuario.

Crea el fichero con el primer usuario:

```sh { .vm }
sudo htpasswd -c -B /etc/nginx/.htpasswd ana
```

| Opción | Qué hace |
|---|---|
| `-c` | **Crea** el fichero. Si ya existía, lo vacía antes y se pierden los usuarios que tuviera |
| `-B` | Calcula el hash con **bcrypt**, un algoritmo pensado para contraseñas |

Te pedirá la contraseña dos veces. Mientras la escribes no se ve nada, ni siquiera asteriscos: es normal. Si las dos coinciden, responde:

```
Adding password for user ana
```

Ahora el segundo usuario, **sin** `-c`, porque el fichero ya existe:

```sh { .vm }
sudo htpasswd -B /etc/nginx/.htpasswd garcia
```

```
Adding password for user garcia
```

!!! warning "La `-c`, solo la primera vez"
    Si repites la `-c` al añadir el segundo usuario, `htpasswd` vacía el fichero y solo queda el último. Si te pasa, vuelve a añadir el primero sin `-c`.

    Al revés, si se te olvida la `-c` la primera vez, no pasa nada grave: `htpasswd` se niega y te lo dice (`cannot modify file /etc/nginx/.htpasswd; use '-c' to create it`).

    Para cambiar la contraseña de un usuario que ya existe, repite el comando sin `-c`: responde `Updating password for user …`.

Mira el fichero:

```sh { .vm }
sudo cat /etc/nginx/.htpasswd
```

```
ana:$2y$05$t.a7gZP1RSQjjPlVmfEDZ.cu/okQS9Yo0x3t2KtQaS8Ch97uw5b0C
garcia:$2y$05$bLVXsPT.zrFdngCi1IjToOW.Zr9j/yha06/eOspljIG7shkY.O/QG
```

Hay una línea por usuario: el nombre, dos puntos y el hash. Tus hashes serán distintos de estos aunque uses las mismas contraseñas. La contraseña no aparece en ningún sitio.

| Trozo del hash | Qué es |
|---|---|
| `$2y$` | El algoritmo: bcrypt |
| `05` | El coste: cuánto trabajo lleva calcular el hash. Cuanto más alto, más tarda quien intente adivinar contraseñas probando |
| Los 22 caracteres siguientes | La **sal**: unos caracteres al azar que se mezclan con la contraseña. Por eso la misma contraseña da un hash distinto cada vez |
| El resto | El hash en sí |

### Permisos del fichero

En Linux, cada fichero tiene un **dueño** y un **grupo**, y los permisos se dan a tres tipos de usuario:

| Quién | En este fichero |
|---|---|
| El dueño | `root` |
| El grupo | Hasta ahora `root`. Lo cambiarás a `www-data`, el usuario con el que trabaja Nginx |
| El resto | Cualquier otro usuario de la máquina, también el tuyo cuando no usas `sudo` |

Mira cómo lo ha dejado `htpasswd`:

```sh { .vm }
ls -l /etc/nginx/.htpasswd
```

```
-rw-r--r-- 1 root root 136 Dec  1 19:33 /etc/nginx/.htpasswd
```

Los permisos son los nueve caracteres después del primer guion, en tres grupos de tres: `rw-` para el dueño, `r--` para el grupo y `r--` para el resto. La `r` es leer y la `w`, escribir. Con este `644`, **el resto** puede leer el fichero, así que cualquier usuario de la máquina podría copiarse los hashes y ponerse a adivinar contraseñas.

Es como el cuaderno de firmas de una oficina: lo escribe el jefe (`root`), lo tiene que poder consultar el de recepción (Nginx), y no debe quedar abierto encima del mostrador para quien pase.

Nginx comprueba las contraseñas desde sus trabajadores, que funcionan como `www-data` (lo viste en el apartado 6 de la teoría). Así que el reparto que buscas es este:

| Quién | Qué puede hacer | Por qué |
|---|---|---|
| `root` | Leer y escribir | Es quien añade y cambia usuarios |
| `www-data` | Solo leer | Nginx necesita leer los hashes para comprobar cada contraseña |
| El resto | Nada | No tiene nada que hacer con el fichero |

Primero pon `www-data` como grupo del fichero (`root:www-data` quiere decir dueño `root`, grupo `www-data`):

```sh { .vm }
sudo chown root:www-data /etc/nginx/.htpasswd
```

Después los permisos. Cada cifra es un tipo de usuario, y se forma sumando 4 para leer y 2 para escribir: `6` (4 + 2, leer y escribir) para el dueño, `4` (solo leer) para el grupo y `0` (nada) para el resto.

```sh { .vm }
sudo chmod 640 /etc/nginx/.htpasswd
ls -l /etc/nginx/.htpasswd
```

```
-rw-r----- 1 root www-data 136 Dec  1 19:35 /etc/nginx/.htpasswd
```

Ahora pone `rw-r-----` y el grupo es `www-data`. Compruébalo con dos pruebas. Sin `sudo`, tú eres «el resto» y no puedes leerlo:

```sh { .vm }
cat /etc/nginx/.htpasswd
```

```
cat: /etc/nginx/.htpasswd: Permission denied
```

Como `www-data`, sí:

```sh { .vm }
sudo -u www-data cat /etc/nginx/.htpasswd
```

Salen tus dos líneas. Si `www-data` no pudiera leerlo, Nginx respondería `500 Internal Server Error` aunque escribieras bien la contraseña.

<!-- VALIDAR VM: que el error 500 sea lo que sale si www-data no puede leer (en error.log: open() "/etc/nginx/.htpasswd" failed (13: Permission denied)). Tamaño 136, permisos, Permission denied y lectura como www-data ya comprobados en la VM de Dustin (01/12). -->

## 3. Proteger un sitio entero

Vas a poner contraseña a todo `web2`: la portada, las páginas, las imágenes y las hojas de estilos.

### Pedir la contraseña

Abre la configuración de `web2`:

```sh { .vm }
sudo nano /etc/nginx/sites-available/web2.garcia.test
```

El fichero tiene dos bloques `server`. El primero escucha en el puerto 80 y solo te manda a HTTPS: **no lo toques**. El cambio va en el **segundo**, el que tiene `listen 443 ssl`.

Busca en el segundo bloque el `location /`:

```nginx
    location / {
        try_files $uri $uri/ =404;
    }
```

Y añádele dos líneas para que quede así:

```nginx
    location / {
        auth_basic           "Zona privada de web2";
        auth_basic_user_file /etc/nginx/.htpasswd;
        try_files $uri $uri/ =404;
    }
```

| Línea | Qué hace |
|---|---|
| `auth_basic "Zona privada de web2";` | Pide usuario y contraseña. El texto es el nombre de la zona, el *realm*, y es lo que va en la cabecera `WWW-Authenticate` |
| `auth_basic_user_file /etc/nginx/.htpasswd;` | Le dice a Nginx dónde está la lista de usuarios: el fichero que acabas de crear |

La primera línea pone un portero en la puerta y la segunda le da el cuaderno de firmas.

Guarda con `Ctrl+O` e Intro y sal con `Ctrl+X`. Comprueba la configuración y recarga:

```sh { .vm }
sudo nginx -t && sudo systemctl reload nginx
```

```
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

Si sale un error en lugar de estas dos líneas, casi siempre es un `;` que falta al final de una de las dos líneas nuevas. El error dice en qué línea del fichero está.

### Probarlo con el navegador

Abre una **ventana de incógnito** en tu ordenador y entra en `https://web2.garcia.test`. Te pedirá usuario y contraseña.

![Ventana de usuario y contraseña de Chrome al entrar en web2](img/T2-autenticacion-ventana.png){ width="420" }

Chrome no enseña el nombre de la zona («Zona privada de web2»), solo la dirección. Si tienes Chrome en inglés, pone *Sign in*, *Username* y *Password*; en castellano, *Iniciar sesión*, *Nombre de usuario* y *Contraseña*.

Entra con tu primer usuario (`ana` y `daw1234` en el ejemplo): sale la página de `web2`. Abre otra ventana de incógnito y entra con el segundo (`garcia` y `daw5678`): también tiene que funcionar.

!!! tip "El navegador recuerda la contraseña y la página"
    Una vez que entras, el navegador guarda el usuario y la contraseña y no te los vuelve a pedir. Además guarda una copia de las páginas que ha visto (la **caché**), y a veces te la enseña sin preguntar al servidor. Las dos cosas hacen que una prueba parezca que no funciona cuando sí funciona.

    Lo más sencillo es abrir una **ventana de incógnito nueva** para cada prueba: empieza sin contraseñas y sin caché. Si prefieres la ventana normal:

    - `Ctrl+Shift+R` (o `Ctrl+F5`) recarga la página pidiéndosela otra vez al servidor.
    - Con las herramientas de desarrollo abiertas (`F12`), en la pestaña *Network* (*Red*), marca *Disable cache* (*Inhabilitar caché*): mientras estén abiertas, Chrome no usa la caché.
    - `Ctrl+Shift+Supr` borra la caché: marca solo *Cached images and files* (*Archivos e imágenes almacenados en caché*).

    Ninguna de las tres hace que Chrome olvide el usuario y la contraseña. Para eso, cierra **todas** sus ventanas o escribe `chrome://restart` en la barra de direcciones.

### Probarlo con curl

Ahora haz cuatro pruebas desde una terminal de tu ordenador. La opción `-I` pide solo las cabeceras de la respuesta, y `-u` manda un usuario y una contraseña. Lánzalas de una en una y fíjate en la primera línea de cada respuesta.

=== "Windows (PowerShell)"

    ```powershell { .pc }
    curl.exe -kI https://web2.garcia.test
    curl.exe -kI -u ana:daw5678 https://web2.garcia.test
    curl.exe -kI -u ana:daw1234 https://web2.garcia.test
    curl.exe -kI -u nadie:loquesea https://web2.garcia.test
    ```

=== "Linux / macOS"

    ```sh { .pc }
    curl -kI https://web2.garcia.test
    curl -kI -u ana:daw5678 https://web2.garcia.test
    curl -kI -u ana:daw1234 https://web2.garcia.test
    curl -kI -u nadie:loquesea https://web2.garcia.test
    ```

```
HTTP/1.1 401 Unauthorized
Server: nginx
Content-Length: 172
WWW-Authenticate: Basic realm="Zona privada de web2"

HTTP/1.1 401 Unauthorized
Server: nginx
Content-Length: 172
WWW-Authenticate: Basic realm="Zona privada de web2"

HTTP/1.1 200 OK
Server: nginx
Content-Length: 8654

HTTP/1.1 401 Unauthorized
Server: nginx
Content-Length: 172
WWW-Authenticate: Basic realm="Zona privada de web2"
```

Se han quitado algunas cabeceras (`Date`, `Connection`…) para que se vea mejor. Cada respuesta se explica así:

| Prueba | Respuesta | Por qué |
|---|---|---|
| Sin usuario | `401` y `WWW-Authenticate` | Nginx te pide que te identifiques. Esa cabecera es la que hace que el navegador enseñe la ventana |
| `ana` con la contraseña de `garcia` | `401` | Nginx comprueba la contraseña de **cada** usuario: no vale cualquiera de las del fichero |
| `ana` con su contraseña | `200 OK` | Te deja pasar |
| `nadie`, un usuario que no existe | `401` | No está en el fichero |

Fíjate también en el tamaño (`Content-Length`): el `401` pesa 172 bytes, que es la página de error de Nginx; el `200`, 8654, que es la portada de `web2` de verdad.

### Qué queda en los registros

Vuelve a la máquina virtual:

```sh { .vm }
sudo tail -n 4 /var/log/nginx/web2.access.log
sudo tail -n 2 /var/log/nginx/web2.error.log
```

```
192.168.56.1 - - [15/Nov/2026:19:33:50 +0100] "HEAD / HTTP/1.1" 401 0 "-" "curl/8.12.1"
192.168.56.1 - ana [15/Nov/2026:19:33:50 +0100] "HEAD / HTTP/1.1" 401 0 "-" "curl/8.12.1"
192.168.56.1 - ana [15/Nov/2026:19:33:50 +0100] "HEAD / HTTP/1.1" 200 0 "-" "curl/8.12.1"
192.168.56.1 - nadie [15/Nov/2026:19:33:50 +0100] "HEAD / HTTP/1.1" 401 0 "-" "curl/8.12.1"

2026/11/15 19:33:50 [error] 1235#1235: *17 user "ana": password mismatch, client: 192.168.56.1, server: web2.garcia.test, request: "HEAD / HTTP/1.1", host: "web2.garcia.test"
2026/11/15 19:33:50 [error] 1234#1234: *19 user "nadie" was not found in "/etc/nginx/.htpasswd", client: 192.168.56.1, server: web2.garcia.test, request: "HEAD / HTTP/1.1", host: "web2.garcia.test"
```

Mira que la fecha y la hora sean las de tus pruebas: `tail` enseña las últimas líneas aunque sean de otro día. La hora del registro puede ir una hora por delante de la que dice `curl`: el registro usa la hora de España y las cabeceras, la de Greenwich (GMT).

**En el de accesos**, el tercer campo es ahora el **usuario**, donde antes había un `-`. Sale el que se intentó, aunque la contraseña fuera mala. La primera línea tiene un `-` porque no mandaste ninguno. Si entras con el navegador, tu usuario sale también en las líneas de las hojas de estilos y las imágenes: el navegador manda la cabecera en cada petición.

**En el de errores**, cada fallo tiene su motivo: una contraseña que no coincide (`password mismatch`) o un usuario que no existe (`was not found`).

<!-- VALIDAR VM: que con el navegador el usuario salga también en las líneas del CSS y las imágenes del access.log. -->

## 4. Lo que viaja por la red

Vas a ver con tus propios ojos qué lleva la cabecera `Authorization`.

!!! info "Este apartado, en la máquina virtual"
    Hasta ahora los `curl` iban en tu ordenador. Este va en la sesión SSH de la máquina virtual, porque usa `grep`, `/dev/null` y `base64`, que son de Linux y en PowerShell no existen.

### Ver qué envía curl

```sh { .vm }
curl -vsk -u ana:daw1234 --resolve web2.garcia.test:443:127.0.0.1 https://web2.garcia.test -o /dev/null 2>&1 | grep -i '> authorization'
```

Es largo, pero cada trozo hace una cosa:

| Trozo | Qué hace |
|---|---|
| `-v` | Enseña toda la conversación con el servidor. Las líneas que empiezan por `>` son lo que **envía** `curl` |
| `-s` | Quita la barra de progreso |
| `-k` | Acepta el certificado autofirmado |
| `-u ana:daw1234` | Tu usuario y tu contraseña |
| `--resolve web2.garcia.test:443:127.0.0.1` | Le dice a qué IP conectar (ver el recuadro de abajo) |
| `-o /dev/null` | Tira la página: no la necesitas |
| `2>&1 \| grep -i '> authorization'` | De toda la conversación, se queda solo con la línea de la cabecera `Authorization` |

!!! info "`--resolve`"
    La máquina virtual no tiene tu fichero `hosts`, así que no sabe que `web2.garcia.test` es ella misma: sin esta opción, `curl` no llega a conectar y no verías nada. `--resolve` le dice a qué IP conectar para ese nombre y ese puerto, sin tocar ningún fichero. `127.0.0.1` es siempre el propio equipo.

```
> Authorization: Basic YW5hOmRhdzEyMzQ=
```

Sale una sola línea: con `-u`, `curl` manda la cabecera desde la primera petición, sin esperar al `401`. El texto del final es tu usuario y tu contraseña, disfrazados. El tuyo será distinto del ejemplo, porque depende de tu usuario y de tu contraseña.

### Quitarle el disfraz

Copia lo que va después de `Basic` y descodifícalo:

```sh { .vm }
echo 'YW5hOmRhdzEyMzQ=' | base64 -d; echo
```

```
ana:daw1234
```

Sale tu usuario, dos puntos y tu contraseña, todo legible, y no has necesitado ninguna clave para sacarlo.

**Base64 no es un cifrado.** Es como el código Morse: parece que no se entiende, pero cualquiera que tenga la tabla lo lee. Sirve para que el texto viaje sin caracteres raros, no para esconderlo. Y esta cabecera va en **todas** las peticiones.

Lo que protege tu contraseña es el **HTTPS** de la práctica 2.2. TLS mete la petición entera, cabeceras incluidas, en un sobre cerrado que solo abre el servidor. Si esta petición viajara por HTTP, cualquiera que escuchara la red vería esa línea y, con un `base64 -d`, tendría tu contraseña.

## 5. Proteger solo una parte

Normalmente no se protege una web entera, sino una zona, como un panel de administración. Vas a dejar abierta la portada de `web2` y poner contraseña solo a la página `elements.html`. Es como cambiar de sitio al portero: antes estaba en la puerta del edificio y ahora se pone en la puerta de un despacho.

### Mover la contraseña

```sh { .vm }
sudo nano /etc/nginx/sites-available/web2.garcia.test
```

En el segundo bloque `server`, el de `listen 443 ssl`, **quita** las dos líneas `auth_basic` del `location /` y añade **justo debajo** un `location` nuevo. Esa parte del fichero tiene que quedar así:

```nginx
    location / {
        try_files $uri $uri/ =404;
    }

    location = /elements.html {
        auth_basic           "Zona privada de web2";
        auth_basic_user_file /etc/nginx/.htpasswd;
    }

    location ~ /\.git {
        deny all;
    }
```

El `location ~ /\.git` ya lo tenías de la práctica 2.1: déjalo como está.

Lo importante es el `=`. Sin él, un `location` vale para todas las direcciones que **empiezan** por ese texto. Con `=`, solo para esa dirección **exacta**. Cuando alguien pide `/elements.html`, Nginx elige primero la coincidencia exacta, y ahí está la contraseña. Todo lo demás pasa por `location /`, que ya no la pide. Este bloque no necesita `try_files`: Nginx busca el fichero en la carpeta del `root` igualmente.

Guarda, sal, comprueba y recarga:

```sh { .vm }
sudo nginx -t && sudo systemctl reload nginx
```

### Probarlo con curl

Ahora solo te interesa el código de respuesta: `-o` tira la página y `-w "%{http_code}\n"` escribe solo el código.

=== "Windows (PowerShell)"

    ```powershell { .pc }
    curl.exe -sSk -o NUL -w "%{http_code}\n" https://web2.garcia.test/
    curl.exe -sSk -o NUL -w "%{http_code}\n" https://web2.garcia.test/elements.html
    curl.exe -sSk -o NUL -w "%{http_code}\n" -u ana:daw1234 https://web2.garcia.test/elements.html
    ```

=== "Linux / macOS"

    ```sh { .pc }
    curl -sSk -o /dev/null -w "%{http_code}\n" https://web2.garcia.test/
    curl -sSk -o /dev/null -w "%{http_code}\n" https://web2.garcia.test/elements.html
    curl -sSk -o /dev/null -w "%{http_code}\n" -u ana:daw1234 https://web2.garcia.test/elements.html
    ```

    En Linux y macOS es `-o /dev/null`. Con `-o NUL` se crearía un archivo llamado `NUL` en tu carpeta.

```
200
401
200
```

| Prueba | Código | Por qué |
|---|---|---|
| Portada, sin usuario | `200` | Ya no hay portero en la entrada |
| `elements.html`, sin usuario | `401` | El despacho sí lo tiene |
| `elements.html`, con tu usuario | `200` | Con tu contraseña, entras |

La `-s` quita la barra de progreso que `curl` enseña al guardar la página con `-o`, y la `-S` hace que, si algo falla, se vea el error.

### Probarlo con el navegador

Abre una **ventana de incógnito nueva** (la de antes ya tiene tu contraseña guardada) y entra en `https://web2.garcia.test`. La portada sale sin pedir nada. Abre el menú de la plantilla y pulsa **Elements**: ahora sí sale la ventana de usuario y contraseña.

!!! warning "En la ventana normal, Elements entra sin contraseña"
    No es que esté mal. Chrome guardó `elements.html` en la caché cuando aún era pública, o tiene tu contraseña de antes, y te enseña la página sin preguntar al servidor. Lo verás en el registro: de esa visita no hay ninguna línea. Prueba siempre en una ventana de incógnito nueva, o con lo del recuadro «El navegador recuerda la contraseña y la página» del apartado 3.

Si quieres verlo en el registro, en la máquina virtual:

```sh { .vm }
sudo tail -n 3 /var/log/nginx/web2.access.log
```

Las peticiones a la portada llevan un `-` donde iría el usuario. La de `elements.html` con tu usuario lleva `ana`.

## 6. Control de acceso por IP

Ahora el portero no pide contraseña: mira **desde dónde** vienes. Nginx puede dejar pasar o no según la IP del cliente, con `allow` (permitir) y `deny` (denegar).

Las reglas se leen **en orden**, de arriba abajo, y se aplica la **primera que coincide**; las de debajo ya no se miran. Es una lista de invitados que el portero lee desde arriba hasta encontrar tu nombre.

Este apartado se hace en `web1`. Tu ordenador, visto desde la máquina virtual, tiene la IP `192.168.56.1`: es la que sale en todos los registros desde la práctica 2.1.

### Bloquear tu ordenador

```sh { .vm }
sudo nano /etc/nginx/sites-available/web1.garcia.test
```

En el segundo bloque `server`, el de `listen 443 ssl`, deja el `location /` así:

```nginx
    location / {
        deny  192.168.56.1;
        allow all;
        try_files $uri $uri/ =404;
    }
```

Es decir: a tu ordenador no lo dejes pasar; al resto, sí.

```sh { .vm }
sudo nginx -t && sudo systemctl reload nginx
```

Así se leen las reglas según quién llegue:

| Quién llega | `deny 192.168.56.1` | `allow all` | Resultado |
|---|---|---|---|
| Tu ordenador (`192.168.56.1`) | Coincide: se para aquí | No llega a mirarla | `403` |
| La propia máquina (`127.0.0.1`) | No coincide: sigue | Coincide | `200` |

El orden importa. Si pusieras `allow all` primero, todo el mundo coincidiría con esa línea, también tu ordenador, y el `deny` no se miraría nunca.

### Probar desde los dos lados

Son dos comandos y cada uno va en un sitio: el primero en una terminal de tu ordenador, el segundo en la sesión SSH de la máquina virtual.

**En tu ordenador**, que llega a la máquina desde `192.168.56.1`:

=== "Windows (PowerShell)"

    ```powershell { .pc }
    curl.exe -sSk -o NUL -w "%{http_code}\n" https://web1.garcia.test/
    ```

=== "Linux / macOS"

    ```sh { .pc }
    curl -sSk -o /dev/null -w "%{http_code}\n" https://web1.garcia.test/
    ```

```
403
```

**En la máquina virtual**, por SSH (el *prompt* tiene que ser el de la máquina, `usuario@debian-tuapellido`):

```sh { .vm }
curl -sSk --resolve web1.garcia.test:443:127.0.0.1 -o /dev/null -w "%{http_code}\n" https://web1.garcia.test/
```

```
200
```

La misma web da `403` en un sitio y `200` en el otro. Lo único que cambia es desde dónde preguntas: la máquina se conecta a sí misma desde `127.0.0.1`, con el `--resolve` del apartado 4, y esa IP no está en el `deny`.

!!! warning "Si te sale `000`"
    `000` no es una respuesta de Nginx: quiere decir que `curl` no ha llegado a conectar, y en la línea de arriba te dice por qué.

    - `Could not connect to server` o `Connection refused` con el comando del `--resolve`: lo has lanzado en tu ordenador. `127.0.0.1` es siempre el equipo donde escribes el comando, y en tu ordenador no hay ningún Nginx. Lánzalo en la sesión SSH de la máquina virtual.
    - `Connection refused` desde la máquina virtual: Nginx está parado. Mira `sudo nginx -t` y `systemctl status nginx`.
    - `Could not resolve host`: el nombre no está bien escrito, o no es el mismo en el `--resolve` y en la URL.

Mira el registro de errores de `web1`:

```sh { .vm }
sudo tail -n 1 /var/log/nginx/web1.error.log
```

```
2026/11/15 19:34:39 [error] 1420#1420: *25 access forbidden by rule, client: 192.168.56.1, server: web1.garcia.test, request: "GET / HTTP/1.1", host: "web1.garcia.test"
```

El acceso está prohibido «por regla» (*by rule*): lo ha rechazado tu `deny`, no un problema de permisos de ficheros.

### Combinar IP y contraseña: `satisfy`

Imagina una discoteca con **dos controles** en la puerta:

- **La lista**: «¿estás en la lista?». Son `allow` y `deny`, que miran tu IP.
- **La invitación**: «¿tienes invitación?». Es `auth_basic`, que mira tu usuario y tu contraseña.

Cuando un `location` tiene los dos, alguien tiene que decidir si hay que pasar **los dos** controles o si basta con **uno**. Eso es `satisfy`:

| `satisfy` | Entras si… | En la discoteca |
|---|---|---|
| `all` (si no pones nada) | Tu IP está permitida **y** la contraseña es buena | Tienes que estar en la lista **y** tener invitación |
| `any` | Tu IP está permitida **o** la contraseña es buena | Te basta con estar en la lista **o** tener invitación |

!!! question "Tarea"
    Prueba los dos modos en `web1` y apunta lo que sale en cada prueba. Lo vas a necesitar para la evidencia 9 y para las cuestiones.

#### Los dos controles a la vez: `satisfy all`

```sh { .vm }
sudo nano /etc/nginx/sites-available/web1.garcia.test
```

Cambia el `location /` del segundo bloque `server` por este. La lista está al revés que antes: tu ordenador sí y el resto no, y además con contraseña.

```nginx
    location / {
        satisfy all;
        allow 192.168.56.1;
        deny  all;
        auth_basic           "Zona privada de web1";
        auth_basic_user_file /etc/nginx/.htpasswd;
        try_files $uri $uri/ =404;
    }
```

```sh { .vm }
sudo nginx -t && sudo systemctl reload nginx
```

Prueba desde tu ordenador sin usuario, con una contraseña mala y con la buena:

=== "Windows (PowerShell)"

    ```powershell { .pc }
    curl.exe -sSk -o NUL -w "%{http_code}\n" https://web1.garcia.test/
    curl.exe -sSk -o NUL -w "%{http_code}\n" -u ana:daw5678 https://web1.garcia.test/
    curl.exe -sSk -o NUL -w "%{http_code}\n" -u ana:daw1234 https://web1.garcia.test/
    ```

=== "Linux / macOS"

    ```sh { .pc }
    curl -sSk -o /dev/null -w "%{http_code}\n" https://web1.garcia.test/
    curl -sSk -o /dev/null -w "%{http_code}\n" -u ana:daw5678 https://web1.garcia.test/
    curl -sSk -o /dev/null -w "%{http_code}\n" -u ana:daw1234 https://web1.garcia.test/
    ```

Y desde la máquina virtual, con la contraseña buena:

```sh { .vm }
curl -sSk --resolve web1.garcia.test:443:127.0.0.1 -o /dev/null -w "%{http_code}\n" -u ana:daw1234 https://web1.garcia.test/
```

| Prueba | ¿En la lista? | ¿Contraseña buena? | Código |
|---|---|---|---|
| Ordenador, sin usuario | Sí | No | `401` |
| Ordenador, contraseña mala | Sí | No | `401` |
| Ordenador, contraseña buena | Sí | Sí | `200` |
| Máquina virtual, contraseña buena | No | Sí | `403` |

Desde la máquina virtual no entras aunque la contraseña esté bien, porque no estás en la lista. Con `all` hay que pasar los dos controles.

#### Con uno basta: `satisfy any`

Vuelve a abrir el fichero y cambia **solo** la línea `satisfy all;` por esta:

```nginx
        satisfy any;
```

Recarga. Si no recargas, Nginx sigue con `all` y te saldrán los mismos códigos que antes:

```sh { .vm }
sudo nginx -t && sudo systemctl reload nginx
```

Desde tu ordenador, sin usuario:

=== "Windows (PowerShell)"

    ```powershell { .pc }
    curl.exe -sSk -o NUL -w "%{http_code}\n" https://web1.garcia.test/
    ```

=== "Linux / macOS"

    ```sh { .pc }
    curl -sSk -o /dev/null -w "%{http_code}\n" https://web1.garcia.test/
    ```

Desde la máquina virtual, sin usuario y con la contraseña buena:

```sh { .vm }
curl -sSk --resolve web1.garcia.test:443:127.0.0.1 -o /dev/null -w "%{http_code}\n" https://web1.garcia.test/
curl -sSk --resolve web1.garcia.test:443:127.0.0.1 -o /dev/null -w "%{http_code}\n" -u ana:daw1234 https://web1.garcia.test/
```

| Prueba | ¿En la lista? | ¿Contraseña buena? | Código |
|---|---|---|---|
| Ordenador, sin usuario | Sí | No | `200` |
| Máquina virtual, sin usuario | No | No | `401` |
| Máquina virtual, contraseña buena | No | Sí | `200` |

Tu ordenador entra sin contraseña porque está en la lista, y la máquina virtual entra porque tiene la contraseña. Con `any` basta con pasar uno de los dos controles. Cuando no pasas ninguno, Nginx responde `401` y no `403`: todavía puedes entrar si te identificas.

Es lo que se usa, por ejemplo, para que la gente de la oficina (una IP conocida) entre directamente y quien trabaja desde casa entre con contraseña.

<!-- VALIDAR VM: tabla de satisfy any (200 / 401 / 200). Comprobada con nginx en local (contenedor): lista sin usuario 200, fuera sin usuario 401, fuera con la buena 200, fuera con la mala 401. En la prueba de Dustin del 01/12 salió 401 / 403 / 403, que es lo de all: no había recargado. -->

#### Dejar web1 como estaba

En las próximas prácticas entrarás en `web1` desde tu ordenador, y con estas reglas te pediría contraseña o te daría `403`. Abre otra vez el fichero y deja el `location /` como al principio, sin `satisfy`, `allow`, `deny` ni las dos líneas de `auth_basic`:

```nginx
    location / {
        try_files $uri $uri/ =404;
    }
```

```sh { .vm }
sudo nginx -t && sudo systemctl reload nginx
```

Comprueba desde tu ordenador que vuelve a entrar sin nada:

=== "Windows (PowerShell)"

    ```powershell { .pc }
    curl.exe -sSk -o NUL -w "%{http_code}\n" https://web1.garcia.test/
    ```

=== "Linux / macOS"

    ```sh { .pc }
    curl -sSk -o /dev/null -w "%{http_code}\n" https://web1.garcia.test/
    ```

```
200
```

Lo de `web2` (la contraseña en `elements.html`) se queda como está.

## 7. Haz una instantánea

Apaga la máquina con `sudo poweroff` y toma la instantánea `p2.3-auth`.

---

## Cuestiones finales

!!! question "Cuestión 1"
    El cliente con IP `172.1.10.15` entra en `/web_muy_guay` y se equivoca de contraseña. ¿Puede acceder? ¿Por qué?

    ```nginx
    location /web_muy_guay {
        satisfy all;
        deny  172.1.10.6;
        allow 172.1.10.15;
        allow 172.1.3.14;
        deny  all;
        auth_basic "Cuestión 1";
        auth_basic_user_file /etc/nginx/.htpasswd;
    }
    ```

!!! question "Cuestión 2"
    El mismo cliente, con la contraseña **correcta**. ¿Puede acceder? ¿Por qué?

    ```nginx
    location /web_muy_guay {
        satisfy all;
        deny  all;
        deny  172.1.10.6;
        allow 172.1.10.15;
        allow 172.1.3.14;
        auth_basic "Cuestión 2";
        auth_basic_user_file /etc/nginx/.htpasswd;
    }
    ```

!!! question "Cuestión 3"
    El mismo cliente, con la contraseña correcta. ¿Puede acceder? ¿Por qué?

    ```nginx
    location /web_muy_guay {
        satisfy any;
        deny  172.1.10.6;
        deny  172.1.10.15;
        allow 172.1.3.14;
        auth_basic "Cuestión 3";
        auth_basic_user_file /etc/nginx/.htpasswd;
    }
    ```

!!! question "Cuestión 4"
    Un compañero dice que su web es segura porque "la contraseña va codificada en base64". ¿Qué le contestas? ¿En qué condiciones es aceptable usar autenticación básica?

!!! question "Cuestión 5"
    Pon el fichero `.htpasswd` con permisos `600` y entra en la zona protegida. ¿Qué código devuelve Nginx y qué dice el registro de errores? ¿Por qué? Deja los permisos como estaban.

## Entrega

Esta práctica cuenta como un **ejercicio**: se califica solo con el **documento de evidencias**. No hay demostración en clase.

### Documento de evidencias

Un **PDF** llamado `P2.3-Apellido-Nombre.pdf` con portada, las evidencias (en texto, con comando y *prompt*) y las respuestas a las cuestiones.

| # | Qué hay que demostrar | Dónde | Comando cuya salida se pega |
|---|---|---|---|
| 1 | Los dos usuarios existen, con hash | Debian | `sudo cat /etc/nginx/.htpasswd` |
| 2 | Permisos del fichero de usuarios | Debian | `ls -l /etc/nginx/.htpasswd` |
| 3 | La configuración de `web2` con `elements.html` protegida | Debian | `cat /etc/nginx/sites-available/web2.tuapellido.test` |
| 4 | Sin credenciales, `401`; con ellas, `200` | Tu ordenador | Los cuatro `curl.exe -kI` del apartado 3, sobre `https://web2.tuapellido.test/elements.html` |
| 5 | El usuario queda registrado | Debian | `sudo tail -n 5 /var/log/nginx/web2.access.log` |
| 6 | Un usuario inexistente y una contraseña mala, en el registro de errores | Debian | `sudo tail -n 5 /var/log/nginx/web2.error.log` |
| 7 | La contraseña viaja en base64 | Debian | El `curl -v` y el `base64 -d` del apartado 4 |
| 8 | Denegación por IP | Los dos | Los dos `curl` del apartado 6: el `403` en tu ordenador y el `200` en la máquina virtual, cada uno con su *prompt* |
| 9 | La tarea de `satisfy` | Debian | La configuración del `location` con `satisfy all` y con `satisfy any`, y una frase sobre cada una |

Cada evidencia, con **una frase tuya** explicando qué demuestra.

### Criterios de evaluación

| Criterio | Peso |
|---|---|
| Las nueve evidencias están completas, en texto, y muestran el resultado que se pide | 50 % |
| Cada evidencia lleva una frase tuya que explica qué demuestra | 20 % |
| Las cinco cuestiones están respondidas, las respuestas son correctas y están explicadas con tus palabras, apoyándote en lo que has hecho en la práctica | 30 % |

Si en el documento aparecen una máquina o unos dominios que no son los tuyos (el *hostname*, el apellido de los dominios), esa evidencia cuenta como no superada.

### Antes de entregar, comprueba que…

- ☐ `.htpasswd` tiene tus dos usuarios y permisos `640` con grupo `www-data`.
- ☐ Solo `elements.html` de `web2` pide contraseña.
- ☐ `web1` ha vuelto a quedar sin restricciones.
- ☐ `sudo nginx -t` no da errores.
- ☐ Existe la instantánea `p2.3-auth`.
- ☐ El archivo se llama `P2.3-Apellido-Nombre.pdf`.

## Referencias

- [Documentación de Nginx: restringir el acceso con autenticación básica](https://docs.nginx.com/nginx/admin-guide/security-controls/configuring-http-basic-authentication/)
- [Módulo `ngx_http_access_module` (allow, deny)](https://nginx.org/en/docs/http/ngx_http_access_module.html)
- [Directiva `satisfy`](https://nginx.org/en/docs/http/ngx_http_core_module.html#satisfy)
- [MDN: autenticación HTTP](https://developer.mozilla.org/es/docs/Web/HTTP/Guides/Authentication)
