---
title: 'Práctica 2.2 - HTTPS en Nginx'
---

<!--
NOTA PARA EL PROFESOR (no se muestra al alumnado):

ENTREGA (16/11/2026): cuenta como ejercicio, solo el documento de evidencias, sin demostración ni
entrevista (decisión del profesor para P2.2–P2.5).

Práctica nueva. Parte del apartado "HTTPS" y "Redirección HTTP a HTTPS" del P1.1.md original (que solo decía
"apoyaos en una búsqueda en Internet") y de la parte de certificados de old.P1.5.md. Cambios:
  - Guiada paso a paso, sobre los dos sitios de la P2.1 (web1/web2.apellido.test), en la máquina principal .10.
  - Un certificado POR SITIO, con subjectAltName (los navegadores actuales ignoran el CN: sin SAN el certificado
    falla aunque aceptes la excepción). Clave RSA 2048 (Chrome no acepta certificados Ed25519).
  - openssl s_client para ver TLS 1.3, el grupo de intercambio (X25519 = Diffie-Hellman efímero, enlaza con la
    teoría) y SNI en acción (-servername web1/web2 devuelve certificados distintos).
  - http2 on (sintaxis de nginx >= 1.25.1; la antigua "listen 443 ssl http2" da aviso de obsoleta).
  - Redirección con return 301 https://$host$request_uri en un server block aparte.
  - Sin HSTS a propósito: con un certificado autofirmado, HSTS impide aceptar la excepción del navegador.

VALIDADA el 05/10/2026 (VM Debian 13.7, nginx 1.26.3, OpenSSL 3.5.7, curl 8.21 de Windows, Chrome 154).
  OpenSSL 3.5 negocia el grupo híbrido post-cuántico X25519MLKEM768: explicado en un recuadro.
  El curl.exe de Windows (Schannel) habla HTTP/1.1; el navegador, HTTP/2 (se ve en el registro).

Validado en VM el 15/11/2026 (VM importada de DAW-debian.ova con el estado de la P2.1; nginx 1.26.3, OpenSSL 3.5.7,
curl 8.12.1 de Windows, Chrome 157).

Hecha entera por el profesor el 30/11 y 01/12/2026 como alumno (dominio garcia, Windows, Chrome en inglés,
curl 8.22.0). Cambios tras sus dudas:
  - Marca de equipo en cada bloque de comandos ({ .vm } / { .pc }, CSS en extra.css y pdf/dosier-pdf.css) y una
    frase después de cada salida que dice qué mirar.
  - Por qué autofirmado y quién firma qué; salida real de los puntos y signos + de openssl.
  - Comando de web2 y fichero de web2 completos (antes "cambia web1 por web2", fácil de equivocarse).
  - Pestaña Linux/macOS en el apartado 4. Textos de Chrome en castellano e inglés. Capturas reales.
  - SNI explicado (sigla, -servername / -noservername, por qué sale web1) y -noservername en la evidencia 8.
  - Apartado 6 con curl -L: el navegador guarda el 301 y fue directo a https; el grep cogía una línea vieja de la
    P2.1 (un 304 de octubre). Con curl salen el 301 y el 200 seguidos y con la hora de ahora. curl.exe de Windows:
    los dos en HTTP/1.1 y 14522 bytes (sin comprimir; Chrome recibe 3875 con gzip y en HTTP/2.0).
VALIDAR VM: salida de curl en Linux/macOS (apartado 4, -kI): se espera "HTTP/2 200" con cabeceras en minúscula.
-->

# Práctica 2.2 - HTTPS en Nginx

!!! tip "Cuándo se hace"
    Al terminar el **bloque 3** de la [teoría del Tema 2](T2-arquitectura-web.md) (apartado 8, HTTPS), con la [práctica 2.1](T2-practica-nginx.md) terminada.

!!! abstract "Objetivos"
    Al terminar esta práctica deberás ser capaz de:

    1. Generar un certificado autofirmado y su clave privada con `openssl`, y leer lo que contiene.
    2. Configurar un sitio de Nginx para que sirva por HTTPS.
    3. Redirigir automáticamente las peticiones HTTP a HTTPS.
    4. Comprobar el saludo TLS desde la terminal: versión, intercambio de claves y certificado.
    5. Explicar por qué el navegador avisa con un certificado autofirmado y qué significa aceptar la excepción.

!!! info "Antes de empezar"
    - Tu máquina principal (`192.168.56.10`) tiene la práctica 2.1 funcionando: `web1` y `web2` responden por su nombre.
    - Tienes la instantánea `p2.1-nginx`. Si algo se rompe sin remedio, vuelves a ella.

    En los ejemplos aparece `garcia`: escribe **tu** apellido en todos los comandos y ficheros.

!!! info "Dónde se escribe cada comando"
    Trabajas con dos equipos, y cada bloque de comandos lleva arriba una etiqueta con el suyo:

    - **Máquina virtual (por SSH)**: en la sesión SSH de tu Debian. El *prompt* es el de la máquina, `usuario@debian-tuapellido`.
    - **Tu ordenador**: en una terminal de tu propio equipo (PowerShell en Windows, Terminal en Linux o macOS) o en su navegador.

    Los apartados 1, 2, 3 y 5 se hacen en la máquina virtual; el 4, en tu ordenador; en el 6 usas los dos. Los bloques sin etiqueta son lo que te tiene que salir o el contenido de un fichero.

---

## 1. Dónde van los certificados

Para servir por HTTPS, cada sitio necesita un certificado que demuestre quién es. A partir de él, el navegador y el servidor acuerdan una clave para cifrar la conexión.

Cada sitio HTTPS necesita dos ficheros:

| Fichero | Qué es | ¿Secreto? |
|---|---|---|
| `web1.garcia.test.crt` | El **certificado**: la clave pública del sitio, su nombre y quién lo firma | No. Se envía a todo el que se conecta |
| `web1.garcia.test.key` | La **clave privada** del certificado | **Sí.** Si alguien la obtiene, puede hacerse pasar por tu sitio |

Crea una carpeta para ellos que solo pueda leer `root`:

```sh { .vm }
sudo mkdir -p /etc/nginx/ssl
sudo chmod 700 /etc/nginx/ssl
```

Los dos comandos no muestran nada si todo va bien.

Nginx puede leerla aunque sus trabajadores sean `www-data`: los certificados los lee el **proceso maestro**, que se ejecuta como `root` (lo viste en el apartado 6 de la teoría).

## 2. Generar un certificado autofirmado

!!! info "¿Por qué autofirmado?"
    Un certificado de verdad lo firma una **autoridad de certificación** (CA), como Let's Encrypt, después de comprobar que el dominio es tuyo. Tus dominios `.test` no existen en Internet, así que ninguna CA puede comprobarlo. Por eso lo firmas tú.

    El comando de abajo crea un par de claves, mete la clave pública en el certificado y lo firma con la clave privada **del mismo par**. Con una CA, lo firmaría la clave privada de la CA, cuya clave pública ya viene instalada en el navegador. Es la diferencia entre un DNI, que lo firma la Policía, y un carnet que te haces y te firmas tú mismo: los datos pueden ser ciertos, pero nadie de fuera los garantiza.

    El cifrado es igual de fuerte en los dos casos. Lo único que falta con un autofirmado es que alguien de confianza responda de tu identidad, y por eso avisa el navegador. Para una web real usarías Let's Encrypt, que es gratuito.

Genera el certificado y la clave de `web1` con un solo comando (es una sola orden partida en varias líneas: cópiala entera):

```sh { .vm }
sudo openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout /etc/nginx/ssl/web1.garcia.test.key \
  -out /etc/nginx/ssl/web1.garcia.test.crt \
  -subj "/C=ES/O=2DAW/OU=Despliegue - Garcia/CN=web1.garcia.test" \
  -addext "subjectAltName=DNS:web1.garcia.test"
```

| Opción | Qué hace |
|---|---|
| `req -x509` | Crea un certificado **autofirmado**, en lugar de una solicitud para que lo firme una CA |
| `-newkey rsa:2048` | Genera a la vez una clave privada nueva, RSA de 2048 bits |
| `-nodes` | No cifra la clave privada con contraseña. Si la tuviera, Nginx no podría arrancar solo: te la pediría en cada reinicio |
| `-days 365` | El certificado caduca en un año |
| `-keyout` / `-out` | Dónde guardar la clave privada y el certificado |
| `-subj` | Los datos del titular: país, organización, unidad y **nombre común** (`CN`) |
| `-addext "subjectAltName=…"` | Los nombres para los que vale el certificado. **Los navegadores actuales solo miran este campo**: sin él, el certificado no vale para tu dominio aunque el `CN` coincida |

Mientras genera la clave, `openssl` llena la pantalla de puntos y signos `+`. Te saldrá algo así, distinto cada vez:

```
.+......+..+++++++++++++++++++++++++++++++++++++++*.......+...+..+.+........+......+...
.........+......+.......+...+..+...+...+..........+............+.....+...+.+...++++++
-----
```

Está buscando los números primos de la clave RSA. Es normal. Cuando termina escribe `-----` y vuelve el *prompt*: el certificado está creado. Si algo falla, lo verás en una línea con texto, no con puntos.

Ahora el de `web2`. Es el mismo comando, con `web2` en los cuatro sitios donde antes ponía `web1`:

```sh { .vm }
sudo openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout /etc/nginx/ssl/web2.garcia.test.key \
  -out /etc/nginx/ssl/web2.garcia.test.crt \
  -subj "/C=ES/O=2DAW/OU=Despliegue - Garcia/CN=web2.garcia.test" \
  -addext "subjectAltName=DNS:web2.garcia.test"
```

Comprueba que tienes los cuatro ficheros:

```sh { .vm }
sudo ls -l /etc/nginx/ssl
```

```
total 16
-rw-r--r-- 1 root root 1330 Nov 15 19:32 web1.garcia.test.crt
-rw------- 1 root root 1704 Nov 15 19:32 web1.garcia.test.key
-rw-r--r-- 1 root root 1330 Nov 15 19:32 web2.garcia.test.crt
-rw------- 1 root root 1704 Nov 15 19:32 web2.garcia.test.key
```

Mira los permisos de la primera columna: los `.crt` los puede leer cualquiera (`rw-r--r--`), y las `.key` solo `root` (`rw-------`). Es lo que corresponde a la tabla del apartado 1.

### Qué hay dentro de un certificado

```sh { .vm }
sudo openssl x509 -in /etc/nginx/ssl/web1.garcia.test.crt -noout -subject -issuer -dates -ext subjectAltName
```

```
subject=C=ES, O=2DAW, OU=Despliegue - Garcia, CN=web1.garcia.test
issuer=C=ES, O=2DAW, OU=Despliegue - Garcia, CN=web1.garcia.test
notBefore=Nov 15 18:32:16 2026 GMT
notAfter=Nov 15 18:32:16 2027 GMT
X509v3 Subject Alternative Name: 
    DNS:web1.garcia.test
```

| Línea | Qué es |
|---|---|
| `subject` | El titular: para quién es el certificado |
| `issuer` | Quién lo firma |
| `notBefore` / `notAfter` | Desde cuándo y hasta cuándo vale |
| `Subject Alternative Name` | Los nombres de dominio para los que vale |

Las fechas van en hora GMT: una hora menos que en España en invierno.

Fíjate en que **`subject` e `issuer` son iguales**: el titular del certificado y quien lo firma son la misma persona, tú. Eso es exactamente lo que significa «autofirmado», y es la razón por la que el navegador no se va a fiar.

## 3. Configurar HTTPS en el sitio

Edita la configuración de `web1`:

```sh { .vm }
sudo nano /etc/nginx/sites-available/web1.garcia.test
```

Vas a dejarla con **dos** bloques `server`: uno que solo redirige lo que llega por HTTP, y otro que sirve la web por HTTPS. Quedará así (cambia `garcia` por tu apellido):

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name web1.garcia.test;

    access_log /var/log/nginx/web1.access.log;

    return 301 https://$host$request_uri;  # (1)!
}

server {
    listen 443 ssl;                          # (2)!
    listen [::]:443 ssl;
    http2 on;                                # (3)!

    server_name web1.garcia.test;

    ssl_certificate     /etc/nginx/ssl/web1.garcia.test.crt;   # (4)!
    ssl_certificate_key /etc/nginx/ssl/web1.garcia.test.key;

    root /var/www/web1.garcia.test/html;
    index index.html;

    access_log /var/log/nginx/web1.access.log;
    error_log  /var/log/nginx/web1.error.log;

    location / {
        try_files $uri $uri/ =404;
    }

    location ~ /\.git {
        deny all;
    }
}
```

1. Responde `301 Moved Permanently` y manda al cliente a la misma dirección, pero con `https://`. `$host` es el nombre que pidió y `$request_uri` la ruta: `http://web1.garcia.test/css/a.css` pasa a `https://web1.garcia.test/css/a.css`.
2. Escucha en el puerto 443 y activa TLS en él.
3. Permite HTTP/2. Como viste en la teoría, los navegadores solo lo usan sobre HTTPS.
4. El certificado y la clave privada de **este** sitio.

El segundo bloque es tu configuración de la práctica 2.1, con tres cambios: el puerto, la línea `http2` y las dos líneas del certificado.

Ahora `web2`, con sus propios ficheros de certificado:

```sh { .vm }
sudo nano /etc/nginx/sites-available/web2.garcia.test
```

Es el mismo fichero con `web2` en lugar de `web1` en todos los sitios (los dos `server_name`, el certificado, la clave, el `root` y los dos registros):

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name web2.garcia.test;

    access_log /var/log/nginx/web2.access.log;

    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;

    server_name web2.garcia.test;

    ssl_certificate     /etc/nginx/ssl/web2.garcia.test.crt;
    ssl_certificate_key /etc/nginx/ssl/web2.garcia.test.key;

    root /var/www/web2.garcia.test/html;
    index index.html;

    access_log /var/log/nginx/web2.access.log;
    error_log  /var/log/nginx/web2.error.log;

    location / {
        try_files $uri $uri/ =404;
    }

    location ~ /\.git {
        deny all;
    }
}
```

Después, comprueba y recarga:

```sh { .vm }
sudo nginx -t && sudo systemctl reload nginx
```

```
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

Las dos líneas tienen que acabar en `ok` y `successful`. Si sale un error, te dice el fichero y la línea: corrígelo antes de seguir, porque con un error `reload` no se ejecuta.

Y comprueba que Nginx escucha ahora también en el 443:

```sh { .vm }
sudo ss -tlnp | grep nginx
```

```
LISTEN 0  511  0.0.0.0:80   0.0.0.0:*  users:(("nginx",pid=1611,fd=5),("nginx",pid=1610,fd=5),("nginx",pid=1522,fd=5))
LISTEN 0  511  0.0.0.0:443  0.0.0.0:*  users:(("nginx",pid=1611,fd=21),("nginx",pid=1610,fd=21),("nginx",pid=1522,fd=21))
LISTEN 0  511     [::]:80      [::]:*  users:(...)
LISTEN 0  511     [::]:443     [::]:*  users:(...)
```

Busca el `:443` en la cuarta columna, en IPv4 (`0.0.0.0`) y en IPv6 (`[::]`). El orden de las líneas puede cambiar, y los `pid` serán otros.

## 4. Probar desde tu ordenador

### La redirección

=== "Windows (PowerShell)"

    ```powershell { .pc }
    curl.exe -I http://web1.garcia.test
    ```

=== "Linux / macOS"

    ```sh { .pc }
    curl -I http://web1.garcia.test
    ```

```
HTTP/1.1 301 Moved Permanently
Server: nginx
Date: Sun, 15 Nov 2026 18:32:33 GMT
Content-Type: text/html
Content-Length: 162
Connection: keep-alive
Location: https://web1.garcia.test/
```

El servidor responde `301` en la primera línea, y la cabecera `Location` dice adónde ir: la misma dirección con `https://`.

### HTTPS con `curl`

=== "Windows (PowerShell)"

    ```powershell { .pc }
    curl.exe -I https://web1.garcia.test
    ```

    ```
    curl: (60) schannel: SEC_E_UNTRUSTED_ROOT (0x80090325) - The certificate chain was issued by an authority that is not trusted.
    More details here: https://curl.se/docs/sslcerts.html

    curl failed to verify the legitimacy of the server and therefore could not
    establish a secure connection to it. To learn more about this situation and
    how to fix it, please visit the webpage mentioned above.
    ```

=== "Linux / macOS"

    ```sh { .pc }
    curl -I https://web1.garcia.test
    ```

    ```
    curl: (60) SSL certificate problem: self-signed certificate
    More details here: https://curl.se/docs/sslcerts.html

    curl failed to verify the legitimacy of the server and therefore could not
    establish a secure connection to it. To learn more about this situation and
    how to fix it, please visit the webpage mentioned above.
    ```

`curl` se niega: no conoce a quien ha firmado el certificado (`untrusted root` en Windows, `self-signed certificate` en Linux y macOS). Es el comportamiento correcto. Para probar a pesar de ello, la opción `-k` le dice que no compruebe el certificado (**solo** para pruebas con certificados propios):

=== "Windows (PowerShell)"

    ```powershell { .pc }
    curl.exe -kI https://web1.garcia.test
    ```

=== "Linux / macOS"

    ```sh { .pc }
    curl -kI https://web1.garcia.test
    ```

```
HTTP/1.1 200 OK
Server: nginx
Date: Sun, 15 Nov 2026 18:32:33 GMT
Content-Type: text/html
Content-Length: 14522
Last-Modified: Sun, 15 Nov 2026 18:24:18 GMT
Connection: keep-alive
ETag: "6af9f8d2-38ba"
Accept-Ranges: bytes
```

Ahora sí: `200 OK`, la portada llega por HTTPS. En Linux y macOS es probable que la primera línea sea `HTTP/2 200` y las cabeceras salgan en minúscula: es la misma respuesta, por HTTP/2.

### HTTPS en el navegador

En el navegador de tu ordenador, entra en `http://web1.garcia.test`. Te llevará solo a `https://` y te mostrará un aviso a pantalla completa: **«La conexión no es privada»** (*Your connection is not private*).

El aviso dice exactamente lo que ya sabes: el certificado no lo firma ninguna autoridad en la que el navegador confíe (`NET::ERR_CERT_AUTHORITY_INVALID`). Como lo has generado tú y sabes que es tuyo, puedes continuar. Pulsa **Configuración avanzada** (*Advanced*) y abajo aparecerá **Acceder a web1.garcia.test (sitio no seguro)** (*Proceed to web1.garcia.test (unsafe)*).

![Aviso de Chrome con la configuración avanzada abierta](img/T2-https-aviso.png)

En ese mismo texto hay un enlace **Ver certificado** (*View Certificate*) que abre los datos del certificado. Si ya has entrado, también llegas a ellos desde el icono de la izquierda de la barra de direcciones. Comprueba que son los tuyos: el nombre del sitio, tu apellido en la unidad organizativa (`OU`) y las fechas de validez.

![Visor de certificados de Chrome con el certificado de web2](img/T2-https-certificado.png)

Como en el apartado 2, el titular (*Issued To*) y quien lo firma (*Issued By*) son iguales. Las fechas salen en la hora de tu ordenador.

!!! warning "En el mundo real, nunca"
    Aceptar la excepción tiene sentido aquí porque **tú** has creado el certificado. En una web ajena, ese aviso puede significar que alguien se ha puesto en medio de tu conexión. Es el mismo caso que la huella de SSH de la práctica 1.1: si no sabes por qué cambia, no continúes.

## 5. El saludo TLS, visto desde dentro

`openssl s_client` hace de cliente TLS y te enseña lo que se negocia. Se lanza en la máquina virtual, que se conecta a sí misma (`localhost`):

```sh { .vm }
openssl s_client -connect localhost:443 -servername web1.garcia.test </dev/null 2>/dev/null | grep -E '^subject|^issuer|^Protocol|Cipher is|Negotiated TLS1.3 group'
```

```
subject=C=ES, O=2DAW, OU=Despliegue - Garcia, CN=web1.garcia.test
issuer=C=ES, O=2DAW, OU=Despliegue - Garcia, CN=web1.garcia.test
Negotiated TLS1.3 group: X25519MLKEM768
New, TLSv1.3, Cipher is TLS_AES_256_GCM_SHA384
Protocol: TLSv1.3
```

El orden de las líneas puede variar. Lo que importa es que salgan las cinco:

| Línea | Qué te dice | Dónde está en la teoría |
|---|---|---|
| `Protocol: TLSv1.3` | La versión negociada | El saludo TLS 1.3 |
| `Negotiated TLS1.3 group` | El algoritmo de **Diffie-Hellman efímero** con el que se ha acordado la clave | Lo que ya sabes de SSH |
| `Cipher is` | El cifrado **simétrico** que protege los datos | Cifrado simétrico para todo lo demás |
| `subject` / `issuer` | El certificado que ha presentado el servidor | Certificados |

!!! info "`X25519MLKEM768`: un intercambio de claves para el futuro"
    El grupo negociado combina dos algoritmos: **X25519**, el Diffie-Hellman efímero sobre curvas elípticas que viste en la teoría, y **ML-KEM**, un algoritmo nuevo diseñado para resistir a los futuros ordenadores cuánticos. Si algún día se rompiera uno de los dos, el otro seguiría protegiendo la clave. Las versiones recientes de OpenSSL y de los navegadores ya lo usan por defecto.

### SNI: un certificado para cada nombre

Las dos webs están en la misma IP y el mismo puerto 443, y cada una tiene su certificado. Nginx tiene que elegir cuál enviar al principio del saludo, antes de que haya cifrado. Pero el nombre del sitio, la cabecera `Host`, viaja dentro de la petición HTTP, que ya va cifrada. ¿Cómo lo sabe entonces?

Porque el cliente lo anuncia en el primer mensaje del saludo, todavía sin cifrar: «vengo a por `web2.garcia.test`». Es la **SNI** (*Server Name Indication*, «indicación del nombre del servidor»). Funciona como la recepción de un edificio con dos empresas: si dices a quién vienes, te atiende esa empresa; si no lo dices, te atiende la primera.

Con `openssl s_client` puedes probar las dos cosas:

- `-servername web2.garcia.test` envía el nombre `web2.garcia.test` en el saludo.
- `-noservername` no envía ningún nombre, como haría un cliente muy antiguo.

Lanza los dos en la máquina virtual:

```sh { .vm }
openssl s_client -connect localhost:443 -servername web2.garcia.test </dev/null 2>/dev/null | grep '^subject'
openssl s_client -connect localhost:443 -noservername </dev/null 2>/dev/null | grep '^subject'
```

```
subject=C=ES, O=2DAW, OU=Despliegue - Garcia, CN=web2.garcia.test
subject=C=ES, O=2DAW, OU=Despliegue - Garcia, CN=web1.garcia.test
```

Mira el `CN` de cada línea. Con el nombre de `web2`, llega el certificado de `web2`. Sin nombre, Nginx no sabe qué sitio quieres y presenta el del sitio por defecto del puerto 443. Como no has marcado ninguno con `default_server`, es el primero que carga, y Nginx lee `sites-enabled` por orden alfabético: `web1`. Si los dos comandos te dan el mismo `CN`, Nginx no está eligiendo el certificado por el nombre: revisa el `server_name` y el `ssl_certificate` de cada sitio.

## 6. Los registros

Cada vez que alguien entra en `web1`, Nginx apunta una línea en `/var/log/nginx/web1.access.log`. Vas a generar una visita por `http://` desde tu ordenador y ver qué queda apuntado.

Hazla con `curl`, que no guarda nada entre una visita y otra. La opción `-L` le dice que siga la redirección, como haría el navegador, y `-o` tira la página, que aquí no te interesa:

=== "Windows (PowerShell)"

    ```powershell { .pc }
    curl.exe -skL -o NUL http://web1.garcia.test
    ```

=== "Linux / macOS"

    ```sh { .pc }
    curl -skL -o /dev/null http://web1.garcia.test
    ```

    En Linux y macOS es `-o /dev/null`. Con `-o NUL` se crearía un archivo llamado `NUL` en tu carpeta.

No muestra nada. Ahora mira el registro. Quédate solo con las peticiones de la portada (`GET /`) y, de ellas, las dos últimas:

```sh { .vm }
sudo grep '"GET / ' /var/log/nginx/web1.access.log | tail -n 2
```

```
192.168.56.1 - - [01/Dec/2026:00:34:52 +0100] "GET / HTTP/1.1" 301 162 "-" "curl/8.22.0"
192.168.56.1 - - [01/Dec/2026:00:34:53 +0100] "GET / HTTP/1.1" 200 14522 "-" "curl/8.22.0"
```

Una sola visita deja **dos** líneas. Primero `curl` pidió por HTTP (puerto 80) y recibió el `301`. Después siguió la `Location` y repitió la petición por HTTPS (puerto 443), que recibió el `200`. Las dos van al mismo `web1.access.log` porque los dos bloques `server` usan ese registro.

Cada línea se lee así, de izquierda a derecha:

| Campo | En la primera línea | Qué es |
|---|---|---|
| IP del cliente | `192.168.56.1` | Tu ordenador, visto desde la máquina virtual |
| Fecha y hora | `01/Dec/2026:00:34:52 +0100` | Cuándo llegó la petición |
| Petición | `GET / HTTP/1.1` | El método, la ruta y la versión de HTTP |
| Código | `301` | La respuesta del servidor |
| Bytes | `162` | El tamaño de lo que se envió |
| Cliente | `curl/8.22.0` | El programa que hizo la petición |

!!! warning "Mira la fecha y la hora"
    Las dos líneas tienen que ser **de ahora** y casi de la misma hora. Si una es de otro día, es una visita antigua, por ejemplo de la práctica 2.1. Repite el `curl` y vuelve a mirar.

!!! info "Si entras con el navegador"
    También puedes generar la visita entrando en `http://web1.garcia.test` con el navegador, pero los navegadores recuerdan el `301`: si ya habías entrado, van directos a `https://` y no queda ningún `301` nuevo en el registro. En ese caso, usa una ventana de incógnito.

    Con el navegador el `200` sale como `HTTP/2.0`, porque los navegadores pasan a HTTP/2 en cuanto hay cifrado, y con menos bytes (unos 3875), porque piden la página comprimida. `curl` no la pide comprimida, y el de Windows se queda en `HTTP/1.1`.

## 7. Haz una instantánea

Apaga la máquina:

```sh { .vm }
sudo poweroff
```

En VirtualBox, en tu ordenador, toma la instantánea `p2.2-https`.

---

## Cuestiones finales

!!! question "Cuestión 1"
    ¿Por qué el navegador avisa con tu certificado si cifra exactamente igual de bien que uno de Let's Encrypt? ¿Qué tendrías que hacer para que tu navegador dejara de avisar, y por qué no sirve para los visitantes de una web pública?

!!! question "Cuestión 2"
    Tu clave privada está en `/etc/nginx/ssl` con permisos `700`. ¿Qué podría hacer alguien que la copiara? ¿Y si copiara solo el `.crt`?

!!! question "Cuestión 3"
    En el resultado de `openssl s_client`, ¿qué línea corresponde al Diffie-Hellman efímero de la teoría, y cuál al cifrado simétrico? ¿Por qué hacen falta los dos?

!!! question "Cuestión 4"
    Explica qué es SNI con el resultado de la prueba del apartado 5. ¿Qué pasaría con tus dos webs si los clientes no enviaran el nombre?

!!! question "Cuestión 5"
    ¿Por qué la redirección usa el código `301` y no `200`? ¿Qué hace el navegador con la cabecera `Location`?

## Entrega

Esta práctica cuenta como un **ejercicio**: se califica solo con el **documento de evidencias**. No hay demostración en clase.

### Documento de evidencias

Un **PDF** llamado `P2.2-Apellido-Nombre.pdf` con portada, las evidencias de la tabla (en texto, con el comando y el *prompt*) y las respuestas a las cuestiones.

| # | Qué hay que demostrar | Dónde | Comando cuya salida se pega |
|---|---|---|---|
| 1 | Los certificados y claves existen, y la carpeta está protegida | Máquina virtual | `sudo ls -la /etc/nginx/ssl` |
| 2 | El certificado de `web1` es tuyo y autofirmado | Máquina virtual | `sudo openssl x509 -in /etc/nginx/ssl/web1.tuapellido.test.crt -noout -subject -issuer -dates -ext subjectAltName` |
| 3 | La configuración de `web1` con los dos bloques | Máquina virtual | `cat /etc/nginx/sites-available/web1.tuapellido.test` |
| 4 | La configuración es correcta | Máquina virtual | `sudo nginx -t` |
| 5 | Nginx escucha en 80 y 443 | Máquina virtual | `sudo ss -tlnp` (las líneas de `nginx`) |
| 6 | HTTP redirige a HTTPS en los dos sitios | Tu ordenador | `curl.exe -I http://web1.tuapellido.test` y lo mismo con `web2` (en Linux o macOS, `curl`) |
| 7 | HTTPS responde en los dos sitios | Tu ordenador | `curl.exe -kI https://web1.tuapellido.test` y lo mismo con `web2` (en Linux o macOS, `curl`) |
| 8 | TLS 1.3 y SNI | Máquina virtual | Los `openssl s_client` del apartado 5: el primero con `web1`, y los dos de SNI (con `-servername web2…` y con `-noservername`) |
| 9 | El registro muestra la redirección | Máquina virtual | El `grep` del apartado 6 sobre `web1.access.log`, después del `curl` (un `301` seguido de un `200`, los dos de ahora) |
| 10 | El certificado en el navegador | Tu ordenador | **Captura** del visor de certificados con tus datos |

Cada evidencia, con **una frase tuya** explicando qué demuestra.

### Criterios de evaluación

| Criterio | Peso |
|---|---|
| Las diez evidencias están completas, en texto (salvo la captura), y muestran el resultado que se pide | 50 % |
| Cada evidencia lleva una frase tuya que explica qué demuestra | 20 % |
| Las cinco cuestiones están respondidas, las respuestas son correctas y están explicadas con tus palabras, apoyándote en lo que has hecho en la práctica | 30 % |

Si en el documento aparecen una máquina o unos dominios que no son los tuyos (el *hostname*, el apellido de los dominios), esa evidencia cuenta como no superada.

### Antes de entregar, comprueba que…

- ☐ `http://web1.tuapellido.test` y `http://web2.tuapellido.test` terminan en `https://`.
- ☐ Cada sitio presenta **su** certificado, con tu apellido en la unidad organizativa.
- ☐ `/etc/nginx/ssl` tiene permisos `700` y las claves no salen de ahí.
- ☐ `sudo nginx -t` no da errores.
- ☐ Existe la instantánea `p2.2-https`.
- ☐ El archivo se llama `P2.2-Apellido-Nombre.pdf`.

## Referencias

- [Documentación de Nginx: configurar servidores HTTPS](https://nginx.org/en/docs/http/configuring_https_servers.html)
- [OpenSSL: `req`](https://docs.openssl.org/master/man1/openssl-req/) y [`s_client`](https://docs.openssl.org/master/man1/openssl-s_client/)
- [MDN: Strict-Transport-Security (HSTS)](https://developer.mozilla.org/es/docs/Web/HTTP/Reference/Headers/Strict-Transport-Security), para cuando tengas un certificado de verdad
