---
title: 'Práctica 2.5 - Balanceo de carga'
---

<!--
NOTA PARA EL PROFESOR (no se muestra al alumnado):

ENTREGA (16/11/2026): cuenta como ejercicio, solo el documento de evidencias, sin demostración ni
entrevista (decisión del profesor para P2.2 a P2.5).

Reescrita a partir de old.P1.4.md (balanceo) y old.P1.5.md (proxy y balanceo con SSL). Cambios:
  - Un solo documento: el balanceador ya nace con HTTPS (los certificados se aprendieron en la P2.2), así que la
    antigua 2.5 queda absorbida como un apartado.
  - Segundo servidor de detrás: back2 (.12), clon enlazado de back1 (que ya tiene Nginx, la IP real y el 403).
    Hay que APAGAR back1 antes de arrancar back2 por primera vez (misma IP .11).
  - Reparto por turnos (round robin, el de por defecto) en lugar de "random": el turno se ve alternar en
    cada petición y se entiende mejor; random, least_conn, ip_hash y weight van en las cuestiones y una tarea.
  - Cabecera X-Upstream con $upstream_addr: la respuesta dice qué servidor de detrás la ha servido.
  - Caída de un servidor: con Nginx parado (conexión rechazada) el balanceador reintenta en el otro sin que el
    usuario vea error.
  - HALLAZGOS DE LA VALIDACIÓN:
    * Sin "zone backends 64k;" el turno no alterna limpio (2 trabajadores, cada uno con su contador). Añadida.
    * Máquina apagada en la misma red: el fallo llega en ~3 s aunque no haya proxy_connect_timeout; con 2s,
      ~2 s. Los 60 s por defecto son un máximo; no se esperan si el sistema avisa antes de que no hay nadie.
    * Con los dos caídos: primero 504 (último intento agota el plazo) y luego 502 "no live upstreams".
    * Al arrancar las VM, las primeras peticiones pueden ir solo a un servidor si el otro aún no tiene Nginx
      levantado: lo marca caído unos segundos (max_fails=1, fail_timeout=10s por defecto).

VALIDADA el 05/10/2026: principal .10 + back1 .11 + back2 .12 (clones enlazados de 512 MB), nginx 1.26.3.

Validado en VM el 15/11/2026, a continuación de la P2.4: back2 clon enlazado de back1 desde su instantánea
back1-listo, las tres máquinas a la vez (2 GB + 512 + 512) sin problemas. Reparto, pesos, caída con Nginx parado,
máquina apagada (2,02 s con proxy_connect_timeout 2s; 3,07 s sin él) y 504/502 coinciden con la página. Cambios:
  - ERROR DE LA PÁGINA: el curl.exe -w "%{http_code} %{time_total}s\n" del apartado 5 tenía el \n convertido en un
    salto de línea real (comando partido). Corregido.
  - El ejemplo de weight=3 quitaba la línea "zone backends 64k;": se ha dejado en el ejemplo. Con ella, la
    secuencia real es exactamente la que se muestra (11 11 12 11 11 11 12 11).
  - Nginx parado en back1: con zone, solo la PRIMERA petición sale con "192.168.56.11:80, 192.168.56.12:80" (la
    marca de caído es compartida por los trabajadores); la página mostraba dos. Salida real y texto corregido.
    Tras arrancarlo, back1 vuelve al reparto al cabo de unos 10 s (fail_timeout): dicho en el texto.
  - Apartado "Sin nadie detrás": añadido el comando (el mismo bucle de cuatro peticiones) y la salida real con
    tiempos; el registro es de un GET, no de un HEAD.
  - Evidencia 6: decía "seis peticiones" con weight=3, pero el apartado usa ocho.
Las salidas de "Máquina apagada" (200 0.019438s...) y "Sin nadie detrás" (504 2.022434s...) y las líneas de
registro *189, *232 y *235 son de esa validación.

REVISADA el 21/12/2026 con la prueba del profesor como alumno (correcciones/daw-p2.5-balanceo/mejoras-practica.md,
21 mejoras): esquema en SVG con las cuatro peticiones (T2-balanceo-reparto.svg), dónde termina TLS, etiqueta de
máquina en cada bloque ({ .pc }, { .principal }, { .back1 }, { .back2 } y { .clon-back2 } para back2 recién
clonada, en extra.css y pdf/dosier-pdf.css; back2 en granate, variable fp-granate, porque el naranja ya es de back1 en
las etiquetas de la 2.4, aunque en el SVG y en las páginas back2 sea naranja), apartado 2 dividido en clonar, arrancar solo back2, identidad (nombre,
IP, claves, página), reinicio y conexión con la huella; certificado explicado antes de OpenSSL; sitio explicado por
partes; activación, hosts y prueba del 301 en pasos propios; GIF real de la recarga (solo en la web, clase
solo-web) y capturas recortadas (sin perfil, marcadores ni la ruta de Windows); curl con la línea de estado; pesos
con su secuencia real y cómo quitarlos; caída con Nginx parado y recuperación; máquina apagada y prueba sin
proxy_connect_timeout con los tiempos de la prueba; sin nadie detrás con tail -n 5 y las cinco líneas explicadas;
comprobación directa de back1 y back2 antes de apagar; instantáneas paso a paso. Cuestiones, evidencias y rúbrica,
sin cambios.
Tiempos de la prueba del 21/12: máquina apagada, la 2.ª petición en 2,247789 s; sin proxy_connect_timeout, la 2.ª en
3,096204 s; sin nadie detrás, 504 en 2,115909 s y tres 502 (registro: *94 con dos líneas, *97, *98 y *99).
Tras arrancar Nginx en back1: .12 .12 .11 .12 .11 .12. Redirección: 301 Moved Permanently y
Location: https://balanceo.garcia.test/.
-->

<!-- VALIDAR VM: apartado 6.1 (acceso directo a back1 y back2 desde el ordenador) no se probó el 21/12. Se espera 403 en las dos, porque back2 hereda de back1 el if ($realip_remote_addr != 192.168.56.10). -->
<!-- VALIDAR VM: la línea de estado que muestra curl.exe con -I por HTTPS (HTTP/1.1 200 OK o HTTP/2 200) depende del curl; el texto no la fija. -->

# Práctica 2.5 - Balanceo de carga con Nginx

!!! tip "Cuándo se hace"
    En el **bloque 4** de la [teoría del Tema 2](T2-arquitectura-web.md), con la [práctica 2.4](T2-practica-proxy.md) terminada. Es la última práctica del tema.

!!! abstract "Objetivos"
    Al terminar esta práctica deberás ser capaz de:

    1. Añadir un segundo servidor de detrás clonando el primero.
    2. Configurar Nginx para que reparta las peticiones entre varios servidores.
    3. Servir el balanceador por HTTPS, con redirección desde HTTP.
    4. Comprobar qué pasa cuando cae uno de los servidores.
    5. Conocer otros métodos de reparto y cuándo usar cada uno.

!!! info "Antes de empezar"
    - La práctica 2.4 funciona y tienes las instantáneas `p2.4-proxy` en la principal y `back1-listo` en `back1`.
    - En tu ordenador caben tres máquinas encendidas a la vez: la principal y dos servidores de 512 MB.

    En los ejemplos el usuario de Debian es `alumno` y el apellido `garcia`. **Escribe los tuyos en las cajas «Tu usuario» y «Tu apellido» de arriba**: todos los comandos, *prompts* y ficheros de la página se cambian solos, y el botón de copiar ya copia el comando con tus datos. Si no ves las cajas (por ejemplo, en el PDF), cámbialos tú a mano.

!!! info "Dónde se escribe cada comando"
    En esta práctica trabajas con cuatro equipos. Cada bloque de comandos lleva encima, en su color, el equipo donde se escribe:

    | Etiqueta del bloque | Equipo | IP | *Prompt* que tienes que ver |
    |---|---|---|---|
    | <span class="fp-equipo fp-equipo--pc">Tu ordenador</span> | Tu Windows (o Linux, o macOS) | `192.168.56.1` | `PS C:\Users\...>` en PowerShell |
    | <span class="fp-equipo fp-equipo--principal">La principal (.10), por SSH</span> | `debian-garcia` | `192.168.56.10` | `alumno@debian-garcia:~$` |
    | <span class="fp-equipo fp-equipo--back1">back1 (.11), por SSH</span> | `debian-garcia-back1` | `192.168.56.11` | `alumno@debian-garcia-back1:~$` |
    | <span class="fp-equipo fp-equipo--back2">back2 (.12), por SSH</span> | `debian-garcia-back2` | `192.168.56.12` | `alumno@debian-garcia-back2:~$` |

    Mientras le das su identidad a `back2`, en el apartado 2.2, todavía tiene la IP y el nombre de `back1`. Esos bloques llevan la etiqueta **El clon, back2 (todavía con la .11), por SSH**, con raya discontinua.

    Tendrás **cuatro pestañas** abiertas en Terminal de Windows (o en PowerShell): una que se queda en tu ordenador y una con SSH a cada máquina virtual. Una pestaña nueva se abre con **Ctrl+Mayús+T** o con el **+** de arriba, y se cambia de una a otra con **Ctrl+Tab** o haciendo clic en ella. Antes de pulsar Enter, mira que el *prompt* de la pestaña coincide con la etiqueta del bloque.

    Los bloques sin etiqueta son lo que te tiene que salir o el contenido de un fichero.

---

## 1. Proxy inverso y balanceador

En la práctica 2.4, la principal era un proxy inverso que reenviaba todo a **un** servidor, `back1`. Un **balanceador de carga** es un proxy inverso que reparte las peticiones entre **varios**. En esta práctica, la principal seguirá recibiendo todas las peticiones de tu ordenador, pero se las pasará por turnos a `back1` y a un servidor nuevo, `back2`:

![Esquema de la práctica: tu ordenador (.1) hace cuatro peticiones por HTTPS al balanceador, Nginx en la principal (.10); la 1.ª y la 3.ª van por HTTP a back1 (.11) y la 2.ª y la 4.ª a back2 (.12). En la 2.4, todas iban a back1](img/T2-balanceo-reparto.svg){ .diagrama }

Con cuatro peticiones se ven los dos motivos para usar un balanceador:

- **Capacidad.** Cada servidor atiende dos de las cuatro peticiones. Si un servidor solo no da abasto, repartir el trabajo ayuda. No quiere decir que con dos servidores se atienda el doble: el balanceador, la red o una base de datos que compartan los dos pueden seguir siendo el límite.
- **Disponibilidad.** Si `back2` se cae, el balanceador manda las cuatro a `back1` y la web sigue funcionando. Ningún servidor es imprescindible por sí solo. Lo comprobarás en el apartado 5.

### Dónde termina HTTPS

Fíjate en las flechas del esquema. Tu ordenador habla con el balanceador por **HTTPS**, y el balanceador habla con `back1` y `back2` por **HTTP**, sin cifrar:

| Tramo | Protocolo | Quién cifra y descifra |
|---|---|---|
| Tu ordenador y la principal | HTTPS | El navegador y el Nginx de la principal, con el certificado de `balanceo.garcia.test` |
| La principal y `back1` o `back2` | HTTP | Nadie: viaja tal cual por la red Host-only |

El cifrado **termina en el balanceador**: allí se descifra la petición y desde allí sale otra vez, sin cifrar, hacia el servidor que toque. Así solo hace falta un certificado, en un solo sitio, y los servidores de detrás no gastan recursos en TLS.

En este laboratorio es aceptable porque las tres máquinas están en tu propio ordenador y las páginas son de prueba. Que `back1` y `back2` solo acepten peticiones de la `.10` impide que alguien entre directamente en ellos, pero **no cifra nada**: cualquiera que pudiera ver esa red leería el tráfico. En una red compartida con otros equipos, o con datos sensibles (contraseñas, datos personales, pagos), también se usa HTTPS entre el balanceador y los servidores de detrás, y el balanceador comprueba sus certificados.

## 2. Crear back2

`back2` será una copia de `back1`, que ya tiene Nginx, la página y la regla que solo deja entrar al proxy. Lo harás como en la práctica 2.4, con dos diferencias: ahora el original es `back1`, y el clon nace con la IP `.11`.

### 2.1 Clonar back1

1. Apaga `back1`. En su pestaña (`alumno@debian-garcia-back1:~$`):

    ```sh { .back1 }
    sudo poweroff
    ```

    La sesión se corta y la pestaña vuelve a tu ordenador. La principal puede seguir encendida: tiene la `.10` y no molesta.

2. En VirtualBox, espera a que `debian-garcia-back1` diga **Powered Off**.
3. Selecciona `debian-garcia-back1` en la lista de la izquierda. En el diálogo de clonado no se ve de qué máquina es la copia, así que compruébalo ahora: tiene que estar marcada `back1` y tiene que estar apagada.
4. Clic derecho sobre ella y **Clone**.
5. **Name:** `debian-garcia-back2`. La carpeta (**Path**) déjala como viene.
6. **MAC Address Policy:** **Generate new MAC addresses for all network adapters**. Sin esto, `back1` y `back2` tendrían las mismas MAC y la red fallaría.
7. **Clone type:** **Linked Clone**. Al elegirlo, la opción **Snapshots** se queda en gris con **Current Machine State**: el clon sale de `back1` tal como está ahora.
8. Pulsa **Finish**.

    ![Diálogo de clonado de VirtualBox con el nombre debian-garcia-back2, MAC nuevas y clon enlazado](img/T2-balanceo-clonar.png)

    En tu versión de VirtualBox el diálogo puede tener otro aspecto, o ir en dos pantallas: lo que importa es el nombre, las MAC nuevas y el clon enlazado.

9. En el árbol de instantáneas de `back1` aparecerá una nueva, que VirtualBox crea para que sirva de base al clon enlazado. No la borres.
10. `back2` hereda la memoria de `back1`. Compruébalo con el clon seleccionado en **Settings**, **System**: **Base Memory** tiene que decir **512 MB**.

### 2.2 Darle su propia identidad

1. Selecciona `debian-garcia-back2` y pulsa **Start**. Deja `back1` apagada, porque las dos tienen todavía la IP `.11`. Espera un minuto a que termine de arrancar.
2. En la pestaña que era de `back1`, que ahora está en tu ordenador, conéctate al clon:

    ```powershell { .pc }
    ssh alumno@192.168.56.11
    ```

    No te pedirá `yes`: el clon tiene las mismas claves que `back1` y tu ordenador ya las conoce. El *prompt* sale con el nombre de `back1`, porque es una copia exacta:

    ```
    alumno@debian-garcia-back1:~$
    ```

    Es normal: estás en `back2`, aunque diga `back1`. Si se queda esperando y acaba en `Connection timed out`, el clon aún no ha terminado de arrancar. Espera un poco y vuelve a lanzar el mismo `ssh`.

Ahora le cambias cuatro cosas: el nombre, la IP, las claves SSH y la página. **Todo lo de este apartado va en el clon**, en esa sesión, aunque el *prompt* diga `debian-garcia-back1`. Por eso sus bloques llevan la etiqueta del clon con raya discontinua.

#### El nombre

1. Cambia el nombre de la máquina. Son los dos comandos de la práctica 2.4; ejecútalos de uno en uno:

    ```sh { .clon-back2 }
    sudo hostnamectl set-hostname debian-garcia-back2
    ```

    Te pedirá la contraseña de `alumno`. Al escribirla no se ve nada en pantalla; es normal.

    ```sh { .clon-back2 }
    sudo sed -i 's/^127\.0\.1\.1.*/127.0.1.1\tdebian-garcia-back2/' /etc/hosts
    ```

    Este segundo comando puede avisar `sudo: unable to resolve host debian-garcia-back2`. La máquina ya tiene el nombre nuevo, pero `/etc/hosts` todavía no: eso es justo lo que arregla este comando, y el aviso no volverá a salir.

2. Comprueba el nombre. El *prompt* seguirá diciendo `debian-garcia-back1` hasta que vuelvas a entrar, pero el sistema ya lo tiene:

    ```sh { .clon-back2 }
    hostnamectl | head -1
    ```

    ```
     Static hostname: debian-garcia-back2
    ```

    Antes de esa línea pueden salir dos avisos `Failed to query product UUID: Access denied` y `Failed to query hardware serial: Access denied`. Salen porque lo ejecutas sin `sudo` y no tienen importancia.

3. Comprueba también `/etc/hosts`:

    ```sh { .clon-back2 }
    grep 127.0.1.1 /etc/hosts
    ```

    ```
    127.0.1.1	debian-garcia-back2
    ```

    Si sigue saliendo `debian-garcia-back1`, vuelve a ejecutar el comando `sed` del paso 1.

#### La IP

En cada edición con **nano** tienes las teclas paso a paso. Abajo del todo, nano las recuerda: `^` es **Ctrl** y `M-` es **Alt**. Si nano dice `[ Read-only ]` en la parte de abajo, o al guardar sale `Permission denied`, lo abriste sin `sudo` y no te dejará guardar: sal con **Ctrl+X** y vuelve a abrirlo con `sudo nano`.

1. Abre el fichero de red:

    ```sh { .clon-back2 }
    sudo nano /etc/network/interfaces
    ```

2. Verás dos interfaces. `enp0s3` es la de NAT, la que sale a Internet: no la toques. `enp0s8` es la Host-only, y en su línea `address` está la IP. Baja con las flechas hasta esa línea, la última.
3. Pulsa **Ctrl+E** para ir al final de la línea, borra el `1/24` con la tecla de borrar hacia atrás y escribe `2/24`. La línea pasa de `192.168.56.11/24` a `192.168.56.12/24`: el `/24` se queda. Si te lías, **Alt+U** deshace.

    ![nano con /etc/network/interfaces: enp0s3 sigue con dhcp y la línea address de enp0s8 dice 192.168.56.12/24](img/T2-balanceo-ip-back2.png)

    El asterisco que aparece arriba, junto al nombre del fichero, quiere decir que hay cambios sin guardar.

4. Guarda con **Ctrl+O** y **Enter**. El asterisco desaparece.
5. Sal con **Ctrl+X**.
6. Comprueba la línea:

    ```sh { .clon-back2 }
    grep address /etc/network/interfaces
    ```

    ```
        address 192.168.56.12/24
    ```

    Si sale otra cosa, vuelve al paso 1.

La IP nueva no se aplica hasta que reinicies, así que tu sesión SSH sigue viva en la `.11`.

#### Las claves de host SSH

El clon tiene las mismas claves que `back1`, así que las dos máquinas tendrían la misma huella y no podrías distinguirlas.

1. Borra las claves:

    ```sh { .clon-back2 }
    sudo rm /etc/ssh/ssh_host_*
    ```

    No sale nada: en Linux, que no salga nada quiere decir que ha ido bien.

2. Genera unas nuevas:

    ```sh { .clon-back2 }
    sudo dpkg-reconfigure openssh-server
    ```

    Si aparece la pantalla azul **Configuring openssh-server**, es la misma de la práctica 2.4: deja marcada **keep the local version currently installed** y pulsa **Enter**.

    Después salen tres líneas `Creating SSH2 ... key`, cada una seguida de su huella (`SHA256:...`) y de `root@debian-garcia-back2`, ya con el nombre nuevo. La última línea es `ssh.socket is a disabled or a static unit not running, not starting it.`, que no es un error: en tu máquina, SSH no arranca por *socket*.

3. Comprueba la huella de la clave `ED25519`:

    ```sh { .clon-back2 }
    ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
    ```

    Sale una línea con este formato, con tu huella en lugar de los puntos:

    ```
    256 SHA256:... root@debian-garcia-back2 (ED25519)
    ```

    Tiene que ser la misma que salió junto a `ED25519` en el paso 2. **Apúntala** (lo que va detrás de `SHA256:`), porque la vas a comparar en cuanto te conectes a la `.12`.

#### La página

`back2` sirve la misma página que `back1`. Le cambias tres cosas para distinguirlas de un vistazo: el nombre (`back1` aparece en el título, en el encabezado y en el nombre del equipo), la IP y el color de fondo.

1. Abre la página:

    ```sh { .clon-back2 }
    sudo nano /var/www/html/index.html
    ```

2. Pulsa **Ctrl+\\** para buscar y reemplazar. Abajo pone `Search (to replace):`. Escribe `back1` y pulsa **Enter**.
3. Ahora pone `Replace with:`. Escribe `back2` y pulsa **Enter**.
4. Te pregunta `Replace this instance?`. Pulsa **A** (*All*) para cambiarlas todas. Abajo te dice cuántas ha cambiado: tienen que ser tres.
5. Repite los pasos 2 a 4 para cambiar `56.11` por `56.12`.
6. Repite los pasos 2 a 4 para cambiar el color: `d7efe7` por `fcebd2`.
7. Guarda con **Ctrl+O** y **Enter**, y sal con **Ctrl+X**.
8. Comprueba cómo ha quedado:

    ```sh { .clon-back2 }
    cat /var/www/html/index.html
    ```

    ```html
    <!DOCTYPE html>
    <html lang="es">
    <head><meta charset="utf-8"><title>back2</title></head>
    <body style="font-family:sans-serif;background:#fcebd2;text-align:center;padding-top:15%">
    <h1>Servidor back2</h1>
    <p>debian-garcia-back2</p>
    <p>192.168.56.12</p>
    </body>
    </html>
    ```

    No tiene que quedar ningún `back1`, `.11` ni `d7efe7`. Si queda alguno, vuelve a abrir el fichero y cámbialo a mano.

### 2.3 Reiniciar y conectarte a back2

1. Reinicia el clon:

    ```sh { .clon-back2 }
    sudo reboot
    ```

    La sesión SSH se corta, porque al volver la máquina ya tendrá la `.12`. Esa pestaña vuelve a tu ordenador (`PS C:\Users\...>`).

2. Espera un minuto y, en esa misma pestaña, conéctate a la IP nueva:

    ```powershell { .pc }
    ssh alumno@192.168.56.12
    ```

    Es la primera vez que entras en la `.12`, así que SSH te enseña su huella y te pregunta:

    ```
    The authenticity of host '192.168.56.12 (192.168.56.12)' can't be established.
    ED25519 key fingerprint is SHA256:...
    Are you sure you want to continue connecting (yes/no/[fingerprint])?
    ```

3. Compárala con la que apuntaste. Si es la misma, escribe `yes` y pulsa **Enter**. Si no lo es, escribe `no` y revisa que te conectas a la IP correcta.

    ```
    Warning: Permanently added '192.168.56.12' (ED25519) to the list of known hosts.
    ```

    Esa línea confirma que tu ordenador ha guardado la huella de `back2`: las próximas veces no te preguntará. En el mensaje de bienvenida, la línea que empieza por `Linux` lleva ya el nombre nuevo, y el *prompt* también:

    ```
    alumno@debian-garcia-back2:~$
    ```

    Esta pestaña se queda para `back2`. Si sale `Connection timed out`, `back2` no tiene la `.12`: entra por la ventana de VirtualBox y revisa `/etc/network/interfaces`.

4. En VirtualBox, arranca `debian-garcia-back1` y espera a que termine de arrancar.
5. Abre otra pestaña con **Ctrl+Mayús+T** y conéctate a `back1`:

    ```powershell { .pc }
    ssh alumno@192.168.56.11
    ```

    El *prompt* tiene que ser `alumno@debian-garcia-back1:~$`. No te pregunta nada, porque la huella de la `.11` vuelve a ser la de `back1`.

6. Comprueba que tienes las cuatro pestañas: tu ordenador, la principal (`alumno@debian-garcia:~$`), `back1` y `back2`. Si la de la principal se ha cerrado, vuelve a abrirla con `ssh alumno@192.168.56.10`.

## 3. Configurar el balanceador

Todo este apartado, salvo el fichero `hosts` y la prueba final, va en la **principal**: ve a su pestaña y comprueba que el *prompt* es `alumno@debian-garcia:~$`.

No vas a quitar nada de la práctica 2.4. El mismo Nginx de la principal puede atender varios sitios, cada uno con su nombre:

| Nombre que pides | Sitio | Adónde va la petición |
|---|---|---|
| `app.garcia.test` | El de la práctica 2.4 | Siempre a `back1` |
| `balanceo.garcia.test` | El nuevo, de esta práctica | Por turnos, a `back1` o a `back2` |

El sitio nuevo sigue siendo un proxy inverso: recibe la petición y se la pasa a otro servidor. La diferencia es que tiene varios donde elegir. Y el nombre nuevo no sustituye al anterior: `app.garcia.test` sigue funcionando igual que antes.

### 3.1 El certificado

El balanceador se sirve por HTTPS, así que necesita un certificado. No vale el de `web1.garcia.test` de la práctica 2.2, aunque esté en la misma máquina y en la misma IP: el navegador mira el **nombre** que has pedido y comprueba que está en el campo `subjectAltName` del certificado. Si pides `balanceo.garcia.test` y el certificado dice `web1.garcia.test`, el navegador lo rechaza.

El comando crea dos ficheros, como en la práctica 2.2:

| Fichero | Qué contiene | Quién lo ve |
|---|---|---|
| `balanceo.garcia.test.crt` | El certificado: el nombre del sitio y la clave pública | Cualquiera. Nginx se lo envía al navegador en cada conexión |
| `balanceo.garcia.test.key` | La clave privada, que demuestra que el certificado es tuyo | Solo `root` y Nginx. No sale nunca de la máquina |

Se crean en la principal porque es la máquina que recibe las conexiones HTTPS. `back1` y `back2` no lo necesitan: hablan por HTTP con la principal.

Es un certificado **autofirmado**, como el de la práctica 2.2: lo firmas tú, no una autoridad en la que confíe el navegador. Por eso Chrome te avisará la primera vez que entres.

1. Crea el certificado. Es un solo comando, partido en varias líneas; cópialo entero:

    ```sh { .principal }
    sudo openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
      -keyout /etc/nginx/ssl/balanceo.garcia.test.key \
      -out /etc/nginx/ssl/balanceo.garcia.test.crt \
      -subj "/C=ES/O=2DAW/OU=Despliegue - Garcia/CN=balanceo.garcia.test" \
      -addext "subjectAltName=DNS:balanceo.garcia.test"
    ```

    Sale una línea de puntos y signos `+` mientras genera la clave. Si sale `No such file or directory`, no tienes la carpeta `/etc/nginx/ssl` de la práctica 2.2: créala con `sudo mkdir -p /etc/nginx/ssl` y repite el comando.

2. Comprueba que están los dos ficheros nuevos:

    ```sh { .principal }
    sudo ls -l /etc/nginx/ssl
    ```

    Junto a los de `web1` y `web2` tienen que salir `balanceo.garcia.test.crt`, con permisos `-rw-r--r--`, y `balanceo.garcia.test.key`, con `-rw-------`.

### 3.2 Qué va a tener el sitio

Antes de escribirlo, mira sus cuatro partes:

| Parte | Qué hace |
|---|---|
| `upstream backends { ... }` | Define el **grupo** de servidores entre los que se reparte. `backends` es el nombre del grupo, no otra máquina |
| `server { listen 80; ... }` | Recibe las peticiones por HTTP y le dice al navegador que vuelva por HTTPS. No contacta con `back1` ni con `back2` |
| `server { listen 443 ssl; ... }` | Recibe las peticiones por HTTPS, con el certificado del apartado 3.1 |
| `location / { ... }`, dentro del anterior | Reenvía cada petición, por HTTP, a uno de los servidores del grupo |

### 3.3 Crear el sitio

1. Abre un fichero nuevo para el sitio:

    ```sh { .principal }
    sudo nano /etc/nginx/sites-available/balanceo.garcia.test
    ```

2. Es un fichero nuevo, así que nano sale vacío (`[ New File ]`).
3. Copia este contenido y pégalo con **clic derecho**:

    ```nginx title="/etc/nginx/sites-available/balanceo.garcia.test"
    upstream backends {
        zone backends 64k;
        server 192.168.56.11;
        server 192.168.56.12;
    }

    server {
        listen 80;
        listen [::]:80;
        server_name balanceo.garcia.test;

        access_log /var/log/nginx/balanceo.access.log;

        return 301 https://$host$request_uri;
    }

    server {
        listen 443 ssl;
        listen [::]:443 ssl;
        http2 on;
        server_name balanceo.garcia.test;

        ssl_certificate     /etc/nginx/ssl/balanceo.garcia.test.crt;
        ssl_certificate_key /etc/nginx/ssl/balanceo.garcia.test.key;

        access_log /var/log/nginx/balanceo.access.log;
        error_log  /var/log/nginx/balanceo.error.log;

        location / {
            proxy_pass http://backends;
            proxy_set_header Host              $host;
            proxy_set_header X-Real-IP         $remote_addr;
            proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
            proxy_connect_timeout 2s;
            add_header X-Upstream $upstream_addr always;
        }
    }
    ```

4. Guarda con **Ctrl+O** y **Enter**.
5. Sal con **Ctrl+X**.
6. Comprueba que está entero:

    ```sh { .principal }
    cat /etc/nginx/sites-available/balanceo.garcia.test
    ```

    Tiene que salir lo mismo que has pegado, de `upstream backends {` a la última `}`.

### 3.4 Qué dice el sitio

**El grupo.** Las líneas que no conocías de la práctica 2.4 están en `upstream`:

| Línea | Qué hace |
|---|---|
| `upstream backends {` | Abre el grupo y le pone nombre. Es el nombre que se usa después en `proxy_pass` |
| `zone backends 64k;` | Una zona de memoria **compartida** para el grupo. Nginx tiene varios procesos trabajadores (lo viste en la teoría) y, sin esta línea, cada uno lleva su propio turno: el reparto deja de alternar de forma ordenada |
| `server 192.168.56.11;` y `server 192.168.56.12;` | Los servidores del grupo. Como no llevan puerto, Nginx usa el 80 |

**Las dos entradas.** El primer `server` atiende el puerto 80 y solo responde con un `301`, que le dice al navegador que vuelva a pedir lo mismo por `https://`. El segundo atiende el 443 con el certificado. Los dos tienen el mismo `server_name`.

**El reenvío.** Dentro de `location /`:

| Línea | Qué hace |
|---|---|
| `proxy_pass http://backends;` | En lugar de una IP, el nombre del grupo: cada petición va a uno de sus servidores |
| Las cuatro `proxy_set_header` | Las mismas cabeceras de la práctica 2.4. `X-Forwarded-Proto` ahora le dice a los de detrás que el cliente llegó por `https` |
| `proxy_connect_timeout 2s;` | Si un servidor no acepta la conexión en 2 segundos, ese intento se da por fallido y se prueba el siguiente. Si no lo pones, el máximo es de 60 segundos |
| `add_header X-Upstream $upstream_addr always;` | Añade a la respuesta una cabecera con el servidor que la ha atendido. `always` hace que salga también en las respuestas de error |

**¿Por qué `http://backends` y no `https://`?** Son dos conexiones distintas. `listen 443 ssl` decide cómo llega la petición de tu ordenador: por HTTPS. `proxy_pass` decide cómo sale hacia el grupo: por HTTP, al puerto 80 de `back1` y `back2`, que es donde escucha su Nginx. Si cambiaras solo `http` por `https`, la principal intentaría hablar TLS con un puerto 80 que no lo entiende, y fallaría. Para cifrar también ese tramo, `back1` y `back2` tendrían que servir HTTPS con su propio certificado, en su puerto, y el balanceador tendría que comprobar esos certificados.

### 3.5 Activarlo

Sigues en la principal (`alumno@debian-garcia:~$`).

1. Activa el sitio con un enlace en `sites-enabled`:

    ```sh { .principal }
    sudo ln -s /etc/nginx/sites-available/balanceo.garcia.test /etc/nginx/sites-enabled/
    ```

    No sale nada. Si sale `File exists`, el enlace ya estaba: sigue al paso 2.

2. Comprueba que el enlace está:

    ```sh { .principal }
    ls -l /etc/nginx/sites-enabled/
    ```

    Tiene que salir una línea con `balanceo.garcia.test -> /etc/nginx/sites-available/balanceo.garcia.test`, junto a las de tus otros sitios.

3. Comprueba la configuración:

    ```sh { .principal }
    sudo nginx -t
    ```

    ```
    nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
    nginx: configuration file /etc/nginx/nginx.conf test is successful
    ```

    Si da un error, te dice el fichero y la línea (por ejemplo, `in /etc/nginx/sites-enabled/balanceo.garcia.test:12`). Abre el fichero con el `sudo nano` del apartado 3.3, corrígelo (lo normal es un `;` o una `}` que falta), guarda, sal y vuelve a ejecutar `sudo nginx -t`. Si el error habla de `.crt` o `.key`, revisa el apartado 3.1. No sigas hasta que diga `successful`.

4. Recarga Nginx para que aplique el sitio nuevo:

    ```sh { .principal }
    sudo systemctl reload nginx
    ```

    No sale nada.

### 3.6 El nombre, en tu ordenador

Añade `balanceo.garcia.test` a tu fichero `hosts`, **apuntando a la `.10`**, que es el balanceador. La línea de la `.10` ya existe y tiene los nombres de las prácticas anteriores: **no los borres**, añade el nuevo al final.

=== "Windows"

    El fichero `hosts` es de Windows, así que se edita en tu ordenador, no en una de las pestañas con SSH.

    1. Pulsa **Win + X** y elige **Terminal (Administrador)** (o **Windows PowerShell (Administrador)**). Acepta el aviso de Windows. Se abre una ventana nueva, de tu ordenador, con permisos de administrador.
    2. En esa ventana, abre el fichero con el Bloc de notas:

        ```powershell { .pc }
        notepad C:\Windows\System32\drivers\etc\hosts
        ```

    3. Busca la línea que empieza por `192.168.56.10`, pon el cursor al final y escribe cuatro espacios y `balanceo.garcia.test`. Tiene que quedar así:

        ```
        192.168.56.10    web1.garcia.test    web2.garcia.test    app.garcia.test    balanceo.garcia.test
        ```

    4. Guarda con **Ctrl+S** y cierra el Bloc de notas. Si al guardar te dice que no tienes permiso, es que no lo abriste desde una terminal de administrador: vuelve al paso 1.
    5. Comprueba que el nombre ya va a la `.10`:

        ```powershell { .pc }
        ping -n 1 balanceo.garcia.test
        ```

        La primera línea tiene que decir `Haciendo ping a balanceo.garcia.test [192.168.56.10]` (o `Pinging balanceo.garcia.test [192.168.56.10]`).

=== "Linux / macOS"

    1. Abre el fichero:

        ```sh { .pc }
        sudo nano /etc/hosts
        ```

    2. Pulsa **Ctrl+W**, escribe `192.168.56.10` y **Enter**: el cursor se pone en esa línea.
    3. Pulsa **Ctrl+E** para ir al final de la línea y escribe cuatro espacios y `balanceo.garcia.test`. Tiene que quedar así:

        ```
        192.168.56.10    web1.garcia.test    web2.garcia.test    app.garcia.test    balanceo.garcia.test
        ```

    4. Guarda con **Ctrl+O** y **Enter**, y sal con **Ctrl+X**.
    5. Comprueba que el nombre ya va a la `.10`:

        ```sh { .pc }
        ping -c 1 balanceo.garcia.test
        ```

        La primera línea tiene que decir `PING balanceo.garcia.test (192.168.56.10)`.

### 3.7 Probar la redirección

En la pestaña de **tu ordenador**, pide la página por HTTP:

=== "Windows (PowerShell)"

    ```powershell { .pc }
    curl.exe -I http://balanceo.garcia.test
    ```

=== "Linux / macOS"

    ```sh { .pc }
    curl -I http://balanceo.garcia.test
    ```

Entre las cabeceras de la respuesta tienen que salir estas dos líneas:

```
HTTP/1.1 301 Moved Permanently
Location: https://balanceo.garcia.test/
```

El primer `server` del sitio ha contestado con un `301` y le dice al cliente que vuelva por `https://`. Esta prueba solo demuestra la redirección: todavía no has visto el reparto ni que el HTTPS funcione. Si sale `Could not resolve host`, revisa el fichero `hosts`. Si sale un `200` o la redirección va a otro nombre, revisa el primer `server` del sitio.

## 4. Ver el reparto

### 4.1 En el navegador

1. En tu ordenador, entra en `https://balanceo.garcia.test`. La primera vez, Chrome muestra un aviso a pantalla completa:

    ![Aviso de Chrome «Your connection is not private» para balanceo.garcia.test, con el código NET::ERR_CERT_AUTHORITY_INVALID y el enlace para continuar](img/T2-balanceo-certificado.png)

    `NET::ERR_CERT_AUTHORITY_INVALID` quiere decir que el certificado no lo firma ninguna autoridad en la que el navegador confíe. Es lo que esperabas, porque lo has firmado tú. Como sabes que es tuyo, pulsa **Configuración avanzada** (*Advanced*) y después **Acceder a `balanceo.garcia.test` (sitio no seguro)** (*Proceed to `balanceo.garcia.test` (unsafe)*).

2. Recarga varias veces con **Ctrl+F5**. La dirección no cambia, pero la página alterna entre la verde de `back1` y la naranja de `back2`:

    ![Grabación del navegador: la dirección se queda en https://balanceo.garcia.test y, al recargar, la página pasa de back1 a back2](img/T2-balanceo-recarga.gif){ .solo-web }

    Haz una captura de cada una, con la barra de direcciones: son la evidencia 9.

    ![La página de back1 en https://balanceo.garcia.test: fondo verde, debian-garcia-back1 y 192.168.56.11](img/T2-balanceo-back1.png)

    ![La página de back2 en https://balanceo.garcia.test: fondo naranja, debian-garcia-back2 y 192.168.56.12](img/T2-balanceo-back2.png)

!!! warning "¿Siempre la misma página?"
    Puede pasarte que el navegador muestre siempre el mismo servidor. Es porque, además de la página, pide el icono de la pestaña (`/favicon.ico`), y esa segunda petición se lleva el turno del otro servidor: página a `back1`, icono a `back2`, página a `back1`… Para ver el reparto de verdad, usa `curl`.

### 4.2 Con curl

En la pestaña de **tu ordenador**, haz seis peticiones seguidas y quédate con dos líneas de cada respuesta: la de estado, que empieza por `HTTP/`, y la cabecera `X-Upstream`:

=== "Windows (PowerShell)"

    ```powershell { .pc }
    1..6 | ForEach-Object { curl.exe -skSI https://balanceo.garcia.test | Select-String '^(HTTP/|X-Upstream:)' }
    ```

=== "Linux / macOS"

    ```sh { .pc }
    for i in 1 2 3 4 5 6; do curl -skSI https://balanceo.garcia.test | grep -iE '^(HTTP/|X-Upstream:)'; done
    ```

| Opción | Para qué |
|---|---|
| `-s` y `-S` | Sin barra de progreso, pero con los errores si los hay |
| `-k` | Acepta tu certificado autofirmado. Úsalo solo en este laboratorio: no comprueba quién es el servidor |
| `-I` | Pide solo las cabeceras |

Salen seis parejas de líneas, una por petición. La línea de estado tiene que terminar en `200` en las seis (según tu `curl`, será `HTTP/1.1 200 OK` o `HTTP/2 200`). Las `X-Upstream` van alternando:

| Petición | `X-Upstream` |
|---|---|
| 1.ª | `192.168.56.11:80` |
| 2.ª | `192.168.56.12:80` |
| 3.ª | `192.168.56.11:80` |
| 4.ª | `192.168.56.12:80` |
| 5.ª | `192.168.56.11:80` |
| 6.ª | `192.168.56.12:80` |

Una para cada uno, por turnos. Puede empezar por cualquiera de los dos: lo que importa es que se alternan. Es el método por defecto, el **reparto por turnos** (*round robin*). Si todas van al mismo, comprueba que los dos servidores están encendidos y con Nginx funcionando, y que el `upstream` tiene las dos líneas `server`.

### 4.3 Repartir con pesos

Si `back1` fuera un servidor el triple de potente que `back2`, convendría mandarle el triple de trabajo. Se hace con un **peso** en su línea del `upstream`.

1. En la pestaña de la **principal**, abre el sitio:

    ```sh { .principal }
    sudo nano /etc/nginx/sites-available/balanceo.garcia.test
    ```

2. Pulsa **Ctrl+W**, escribe `56.11` y **Enter**: el cursor se pone en la línea `server 192.168.56.11;`.
3. Pulsa **Ctrl+E** para ir al final de la línea y la flecha izquierda una vez, para quedarte justo antes del `;`.
4. Escribe un espacio y `weight=3`. El grupo queda así:

    ![nano con el upstream backends: zone backends 64k, server 192.168.56.11 weight=3 y server 192.168.56.12](img/T2-balanceo-pesos.png)

5. Guarda con **Ctrl+O** y **Enter**, y sal con **Ctrl+X**.
6. Comprueba la configuración:

    ```sh { .principal }
    sudo nginx -t
    ```

    Tiene que terminar en `test is successful`. Si no, revisa que el `;` ha quedado detrás de `weight=3`.

7. Recarga:

    ```sh { .principal }
    sudo systemctl reload nginx
    ```

8. En la pestaña de **tu ordenador**, repite la prueba con ocho peticiones:

    === "Windows (PowerShell)"

        ```powershell { .pc }
        1..8 | ForEach-Object { curl.exe -skSI https://balanceo.garcia.test | Select-String '^(HTTP/|X-Upstream:)' }
        ```

    === "Linux / macOS"

        ```sh { .pc }
        for i in 1 2 3 4 5 6 7 8; do curl -skSI https://balanceo.garcia.test | grep -iE '^(HTTP/|X-Upstream:)'; done
        ```

    Las ocho terminan en `200`. En la prueba, las `X-Upstream` salieron en este orden:

    | Petición | 1.ª | 2.ª | 3.ª | 4.ª | 5.ª | 6.ª | 7.ª | 8.ª |
    |---|---|---|---|---|---|---|---|---|
    | Servidor | `.11` | `.11` | `.12` | `.11` | `.11` | `.11` | `.12` | `.11` |

    Seis para `back1` y dos para `back2`: de cada cuatro peticiones, tres van a `back1`. El peso fija esa **proporción**, no el orden. Nginx intercala las de `back2` en lugar de mandar primero tres seguidas a `back1`, y tu serie puede empezar en otro punto. Lo que tienes que comprobar es que cuentas seis y dos.

9. Quita el peso antes de seguir. Abre otra vez el sitio:

    ```sh { .principal }
    sudo nano /etc/nginx/sites-available/balanceo.garcia.test
    ```

10. Pulsa **Ctrl+W**, escribe `weight` y **Enter**. Pulsa **Ctrl+E**, la flecha izquierda una vez y borra hacia atrás ` weight=3`, espacio incluido. La línea vuelve a ser `server 192.168.56.11;`.
11. Guarda con **Ctrl+O** y **Enter**, y sal con **Ctrl+X**.
12. Comprueba la configuración:

    ```sh { .principal }
    sudo nginx -t
    ```

    Tiene que terminar en `test is successful`.

13. Recarga:

    ```sh { .principal }
    sudo systemctl reload nginx
    ```

    Si repites las seis peticiones del apartado 4.2, vuelven a alternar una y una.

## 5. Cuando cae un servidor

En este apartado vas a tirar los servidores de tres formas distintas y a mirar qué ve el cliente y qué apunta el balanceador.

### 5.1 Nginx parado

1. En la pestaña de **back1**, para Nginx:

    ```sh { .back1 }
    sudo systemctl stop nginx
    ```

    No sale nada. La máquina sigue encendida, pero nadie atiende el puerto 80.

2. En la pestaña de **tu ordenador**, repite las seis peticiones del apartado 4.2:

    === "Windows (PowerShell)"

        ```powershell { .pc }
        1..6 | ForEach-Object { curl.exe -skSI https://balanceo.garcia.test | Select-String '^(HTTP/|X-Upstream:)' }
        ```

    === "Linux / macOS"

        ```sh { .pc }
        for i in 1 2 3 4 5 6; do curl -skSI https://balanceo.garcia.test | grep -iE '^(HTTP/|X-Upstream:)'; done
        ```

    Las seis terminan en `200`: **ninguna dio error**. Las `X-Upstream` salieron así:

    ```
    X-Upstream: 192.168.56.11:80, 192.168.56.12:80
    X-Upstream: 192.168.56.12:80
    X-Upstream: 192.168.56.12:80
    X-Upstream: 192.168.56.12:80
    X-Upstream: 192.168.56.12:80
    X-Upstream: 192.168.56.12:80
    ```

    Todas las respondió `back2`. La primera tiene **dos direcciones en una sola línea**: son dos intentos de la misma petición. El balanceador lo intentó primero con `back1`, que rechazó la conexión, y la reintentó en `back2`. Después marca `back1` como caído durante 10 segundos y ya ni lo intenta. El usuario no se entera de nada. Por eso has mirado también la línea de estado: la cabecera `X-Upstream` dice adónde fue cada petición, pero solo el `200` demuestra que el cliente no vio ningún error.

3. En el registro de errores del balanceador sí queda constancia. En la pestaña de la **principal**:

    ```sh { .principal }
    sudo tail -n 1 /var/log/nginx/balanceo.error.log
    ```

    ```
    2026/11/15 19:47:34 [error] 1425#1425: *189 connect() failed (111: Connection refused) while connecting to upstream, client: 192.168.56.1, server: balanceo.garcia.test, request: "HEAD / HTTP/1.1", upstream: "http://192.168.56.11:80/", host: "balanceo.garcia.test"
    ```

    `Connection refused`: la máquina `.11` contestó, pero para decir que en el puerto 80 no hay nadie. La fecha, la hora y los números serán otros en tu registro. `HEAD` es el tipo de petición que hace `curl -I`.

4. Vuelve a arrancar Nginx en **back1**:

    ```sh { .back1 }
    sudo systemctl start nginx
    ```

5. Repite las seis peticiones en **tu ordenador**. En la prueba salieron `.12`, `.12`, `.11`, `.12`, `.11`, `.12`: no tienen por qué alternar desde la primera. Lo que tienes que ver es que `back1` (`.11`) vuelve a aparecer y que los dos vuelven a turnarse. Si todavía no sale ninguna `.11`, espera unos segundos y repítelas.

### 5.2 Máquina apagada

1. En la pestaña de **back2**, apaga la máquina entera:

    ```sh { .back2 }
    sudo poweroff
    ```

    La sesión se corta y la pestaña vuelve a tu ordenador.

2. En **tu ordenador**, haz cuatro peticiones y mide cuánto tarda cada una. Esta vez se pide la página entera, sin `-I`, y se tira lo recibido: solo interesan el código y el tiempo:

    === "Windows (PowerShell)"

        ```powershell { .pc }
        1..4 | ForEach-Object { curl.exe -sSk -o NUL -w "%{http_code} %{time_total}s\n" https://balanceo.garcia.test }
        ```

    === "Linux / macOS"

        ```sh { .pc }
        for i in 1 2 3 4; do curl -sSk -o /dev/null -w "%{http_code} %{time_total}s\n" https://balanceo.garcia.test; done
        ```

    ```
    200 0.019438s
    200 2.020795s
    200 0.013177s
    200 0.013359s
    ```

    Todas responden `200`, pero una tarda unos 2 segundos. Es la que le toca a `back2`: con la máquina apagada nadie rechaza la conexión, y el balanceador espera a que pase el `proxy_connect_timeout` antes de probar con `back1`. Las siguientes ya son inmediatas, porque `back2` ha quedado marcado como caído.

    La lenta no tiene por qué ser la primera: depende de a quién le tocara el turno. En otra prueba fue también la segunda, con 2,247789 s. Que pase un poco de los 2 segundos es normal: `proxy_connect_timeout` limita **cada intento de conexión** con un servidor, no el tiempo total que mide `curl`, que incluye además el segundo intento, el de `back1`, y la respuesta.

!!! question "Pruébalo"
    Comenta la línea `proxy_connect_timeout` y repite la medida.

    1. En la pestaña de la **principal**, abre el sitio:

        ```sh { .principal }
        sudo nano /etc/nginx/sites-available/balanceo.garcia.test
        ```

    2. Pulsa **Ctrl+W**, escribe `proxy_connect` y **Enter**.
    3. Pulsa **Ctrl+A** para ir al principio de la línea y escribe `#`. Un `#` en la primera columna convierte toda la línea en un comentario, aunque la directiva tenga espacios delante. La línea siguiente, `add_header X-Upstream`, no se toca: tiene que seguir activa.

        ![nano con el bloque location: la línea proxy_connect_timeout 2s empieza por # y la de add_header X-Upstream sigue sin comentar](img/T2-balanceo-timeout-comentado.png)

    4. Guarda con **Ctrl+O** y **Enter**, y sal con **Ctrl+X**.
    5. Comprueba y recarga, cada comando por separado:

        ```sh { .principal }
        sudo nginx -t
        ```

        ```sh { .principal }
        sudo systemctl reload nginx
        ```

    6. Espera unos 10 segundos, para que el balanceador vuelva a intentarlo con `back2`, y repite las cuatro peticiones con tiempo en **tu ordenador**.

    En la prueba salieron cuatro `200` y la segunda tardó 3,096204 s, frente a los 2,247789 s con la línea activa. No llega ni de lejos a 60 segundos: los 60 son un **máximo**, no una espera obligatoria. Si el sistema descubre antes que no hay nadie en esa IP, el intento falla antes. Como `back2` está en tu misma red, tu principal pregunta quién tiene la `.12` y, al no contestar nadie, deja de intentarlo en unos segundos. El tiempo encaja con eso, pero `curl` no te dice la causa. Una espera cercana a los 60 segundos se vería, por ejemplo, con un servidor lejano detrás de un cortafuegos que descarta los paquetes sin contestar.

    Al terminar, deja la línea como estaba: ábrela con el mismo `sudo nano`, busca `proxy_connect` con **Ctrl+W**, pulsa **Ctrl+A** y borra el `#` con la tecla **Supr**. Guarda, sal, y repite `sudo nginx -t` y `sudo systemctl reload nginx`.

### 5.3 Sin nadie detrás

Ahora dejas el balanceador sin ningún servidor que funcione: `back2` sigue apagada y paras Nginx en `back1`.

1. Espera unos 10 segundos desde la última prueba, para que el balanceador vuelva a darle una oportunidad a `back2`.
2. En la pestaña de **back1**, para Nginx:

    ```sh { .back1 }
    sudo systemctl stop nginx
    ```

3. En **tu ordenador**, repite las cuatro peticiones con tiempo:

    === "Windows (PowerShell)"

        ```powershell { .pc }
        1..4 | ForEach-Object { curl.exe -sSk -o NUL -w "%{http_code} %{time_total}s\n" https://balanceo.garcia.test }
        ```

    === "Linux / macOS"

        ```sh { .pc }
        for i in 1 2 3 4; do curl -sSk -o /dev/null -w "%{http_code} %{time_total}s\n" https://balanceo.garcia.test; done
        ```

    ```
    504 2.022434s
    502 0.011853s
    502 0.011313s
    502 0.012092s
    ```

    La primera da **`504 Gateway Time-out`** a los 2 segundos (en otra prueba, a los 2,115909 s): el balanceador lo intentó con los dos, y el último intento, el de `back2`, agotó el plazo. Las siguientes dan **`502 Bad Gateway`** al instante, porque ya los tiene a los dos marcados como caídos y ni siquiera lo intenta. El código depende del último intento y de cómo estaba el grupo en ese momento: no esperes siempre la misma secuencia.

4. Mira el registro de errores. En la pestaña de la **principal**:

    ```sh { .principal }
    sudo tail -n 5 /var/log/nginx/balanceo.error.log
    ```

    Salen cinco líneas para cuatro peticiones. Cada línea empieza por la fecha y la hora, y lleva un número con asterisco, por ejemplo `*94`. Dos de ellas, como ejemplo, son así:

    ```
    2026/11/15 19:49:01 [error] 1550#1550: *232 upstream timed out (110: Connection timed out) while connecting to upstream, client: 192.168.56.1, server: balanceo.garcia.test, request: "GET / HTTP/1.1", upstream: "http://192.168.56.12:80/", host: "balanceo.garcia.test"
    2026/11/15 19:49:01 [error] 1551#1551: *235 no live upstreams while connecting to upstream, client: 192.168.56.1, server: balanceo.garcia.test, request: "GET / HTTP/1.1", upstream: "http://backends/", host: "balanceo.garcia.test"
    ```

    En la prueba, las cinco se repartían así:

    | Línea | Número | Mensaje | `upstream:` | Petición |
    |---|---|---|---|---|
    | 1.ª | `*94` | `connect() failed (111: Connection refused)` | `.11` | La 1.ª, primer intento: Nginx parado en `back1` |
    | 2.ª | `*94` | `upstream timed out (110: Connection timed out)` | `.12` | La 1.ª, segundo intento: `back2` apagada. Es el `504` |
    | 3.ª | `*97` | `no live upstreams` | `backends` | La 2.ª: `502` sin intentarlo |
    | 4.ª | `*98` | `no live upstreams` | `backends` | La 3.ª: `502` sin intentarlo |
    | 5.ª | `*99` | `no live upstreams` | `backends` | La 4.ª: `502` sin intentarlo |

    La primera petición deja **dos líneas** porque hizo dos intentos, uno con cada servidor; las otras tres, una cada una. Por eso cuatro peticiones dejan cinco líneas. El número con asterisco identifica la **conexión**, no la petición: las dos líneas de la primera comparten el `*94`, y en otras situaciones una misma conexión puede llevar varias peticiones. Tus números y horas serán otros, y el orden de los dos primeros mensajes puede cambiar según a quién le tocara el turno. Si no ves los tres tipos de mensaje, amplía con `sudo tail -n 10`.

5. Vuelve a arrancar Nginx en **back1**:

    ```sh { .back1 }
    sudo systemctl start nginx
    ```

6. En VirtualBox, arranca `debian-garcia-back2` y espera a que termine de arrancar.
7. En la pestaña que era de `back2`, vuelve a conectarte:

    ```powershell { .pc }
    ssh alumno@192.168.56.12
    ```

    El *prompt* tiene que ser `alumno@debian-garcia-back2:~$`.

8. En **tu ordenador**, repite las seis peticiones del apartado 4.2: las seis tienen que terminar en `200` y los dos servidores tienen que volver a turnarse.

## 6. Comprobar y hacer las instantáneas

### 6.1 Nadie entra directamente en back1 ni en back2

`back2` es una copia de `back1`, así que tiene también la regla de la práctica 2.4 que solo atiende las peticiones que llegan desde la `.10`. Antes de apagar, compruébalo desde la pestaña de **tu ordenador**, un servidor cada vez.

1. Pide la página directamente a `back1`:

    === "Windows (PowerShell)"

        ```powershell { .pc }
        curl.exe -s -o NUL -w "%{http_code}\n" http://192.168.56.11
        ```

    === "Linux / macOS"

        ```sh { .pc }
        curl -s -o /dev/null -w "%{http_code}\n" http://192.168.56.11
        ```

    Tiene que salir `403`: `back1` rechaza la petición porque no viene del balanceador.

2. Pide la página directamente a `back2`:

    === "Windows (PowerShell)"

        ```powershell { .pc }
        curl.exe -s -o NUL -w "%{http_code}\n" http://192.168.56.12
        ```

    === "Linux / macOS"

        ```sh { .pc }
        curl -s -o /dev/null -w "%{http_code}\n" http://192.168.56.12
        ```

    También tiene que salir `403`.

3. Pide la página a través del balanceador:

    === "Windows (PowerShell)"

        ```powershell { .pc }
        curl.exe -sk -o NUL -w "%{http_code}\n" https://balanceo.garcia.test
        ```

    === "Linux / macOS"

        ```sh { .pc }
        curl -sk -o /dev/null -w "%{http_code}\n" https://balanceo.garcia.test
        ```

    Tiene que salir `200`. Si una de las directas da `200`, ese servidor no tiene la regla de la práctica 2.4 (apartado 7.3): revísala en su fichero `/etc/nginx/sites-available/default`. Si sale `000`, ese servidor está apagado o no tiene la IP que toca.

### 6.2 Las instantáneas

Apaga las tres máquinas, cada una desde su pestaña: primero los dos servidores y al final la principal.

1. En la pestaña de **back2** (`alumno@debian-garcia-back2:~$`):

    ```sh { .back2 }
    sudo poweroff
    ```

    La sesión se corta y la pestaña vuelve a tu ordenador.

2. En la pestaña de **back1** (`alumno@debian-garcia-back1:~$`):

    ```sh { .back1 }
    sudo poweroff
    ```

3. En la pestaña de la **principal** (`alumno@debian-garcia:~$`):

    ```sh { .principal }
    sudo poweroff
    ```

4. En VirtualBox, espera a que las tres digan **Powered Off**.
5. Selecciona la principal, abre **Snapshots**, pulsa **Take** y llama a la instantánea `p2.5-balanceo`. Pulsa **OK**.

    ![Árbol de instantáneas de la principal: base-limpia, p2.1-nginx, p2.2-https, p2.3-auth, p2.4-proxy y p2.5-balanceo](img/T2-balanceo-instantaneas-principal.png)

6. Selecciona `debian-garcia-back2` y haz lo mismo, con el nombre `back2-listo`:

    ![Diálogo Take Snapshot of Virtual Machine de back2 con el nombre back2-listo](img/T2-balanceo-instantaneas-back2.png)

`back1` no necesita una instantánea nueva: no le has cambiado nada y sigue teniendo `back1-listo`. En su árbol verás también la que VirtualBox creó al clonarla para `back2`. Debajo de la última instantánea de cada máquina aparece **Current State**; si pone **Current State (changed)**, solo quiere decir que algo ha cambiado desde la última instantánea, y es normal en cuanto vuelves a encender la máquina.

---

## Cuestiones finales

!!! question "Cuestión 1"
    Además del reparto por turnos, Nginx tiene `least_conn`, `ip_hash` y `random`. Explica cómo reparte cada uno y pon un caso en el que convenga cada uno.

!!! question "Cuestión 2"
    Una tienda online guarda el carrito en la memoria del servidor que atiende al usuario. Con reparto por turnos, ¿qué le pasaría al carrito? ¿Qué método de la cuestión anterior lo evita, y qué problema tiene?

!!! question "Cuestión 3"
    Quieres añadir un tercer servidor de detrás, `back3`. Enumera todo lo que tendrías que hacer, en las máquinas y en la configuración.

!!! question "Cuestión 4"
    El certificado solo está en el balanceador y el tráfico hacia `back1` y `back2` va por HTTP. ¿Por qué es aceptable aquí? ¿En qué caso no lo sería?

!!! question "Cuestión 5"
    ¿Qué diferencia has visto entre parar Nginx en un servidor y apagar la máquina? ¿Por qué la primera petición tarda más en el segundo caso? Explica también la diferencia entre el `504` y el `502` que viste al dejar el balanceador sin servidores.

## Entrega

Esta práctica cuenta como un **ejercicio**: se califica solo con el **documento de evidencias**. No hay demostración en clase.

### Documento de evidencias

Un **PDF** llamado `P2.5-Apellido-Nombre.pdf` con portada, las evidencias (en texto, con comando y *prompt*) y las respuestas a las cuestiones.

| # | Qué hay que demostrar | Dónde | Comando cuya salida se pega |
|---|---|---|---|
| 1 | `back2` tiene su propio nombre, IP y huella | `back2` | `hostnamectl`, `ip -br a` y `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` (los avisos `Failed to query … Access denied` de `hostnamectl` sin `sudo` son normales) |
| 2 | La configuración del balanceador | Principal | `cat /etc/nginx/sites-available/balanceo.tuapellido.test` |
| 3 | La configuración es correcta | Principal | `sudo nginx -t` |
| 4 | HTTP redirige a HTTPS | Tu ordenador | `curl.exe -I http://balanceo.tuapellido.test` |
| 5 | El reparto por turnos | Tu ordenador | Las seis peticiones del apartado 4 |
| 6 | El reparto con pesos | Tu ordenador | Las ocho peticiones con `weight=3` |
| 7 | La caída de un servidor sin errores | Tu ordenador y principal | Las seis peticiones con Nginx parado en `back1`, y las últimas líneas de `balanceo.error.log` |
| 8 | El `504` y el `502` cuando caen los dos | Tu ordenador y principal | Las peticiones del apartado 5 y la línea `no live upstreams` de `balanceo.error.log` |
| 9 | Las dos páginas en el navegador | Tu ordenador | **Captura** de cada una, con la barra de direcciones |

Cada evidencia, con **una frase tuya** explicando qué demuestra.

### Criterios de evaluación

| Criterio | Peso |
|---|---|
| Las nueve evidencias están completas, en texto (salvo las capturas), y muestran el resultado que se pide | 50 % |
| Cada evidencia lleva una frase tuya que explica qué demuestra | 20 % |
| Las cinco cuestiones están respondidas, las respuestas son correctas y están explicadas con tus palabras, apoyándote en lo que has hecho en la práctica | 30 % |

Si en el documento aparecen una máquina o unos dominios que no son los tuyos (el *hostname*, el apellido de los dominios), esa evidencia cuenta como no superada.

### Antes de entregar, comprueba que…

- ☐ `back2` se llama `debian-tuapellido-back2`, tiene la IP `.12`, 512 MB y su propia huella SSH.
- ☐ `https://balanceo.tuapellido.test` alterna entre las dos páginas, y `http://` redirige.
- ☐ Si paras Nginx en uno de los dos, el otro atiende todas las peticiones sin errores.
- ☐ `back1` y `back2` siguen sin aceptar conexiones directas desde tu ordenador.
- ☐ Existen las instantáneas `p2.5-balanceo` y `back2-listo`.
- ☐ El archivo se llama `P2.5-Apellido-Nombre.pdf`.

## Referencias

- [Documentación de Nginx: balanceo de carga HTTP](https://docs.nginx.com/nginx/admin-guide/load-balancer/http-load-balancer/)
- [Módulo `ngx_http_upstream_module`](https://nginx.org/en/docs/http/ngx_http_upstream_module.html)
- [Cloudflare: ¿qué es el balanceo de carga?](https://www.cloudflare.com/es-es/learning/performance/what-is-load-balancing/)
