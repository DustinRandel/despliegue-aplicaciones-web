---
title: 'Práctica 2.4 - Proxy inverso'
---

<!--
NOTA PARA EL PROFESOR (no se muestra al alumnado):

ENTREGA (16/11/2026): cuenta como ejercicio, solo el documento de evidencias, sin demostración ni
entrevista (decisión del profesor para P2.2 a P2.5).

Reescrita a partir de old.P1.3.md ("Práctica 2.3, Proxy inverso con Nginx"). Cambios:
  - ESCENARIO (decidido con el profesor): la máquina principal .10 hace de proxy (no cambia el hosts ni el HTTPS
    de la 2.2) y se clona un servidor de detrás LIGERO: debian-apellido-back1, 192.168.56.11, 512 MB de RAM,
    clon enlazado desde la instantánea base-limpia (sin Nginx ni sitios). El original clonaba la VM entera y
    convertía el clon en proxy, cambiando el hosts.
  - El clon arranca con la IP .10 de la principal: hay que APAGAR la principal antes de arrancarlo.
  - Al clonar se regeneran las claves de host SSH (mismo motivo que la máquina de respaldo en la P1.1).
  - Cabeceras: el original añadía "add_header Host ...", que es un error (Host es una cabecera de PETICIÓN).
    Se sustituye por add_header X-Servidor $hostname en el de detrás y X-Proxy $hostname en el proxy: la
    respuesta lleva las dos y demuestra el recorrido.
  - Añadido: proxy_set_header (Host, X-Real-IP, X-Forwarded-For, X-Forwarded-Proto) y el módulo realip en el de
    detrás, para que su registro muestre la IP del cliente real y no la del proxy.
  - Añadido: el 502 Bad Gateway al parar el de detrás, y cerrar el de detrás para que solo acepte al proxy.
  - HALLAZGO DE LA VALIDACIÓN: con realip activo, "allow 192.168.56.10; deny all;" en back1 rechaza también
    las peticiones del proxy (para Nginx el cliente ya es el real, .1). Se usa
    if ($realip_remote_addr != 192.168.56.10) { return 403; }. Explicado en el apartado 7 y en la cuestión 5.
  - Nginx reenvía al de detrás en HTTP/1.0 (se ve en el registro de back1): comentado en el apartado 5.
  - Justo tras un reload, la primera petición puede llegar aún a la configuración vieja: si un alumno ve la
    página por defecto en app.apellido.test justo después de activarlo, que recargue otra vez.
  - Sitio nuevo app.apellido.test por HTTP (el HTTPS en el proxy llega en la 2.5, con el balanceo).

VALIDADA el 05/10/2026: principal .10 + clon enlazado back1 .11 (512 MB) desde base-limpia, nginx 1.26.3.

Validado en VM el 15/11/2026: principal .10 (estado de la P2.3) + clon enlazado back1 .11 de 512 MB desde base-limpia,
siguiendo los pasos de la página (hostname, interfaces, rm + dpkg-reconfigure de las claves, reboot). Todo funciona.
Cambios:
  - ERROR DE LA PÁGINA: los curl.exe -w "%{http_code}\n" del apartado 7 tenían el \n convertido en un salto de
    línea real (comando partido en dos líneas: al copiarlo no funciona). Corregido.
  - Avisado de lo que sale y no es un error: "sudo: unable to resolve host debian-tuapellido-back1" entre los dos
    comandos del nombre, y la salida de dpkg-reconfigure (tres claves nuevas y "ssh.socket is a disabled or a static
    unit not running, not starting it.").
  - Salidas y registros reales (curl 8.12.1 de Windows; curl -I completo). Repetida la trampa del reload: la primera
    petición tras activar app.garcia.test devolvió la página de bienvenida de Nginx (el recuadro ya lo avisaba).

REVISADA el 13/12/2026 con la prueba del profesor como alumno (correcciones/daw-p2.4-proxy/mejoras-practica.md):
etiqueta de máquina en cada bloque, ejemplos con ana y garcia, esquemas del apartado 1, recuadros de por qué otra
máquina y por qué clonar, pantalla azul de dpkg-reconfigure, apartado 5 agrupado por máquina (una recarga en cada
una), prueba de la IP falsa, apartado 7 en tres pasos y apartado 8 con los pasos de VirtualBox.
Capturas recortadas (sin perfil ni marcadores de Chrome; ruta C:\Users tapada en el diálogo de clonado).

SEGUNDA REVISIÓN el 13/12/2026, tras verla publicada (mejoras 35 a 39): esquemas en SVG (docs/img/T2-proxy-*.svg,
generados con trabajo/daw/p24/svg/diagramas.py del perfil profe), etiqueta de color propia para cada equipo
({ .pc }, { .principal }, { .back1 } y { .clon } en extra.css), caja «Tu usuario» junto a «Tu apellido» (apellido.js),
cada ln -s, nginx -t, reload, curl y lectura de registro como bloque propio, y nano paso a paso con chuleta en el 2.2.
-->

<!-- VALIDAR VM: en un clon de base-limpia, comprobar si la pantalla azul de dpkg-reconfigure (sshd_config modificado) sale antes o después de "Creating SSH2 RSA key" y si /etc/network/interfaces trae además la línea "iface enp0s3 inet6 auto". -->
<!-- VALIDAR VM: el mensaje exacto del error log con back1 APAGADA (se espera "113: No route to host" o "110: Connection timed out"). -->
<!-- VALIDAR VM: las horas son las de la validación del 15/11, pero el tamaño pasa de 264 a 268 bytes (HTML con dos <p>) y el ETag a "6af9fc67-10c" (calculado). Las líneas de 19:40:05 (IP real) y 19:40:09 (IP falsa) son pruebas nuevas, intercaladas a mano. Repetir y pegar las reales si se quiere. -->

# Práctica 2.4 - Proxy inverso con Nginx

!!! tip "Cuándo se hace"
    En el **bloque 4** de la [teoría del Tema 2](T2-arquitectura-web.md), con la [práctica 2.3](T2-practica-autenticacion.md) terminada.

!!! abstract "Objetivos"
    Al terminar esta práctica deberás ser capaz de:

    1. Crear un segundo servidor clonando tu máquina virtual, sin conflictos de red ni de identidad.
    2. Configurar Nginx como **proxy inverso** delante de otro servidor web.
    3. Pasar al servidor de detrás la información del cliente real con cabeceras.
    4. Diagnosticar un `502 Bad Gateway`.
    5. Hacer que el servidor de detrás solo acepte peticiones del proxy.

!!! info "Antes de empezar"
    - La práctica 2.3 funciona y tienes la instantánea `p2.3-auth`.
    - Tienes la instantánea `base-limpia` de la práctica 1.1: de ella saldrá la máquina nueva.
    - En tu ordenador caben tres máquinas encendidas a la vez: la nueva solo necesita 512 MB de memoria.

    En los ejemplos el usuario de Debian es `ana` y el apellido `garcia`. **Escribe los tuyos en las cajas «Tu usuario» y «Tu apellido» de arriba**: todos los comandos, *prompts* y ficheros de la página se cambian solos, y el botón de copiar ya copia el comando con tus datos. Si no ves las cajas (por ejemplo, en el PDF), cámbialos tú a mano.

!!! info "Dónde se escribe cada comando"
    En esta práctica trabajas con tres equipos. Cada bloque de comandos lleva encima, en su color, el equipo donde se escribe:

    | Etiqueta del bloque | Equipo | IP | *Prompt* que tienes que ver |
    |---|---|---|---|
    | <span class="fp-equipo fp-equipo--pc">Tu ordenador</span> | Tu Windows (o Linux, o macOS) | `192.168.56.1` | `PS C:\Users\...>` en PowerShell |
    | <span class="fp-equipo fp-equipo--principal">La principal (.10), por SSH</span> | `debian-garcia` | `192.168.56.10` | `ana@debian-garcia:~$` |
    | <span class="fp-equipo fp-equipo--back1">back1 (.11), por SSH</span> | `debian-garcia-back1` | `192.168.56.11` | `ana@debian-garcia-back1:~$` |

    Tendrás **tres pestañas** abiertas en Terminal de Windows (o en PowerShell): una que se queda en tu ordenador y una con SSH a cada máquina virtual. Una pestaña nueva se abre con **Ctrl+Mayús+T** o con el **+** de arriba, y se cambia de una a otra con **Ctrl+Tab** o haciendo clic en ella. Antes de pulsar Enter, mira que el *prompt* de la pestaña coincide con la etiqueta del bloque: si te equivocas de máquina, lo normal es que el comando funcione igual y no te des cuenta hasta mucho después.

    Los bloques sin etiqueta son lo que te tiene que salir o el contenido de un fichero.

---

## 1. Qué es un proxy inverso

Un **proxy** es un intermediario: recibe tu petición, la hace él en tu lugar y te devuelve la respuesta. Hay dos tipos, y los dos hacen eso mismo. Lo que cambia es de qué lado están: junto a los clientes o junto a los servidores.

### Un proxy normal: el del colegio

En muchos centros los ordenadores del aula no salen a Internet directamente. Salen por un proxy, que decide qué páginas se pueden ver y apunta quién pide qué:

![Proxy normal: los PC del aula salen a Internet por el proxy del colegio, que deja pasar wikipedia.org y bloquea juegos.com](img/T2-proxy-normal.svg){ .diagrama }

El proxy está **junto a los clientes**. Los ordenadores del aula lo tienen configurado, saben que existe y le pueden pedir cualquier web. Wikipedia, en cambio, solo ve llegar peticiones de `80.30.1.5`: no sabe qué alumno pidió la página.

### Un proxy inverso: una tienda online

Cuando compras en una tienda grande, escribes `tienda.com` y ya está. Detrás suele haber varios servidores, cada uno con su trabajo, y delante de todos un proxy inverso:

![Proxy inverso: el cliente solo habla con tienda.com, y el proxy reparte el trabajo entre tres servidores de la tienda](img/T2-proxy-inverso.svg){ .diagrama }

Ahora el proxy está **junto a los servidores**. Tú solo conoces `tienda.com`: no sabes que hay tres servidores ni cuáles son sus IP, y no puedes hablar con ellos directamente. Tú sigues siendo el cliente y la tienda sigue siendo el servidor; lo único que cambia es de qué lado se pone el intermediario.

### Lo mismo, en tu práctica

Tu máquina principal hará de proxy inverso y la máquina nueva, `back1`, tendrá la página:

![Esquema de la práctica: tu ordenador (.1) pide la página a la principal (.10), que se la pide a back1 (.11) y te la devuelve, todo por la red Host-only](img/T2-proxy-practica.svg){ .diagrama }

1. Tu fichero `hosts` dice que `app.garcia.test` es la `.10`, y Chrome le pide la página a la `.10`.
2. Nginx, en la `.10`, mira su configuración: lo de `app.garcia.test` lo tiene la `.11`.
3. La `.10` hace ella misma la petición a la `.11`.
4. La `.11` responde a la `.10`. Para ella, el cliente es la `.10`.
5. La `.10` devuelve esa respuesta a Chrome, que no se entera de que existe la `.11`.

Lo comprobarás en el apartado 5: el registro de `back1` dirá que quien pidió la página fue la `.10`, no tu ordenador. Chrome no tiene ningún proxy configurado y aun así llegará a `back1`: al proxy inverso no lo configura el cliente, lo pone quien publica la web.

| | Proxy normal (de reenvío) | Proxy inverso |
|---|---|---|
| Dónde está | Junto a los clientes | Junto a los servidores |
| Quién sabe que existe | Los clientes: lo configuras tú en el navegador o te lo pone el centro | Nadie de fuera: el cliente cree que habla con la web |
| Adónde reenvía | A cualquier web que pidas | Siempre a los mismos servidores, los de esa web |
| Lo instala | Una empresa o un centro, para la navegación de su gente | Quien publica la web |
| Qué IP se esconde | La de los clientes: la web solo ve la del proxy | La de los servidores: el cliente solo ve la del proxy |
| Para qué se usa | Filtrar webs, cachear, salir a Internet por un solo punto | HTTPS en un solo sitio, repartir la carga, caché, esconder los servidores |

Proxy normal: tú lo conoces y te lleva adonde quieras. Proxy inverso: tú no lo conoces y te lleva siempre a lo mismo.

## 2. Crear el servidor de detrás: un clon ligero

!!! info "¿Por qué otra máquina?"
    El proxy no es una máquina: es Nginx, un servicio que ya tienes funcionando en la principal. Lo que necesitas ahora es el servidor **de detrás**, el que tiene la página, y ese será la máquina nueva, `back1`.

    Se podría montar todo en una sola máquina, con el proxy en un puerto y el de detrás en otro. Aquí usas dos por cinco razones:

    1. En el apartado 7 harás que `back1` solo acepte peticiones de la `.10`. En una sola máquina, el proxy llegaría desde `127.0.0.1` y no se vería nada.
    2. Con IP distintas, los registros enseñan quién habla con quién.
    3. En la práctica 2.5 el proxy repartirá entre `back1` y `back2`, y lo comprobarás apagando una de las dos.
    4. El `502` del apartado 6 se entiende mejor con un equipo que falla de verdad.
    5. Así se despliega una web real: el proxy en una máquina y las aplicaciones en otras.

    Otra opción sería un **contenedor** dentro de la misma máquina virtual:

    | | Máquina virtual | Contenedor |
    |---|---|---|
    | Qué lleva | Un sistema operativo entero, con su núcleo | Solo la aplicación y lo que necesita; usa el núcleo de la máquina donde corre |
    | Cuánto ocupa | Cientos de MB de memoria y varios GB de disco | Decenas de MB |
    | Cuánto tarda en arrancar | Alrededor de un minuto | Unos segundos |
    | Su red | Una IP propia en tu red Host-only, como un equipo más | Una red interna que monta Docker |
    | Cuándo lo usas | Desde la práctica 1.1 | En el Tema 6 |

    Hoy los contenedores (Docker) son muy habituales, y más rápidos de montar, pero también se despliega en máquinas virtuales, en servidores físicos y en la nube. Aquí el servidor de detrás es una máquina virtual porque aún no has visto contenedores; en el Tema 6 montarás el mismo escenario con Docker Compose. Lo que aprendes aquí es idéntico, y con máquinas virtuales ves una red con IP distintas sin la capa de red que añade Docker.

!!! info "¿Por qué clonar?"
    Podrías crear una máquina nueva e instalar Debian otra vez, pero no hace falta:

    | | Instalar Debian | Clonar `base-limpia` |
    |---|---|---|
    | Qué hay que hacer | ISO, instalador, usuario, SSH, red… | Clic derecho y unas pocas opciones |
    | Cuánto se tarda | Entre 20 y 30 minutos | Un par de minutos |
    | Cuánto ocupa | Varios GB | Unos cientos de MB |

    ![Clon enlazado: back1 nace de la instantánea base-limpia de la principal y solo guarda sus propios cambios: MAC, nombre, IP, claves SSH y Nginx](img/T2-proxy-clon.svg){ .diagrama }

    Un **clon enlazado** (*linked clone*) no copia el disco: comparte el de la principal y solo guarda lo que cambie a partir de ahí. Por eso ocupa tan poco. Se hace desde una **instantánea** porque es un punto congelado: `base-limpia` tiene Debian, tu usuario y SSH con clave, y nada más, y ya no va a cambiar aunque sigas trabajando en la principal.

    Un clon es una copia exacta, así que hereda todo lo que hace única a una máquina: el nombre, la IP, las claves SSH y la dirección MAC de la tarjeta de red. La MAC se arregla al clonar (paso 6 del apartado 2.1). Lo demás lo cambias en el apartado 2.2.

### 2.1 Clonar en VirtualBox

Según la versión de VirtualBox, y según si lo tienes en modo básico o experto, los menús pueden verse algo distintos. Las opciones son las mismas.

1. Abre una pestaña de PowerShell y conéctate a la principal, si no lo estás ya.

    ```powershell { .pc }
    ssh ana@192.168.56.10
    ```

    El *prompt* tiene que ser `ana@debian-garcia:~$`.

2. **Apaga la principal.** El clon arrancará con la misma IP, `192.168.56.10`, y no pueden estar las dos encendidas a la vez hasta que se la cambies.

    ```sh { .principal }
    sudo poweroff
    ```

    La sesión SSH se corta (`Connection to 192.168.56.10 closed`). Espera a que VirtualBox diga **Powered Off** junto a la máquina.

3. En VirtualBox, selecciona tu máquina, abre **Snapshots** y selecciona la instantánea **`base-limpia`**.
4. Clic derecho sobre ella y **Clone**.
5. **Name:** `debian-garcia-back1`.
6. **MAC Address Policy:** **Generate new MAC addresses for all network adapters**. Sin esto, las dos máquinas tendrían las mismas MAC y la red fallaría.
7. **Clone type:** **Linked Clone**.
8. Pulsa **Finish**.

    ![Diálogo de clonado de VirtualBox con el nombre debian-garcia-back1, MAC nuevas y clon enlazado](img/T2-proxy-clonar.png)

9. Con el clon seleccionado, en **Settings**, **System**, baja la memoria (**Base Memory**) a **512 MB** y pulsa **OK**. Un servidor sin escritorio con Nginx va sobrado, y así te caben tres máquinas encendidas.

    ![Ajustes del sistema del clon con la memoria base en 512 MB](img/T2-proxy-clon-memoria.png)

### 2.2 Darle su propia identidad

1. En VirtualBox, comprueba que la principal está **Powered Off**.
2. Arranca **solo el clon**, `debian-garcia-back1`, y espera un minuto a que termine de arrancar.
3. De momento el clon tiene la IP de la principal, así que te conectas igual que siempre. En la pestaña de tu ordenador:

    ```powershell { .pc }
    ssh ana@192.168.56.10
    ```

    No te pedirá `yes`: el clon tiene las mismas claves que la principal y tu ordenador ya las conoce. El *prompt* sale con el nombre de la principal, porque es una copia exacta:

    ```
    ana@debian-garcia:~$
    ```

    Si se queda esperando y acaba en `Connection timed out`, es que el clon aún no ha terminado de arrancar o que la principal sigue encendida. Compruébalo en VirtualBox, espera un poco y vuelve a lanzar el mismo `ssh`.

Ahora le cambias tres cosas: el nombre, la IP y las claves SSH. **Todo lo de este apartado va en el clon**, en esa sesión, aunque el *prompt* diga `debian-garcia`. Por eso sus bloques llevan la etiqueta del clon con raya discontinua.

#### El nombre

1. Cambia el nombre de la máquina. Son los dos comandos de la práctica 1.1; ejecútalos de uno en uno:

    ```sh { .clon }
    sudo hostnamectl set-hostname debian-garcia-back1
    ```

    Te pedirá la contraseña de `ana`. Al escribirla no se ve nada en pantalla; es normal.

    ```sh { .clon }
    sudo sed -i 's/^127\.0\.1\.1.*/127.0.1.1\tdebian-garcia-back1/' /etc/hosts
    ```

    Este segundo comando avisará `sudo: unable to resolve host debian-garcia-back1`. La máquina ya tiene el nombre nuevo, pero `/etc/hosts` todavía no: eso es justo lo que arregla este comando, y el aviso no volverá a salir.

2. Comprueba el nombre. El *prompt* seguirá diciendo `debian-garcia` hasta que vuelvas a entrar, pero el sistema ya lo tiene:

    ```sh { .clon }
    hostnamectl | head -1
    ```

    ```
     Static hostname: debian-garcia-back1
    ```

    Antes de esa línea pueden salir dos avisos `Failed to query product UUID: Access denied` y `Failed to query hardware serial: Access denied`. Salen porque lo ejecutas sin `sudo` y no tienen importancia.

3. Comprueba también `/etc/hosts`:

    ```sh { .clon }
    grep 127.0.1.1 /etc/hosts
    ```

    ```
    127.0.1.1	debian-garcia-back1
    ```

    Si sigue saliendo `debian-garcia`, vuelve a ejecutar el comando `sed` del paso 1.

#### La IP

Es la primera vez en esta práctica que editas un fichero con **nano**. Ten a mano estas teclas; en cada edición tendrás los pasos, pero aquí están todas juntas:

!!! tip "Chuleta de nano"
    | Para… | Pulsa |
    |---|---|
    | Moverte | Las flechas. **Ctrl+A** va al principio de la línea y **Ctrl+E** al final |
    | Buscar un texto | **Ctrl+W**, escribes el texto y **Enter**. Para la siguiente aparición, **Alt+W** |
    | Pegar lo que has copiado de la web | **Clic derecho** en la ventana de PowerShell o de Terminal de Windows. En Linux, **Ctrl+Mayús+V**; en macOS, **Cmd+V**. En nano no hay que activar nada antes |
    | Borrar la línea donde está el cursor | **Ctrl+K** |
    | Vaciar el fichero entero | **Alt+T** (o **Ctrl+K** muchas veces, hasta que no quede nada) |
    | Deshacer el último cambio | **Alt+U** |
    | Guardar | **Ctrl+O** y **Enter** para confirmar el nombre del fichero |
    | Salir | **Ctrl+X**. Si sales sin guardar, sale `Save modified buffer?`: pulsa **Y** y **Enter** para guardar, o **N** para salir sin guardar |

    Abajo del todo, nano recuerda las teclas: `^` es **Ctrl** y `M-` es **Alt**. Si nano dice `[ Read-only ]` o al guardar sale `Permission denied`, es que lo abriste sin `sudo`: sal con **Ctrl+X** y vuelve a abrirlo con `sudo nano`.

1. Abre el fichero de red:

    ```sh { .clon }
    sudo nano /etc/network/interfaces
    ```

2. Verás dos interfaces. `enp0s3` es la de NAT, la que sale a Internet: no la toques. `enp0s8` es la Host-only, la que configuraste en la práctica 1.1, y en su línea `address` está la IP. Baja con las flechas hasta esa línea, la última.
3. Pulsa **Ctrl+E** para ir al final de la línea, borra el `0/24` con la tecla de borrar hacia atrás y escribe `1/24`. La línea pasa de `192.168.56.10/24` a `192.168.56.11/24`. Si te lías, **Alt+U** deshace.
4. Guarda con **Ctrl+O** y **Enter**.
5. Sal con **Ctrl+X**.
6. Comprueba cómo ha quedado:

    ```sh { .clon }
    cat /etc/network/interfaces
    ```

    ```text hl_lines="17"
    # This file describes the network interfaces available on your system
    # and how to activate them. For more information, see interfaces(5).

    source /etc/network/interfaces.d/*

    # The loopback network interface
    auto lo
    iface lo inet loopback

    # The primary network interface
    allow-hotplug enp0s3
    iface enp0s3 inet dhcp

    # Red Host-only: acceso desde el anfitrión
    allow-hotplug enp0s8
    iface enp0s8 inet static
        address 192.168.56.11/24
    ```

    Puede que tu fichero tenga alguna línea más (por ejemplo, una de IPv6 debajo de `enp0s3`): déjalas como están. Lo que importa es que la línea `address` de `enp0s8` diga `.11`. Si no, vuelve al paso 1.

La IP nueva no se aplica hasta que reinicies, así que tu sesión SSH sigue viva.

#### Las claves de host SSH

El clon tiene las mismas claves que la principal, así que las dos máquinas tendrían la misma huella y no podrías distinguirlas.

1. Borra las claves:

    ```sh { .clon }
    sudo rm /etc/ssh/ssh_host_*
    ```

    No sale nada: en Linux, que no salga nada quiere decir que ha ido bien.

2. Genera unas nuevas:

    ```sh { .clon }
    sudo dpkg-reconfigure openssh-server
    ```

    Puede aparecer una pantalla azul, **Configuring openssh-server**, que avisa de que hay una versión nueva de `/etc/ssh/sshd_config` y de que la tuya está modificada. Lo está: la cambiaste en la práctica 1.1 para endurecer SSH. Deja la opción que ya viene marcada, **keep the local version currently installed**, y pulsa **Enter**. La otra opción sustituiría tu configuración por la de fábrica y podrías quedarte sin poder entrar.

    ![Pantalla azul de dpkg-reconfigure con la opción keep the local version currently installed marcada](img/T2-proxy-dpkg-sshd.png)

    Después salen las claves nuevas:

    ```
    Creating SSH2 RSA key; this may take some time ...
    3072 SHA256:/z8eaw+FMCPsUtdXNdQ7+KbWAm1/p7oqWEyBrjgcMYw root@debian-garcia-back1 (RSA)
    Creating SSH2 ECDSA key; this may take some time ...
    256 SHA256:9ds/HtuFbX5bJ2LSrpyVjH/Myu8Wm5poaA7adg4dlLY root@debian-garcia-back1 (ECDSA)
    Creating SSH2 ED25519 key; this may take some time ...
    256 SHA256:0LH4c6ncgLOppX80jLOw2xNsSHPSxsuGTHCb11GSQgM root@debian-garcia-back1 (ED25519)
    ssh.socket is a disabled or a static unit not running, not starting it.
    ```

    Son tres claves nuevas, ya con el nombre nuevo. La última línea no es un error: en tu máquina, SSH no arranca por *socket*.

3. **Apunta la huella de la clave `ED25519`** (lo que va detrás de `SHA256:`), porque la vas a comparar en cuanto te conectes.

#### Reiniciar el clon

```sh { .clon }
sudo reboot
```

La sesión SSH se corta, porque al volver la máquina ya tendrá la `.11`. Esa pestaña vuelve a tu ordenador (`PS C:\Users\...>`).

### 2.3 Conectarte a las dos

1. En VirtualBox, arranca también la principal y espera a que termine de arrancar.
2. **Primera pestaña**, la principal. En tu ordenador:

    ```powershell { .pc }
    ssh ana@192.168.56.10
    ```

    El *prompt* tiene que ser `ana@debian-garcia:~$`. Esta pestaña se queda para la principal.

3. Abre una **segunda pestaña** con **Ctrl+Mayús+T** (o el **+** de arriba). Es tu ordenador otra vez. Conéctate a `back1`:

    ```powershell { .pc }
    ssh ana@192.168.56.11
    ```

    Es la primera vez que entras en la `.11`, así que SSH te enseña su huella y te pregunta:

    ```
    The authenticity of host '192.168.56.11 (192.168.56.11)' can't be established.
    ED25519 key fingerprint is SHA256:0LH4c6ncgLOppX80jLOw2xNsSHPSxsuGTHCb11GSQgM.
    This key is not known by any other names.
    Are you sure you want to continue connecting (yes/no/[fingerprint])?
    ```

4. Compárala con la que apuntaste al regenerar las claves. Si es la misma, escribe `yes` y pulsa **Enter**. Es la misma comprobación que hiciste en la práctica 1.1, y por eso has regenerado las claves: ahora cada máquina tiene su propia huella. El *prompt* ya sale con el nombre nuevo:

    ```
    ana@debian-garcia-back1:~$
    ```

    Si sale `Connection timed out`, `back1` no tiene la `.11`: entra por la ventana de VirtualBox y revisa `/etc/network/interfaces` como en el apartado 2.2.

5. Abre una **tercera pestaña**, que se queda en tu ordenador para `curl` y para el fichero `hosts`.

## 3. Configurar el servidor de detrás

Este apartado va entero en `back1`. Ve a su pestaña y comprueba que el *prompt* es `ana@debian-garcia-back1:~$`.

1. Actualiza la lista de paquetes:

    ```sh { .back1 }
    sudo apt update
    ```

    Te pedirá la contraseña. Tiene que acabar sin líneas que empiecen por `Err` o `E:`.

2. Instala Nginx:

    ```sh { .back1 }
    sudo apt install nginx
    ```

    Te preguntará si quieres continuar (`[Y/n]`): pulsa **Enter**.

3. Comprueba que está en marcha:

    ```sh { .back1 }
    systemctl status nginx --no-pager
    ```

    Tiene que decir `Active: active (running)`.

Ahora crea una página que diga quién es:

1. Abre el fichero:

    ```sh { .back1 }
    sudo nano /var/www/html/index.html
    ```

2. El fichero es nuevo, así que nano sale vacío (abajo pone `[ New File ]`). Si tuviera algo, vacíalo con **Alt+T**.
3. Copia este contenido con el botón de copiar del bloque y pégalo en nano con **clic derecho**:

    ```html title="/var/www/html/index.html"
    <!DOCTYPE html>
    <html lang="es">
    <head><meta charset="utf-8"><title>back1</title></head>
    <body style="font-family:sans-serif;background:#d7efe7;text-align:center;padding-top:15%">
    <h1>Servidor back1</h1>
    <p>debian-garcia-back1</p>
    <p>192.168.56.11</p>
    </body>
    </html>
    ```

4. Guarda con **Ctrl+O** y **Enter**.
5. Sal con **Ctrl+X**.
6. Comprueba que se ha guardado entero:

    ```sh { .back1 }
    cat /var/www/html/index.html
    ```

    Tienen que salir las nueve líneas, de `<!DOCTYPE html>` a `</html>`. Si falta la primera o sale alguna repetida, vuelve al paso 1 y vacía el fichero con **Alt+T** antes de pegar.

El sitio por defecto de Nginx sirve `index.html` antes que su propia página de bienvenida, así que no hace falta tocar la configuración ni recargar.

Pásate a la pestaña de **tu ordenador** y compruébalo:

1. En el navegador, entra en `http://192.168.56.11`. Tiene que salir la página verde:

    ![Página verde de back1 en el navegador, en http://192.168.56.11](img/T2-proxy-back1.png)

2. Si sale la página de bienvenida de Nginx, Chrome la tenía guardada: pulsa **Ctrl+F5**.

## 4. Configurar el proxy inverso

Pasas a la **principal**: ve a su pestaña y comprueba que el *prompt* es `ana@debian-garcia:~$`.

### 4.1 Crear el sitio

1. Abre un fichero nuevo para el sitio:

    ```sh { .principal }
    sudo nano /etc/nginx/sites-available/app.garcia.test
    ```

2. Es un fichero nuevo, así que nano sale vacío (`[ New File ]`).
3. Copia este contenido y pégalo con **clic derecho**:

    ```nginx title="/etc/nginx/sites-available/app.garcia.test"
    server {
        listen 80;
        listen [::]:80;
        server_name app.garcia.test;

        access_log /var/log/nginx/app.access.log;
        error_log  /var/log/nginx/app.error.log;

        location / {
            proxy_pass http://192.168.56.11;
            proxy_set_header Host              $host;
            proxy_set_header X-Real-IP         $remote_addr;
            proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }
    }
    ```

4. Guarda con **Ctrl+O** y **Enter**.
5. Sal con **Ctrl+X**.
6. Comprueba que está entero:

    ```sh { .principal }
    cat /etc/nginx/sites-available/app.garcia.test
    ```

    Tiene que salir lo mismo que has pegado, de `server {` a la última `}`.

### 4.2 Qué dice el sitio

Tiene dos partes.

**El bloque `server` dice cuándo se aplica.** Es como los sitios de la práctica 2.1:

| Línea | Qué hace |
|---|---|
| `listen 80;` y `listen [::]:80;` | Atiende las peticiones HTTP que llegan al puerto 80, por IPv4 y por IPv6 |
| `server_name app.garcia.test;` | Solo las que piden ese nombre |
| `access_log` y `error_log` | Este sitio tiene sus propios registros, separados de los de `web1` y `web2` |

**El bloque `location /` dice qué hacer.** `proxy_pass http://192.168.56.11;` es la línea que convierte este sitio en un proxy inverso: cada petición que llegue se reenvía a `back1`. No hay `root` porque este sitio no sirve ningún fichero, solo hace de intermediario.

Las cuatro líneas `proxy_set_header` añaden cabeceras a la petición que la `.10` le hace a `back1`. Sin ellas, `back1` solo sabría que le ha llegado una petición desde la `.10`. Con ellas, se entera de cómo era la petición de tu ordenador:

| Cabecera | Qué le cuenta a `back1` | Valor en esta práctica | Sin ella |
|---|---|---|---|
| `Host` | El nombre que pidió el cliente | `app.garcia.test` | `back1` recibiría `Host: 192.168.56.11` |
| `X-Real-IP` | La IP del cliente real | `192.168.56.1` | `back1` solo conocería la IP de la principal |
| `X-Forwarded-For` | Las IP por las que ha pasado la petición, por si hay varios proxys | `192.168.56.1` | Igual que la anterior |
| `X-Forwarded-Proto` | Si el cliente llegó por `http` o por `https` | `http` | `back1` no sabría si el cliente usó HTTPS |

### 4.3 Activarlo

Sigues en la principal (`ana@debian-garcia:~$`).

1. Activa el sitio con un enlace en `sites-enabled`:

    ```sh { .principal }
    sudo ln -s /etc/nginx/sites-available/app.garcia.test /etc/nginx/sites-enabled/
    ```

    No sale nada. Si sale `File exists`, el enlace ya estaba: sigue al paso 2.

2. Comprueba que el enlace está:

    ```sh { .principal }
    ls -l /etc/nginx/sites-enabled/
    ```

    Tiene que salir una línea con `app.garcia.test -> /etc/nginx/sites-available/app.garcia.test`, junto a las de tus otros sitios.

3. Comprueba la configuración:

    ```sh { .principal }
    sudo nginx -t
    ```

    ```
    nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
    nginx: configuration file /etc/nginx/nginx.conf test is successful
    ```

    Si da un error, te dice el fichero y la línea (por ejemplo, `in /etc/nginx/sites-enabled/app.garcia.test:12`). Abre el fichero con el `sudo nano` del apartado 4.1, corrígelo (lo normal es un `;` o una `}` que falta), guarda, sal y vuelve a ejecutar `sudo nginx -t`. No sigas hasta que diga `successful`.

4. Recarga Nginx para que aplique el sitio nuevo:

    ```sh { .principal }
    sudo systemctl reload nginx
    ```

    No sale nada.

### 4.4 El nombre, en tu ordenador

Añade `app.garcia.test` a tu fichero `hosts`, **apuntando a la `.10`**, que es el proxy. No a la `.11`: esa es la gracia. Tu ordenador solo hablará con la `.10`, y la `.10` irá a buscar la página a `back1`.

La línea ya existe desde la práctica 2.1; solo tienes que añadir el nombre nuevo al final.

=== "Windows"

    1. Pulsa **Win + X** y elige **Terminal (Administrador)** (o **Windows PowerShell (Administrador)**). Acepta el aviso de Windows.
    2. En esa ventana, abre el fichero con el Bloc de notas:

        ```powershell { .pc }
        notepad C:\Windows\System32\drivers\etc\hosts
        ```

    3. Busca la línea que empieza por `192.168.56.10`, pon el cursor al final y escribe cuatro espacios y `app.garcia.test`. Tiene que quedar así:

        ```
        192.168.56.10    web1.garcia.test    web2.garcia.test    app.garcia.test
        ```

    4. Guarda con **Ctrl+S** y cierra el Bloc de notas. Si al guardar te dice que no tienes permiso, es que no lo abriste desde una terminal de administrador: vuelve al paso 1.
    5. Comprueba que el nombre ya va a la `.10`:

        ```powershell { .pc }
        ping -n 1 app.garcia.test
        ```

        La primera línea tiene que decir `Haciendo ping a app.garcia.test [192.168.56.10]` (o `Pinging app.garcia.test [192.168.56.10]`).

=== "Linux / macOS"

    1. Abre el fichero:

        ```sh { .pc }
        sudo nano /etc/hosts
        ```

    2. Pulsa **Ctrl+W**, escribe `192.168.56.10` y **Enter**: el cursor se pone en esa línea.
    3. Pulsa **Ctrl+E** para ir al final de la línea y escribe cuatro espacios y `app.garcia.test`. Tiene que quedar así:

        ```
        192.168.56.10    web1.garcia.test    web2.garcia.test    app.garcia.test
        ```

    4. Guarda con **Ctrl+O** y **Enter**, y sal con **Ctrl+X**.
    5. Comprueba que el nombre ya va a la `.10`:

        ```sh { .pc }
        ping -c 1 app.garcia.test
        ```

        La primera línea tiene que decir `PING app.garcia.test (192.168.56.10)`.

### 4.5 Probarlo

En tu ordenador, entra en `http://app.garcia.test` con el navegador. Verás la página de `back1`, aunque tu ordenador solo ha hablado con la `.10`:

![La página de back1 en el navegador, pedida como http://app.garcia.test](img/T2-proxy-app.png)

!!! tip "Si ves la página por defecto de Nginx"
    Justo después de un `reload`, la primera petición puede atenderla todavía la configuración anterior. Pulsa **Ctrl+F5** en el navegador. Si sigue igual, recarga otra vez Nginx en la principal y vuelve a probar:

    ```sh { .principal }
    sudo systemctl reload nginx
    ```

## 5. Seguir la petición

Este apartado tiene tres partes. Primero miras qué apunta cada máquina en su registro. Después haces los cambios, agrupados por máquina. Al final compruebas el resultado.

### 5.1 Qué ve cada máquina

1. En la pestaña de **tu ordenador**, haz una petición:

    === "Windows (PowerShell)"

        ```powershell { .pc }
        curl.exe -s -o NUL http://app.garcia.test
        ```

    === "Linux / macOS"

        ```sh { .pc }
        curl -s -o /dev/null http://app.garcia.test
        ```

    No sale nada: `-s` calla el progreso y `-o` tira la página. Solo quieres que quede apuntada en los registros.

2. Pásate a la pestaña de la **principal** (`ana@debian-garcia:~$`) y mira la última línea de su registro:

    ```sh { .principal }
    sudo tail -n 1 /var/log/nginx/app.access.log
    ```

    ```
    192.168.56.1 - - [15/Nov/2026:19:39:51 +0100] "GET / HTTP/1.1" 200 268 "-" "curl/8.12.1"
    ```

3. Pásate a la pestaña de **back1** (`ana@debian-garcia-back1:~$`) y mira la última línea del suyo. Si es el primer `sudo` de la sesión, te pedirá la contraseña:

    ```sh { .back1 }
    sudo tail -n 1 /var/log/nginx/access.log
    ```

    ```
    192.168.56.10 - - [15/Nov/2026:19:39:51 +0100] "GET / HTTP/1.0" 200 268 "-" "curl/8.12.1"
    ```

    Si en alguna de las dos la línea no es de ahora (mira la hora), la petición no ha llegado: vuelve al paso 1 y quita `-s` para ver el error.

Las dos líneas tienen la misma hora porque son la misma petición, vista desde cada lado:

| Máquina | Quién le ha pedido la página | Versión de HTTP |
|---|---|---|
| La principal | `192.168.56.1`, tu ordenador | `HTTP/1.1` |
| back1 | `192.168.56.10`, el proxy | `HTTP/1.0` |

Para `back1`, el cliente es el proxy. Si tuviera que saber quién es el usuario de verdad (para sus estadísticas, para bloquear una IP, para saber desde dónde se conecta la gente), no podría.

La versión también cambia: el proxy habla con `back1` en `HTTP/1.0`, que es lo que usa Nginx por defecto para reenviar. Te servirá para distinguir qué peticiones han pasado por el proxy.

### 5.2 Por qué se toca back1

El proxy ya le manda a `back1` la IP de tu ordenador: es la cabecera `X-Real-IP` del apartado 4. Pero `back1` no le hace caso y sigue apuntando la IP de quien se conecta, que es la `.10`.

Piénsalo como una carta. La IP de la conexión es el remite del sobre, y ese siempre será el proxy, porque es quien se conecta de verdad. La cabecera es una nota dentro del sobre: «esto me lo ha pedido `192.168.56.1`». Leer la nota, y decidir si se la cree, solo lo puede hacer quien recibe la carta.

![La IP del cliente: por el proxy, el remite del sobre es la .10 y la nota X-Real-IP dice .1, y back1 se la cree. Si tu ordenador va directo con una nota inventada, back1 no se la cree](img/T2-proxy-ip-real.svg){ .diagrama }

| Máquina | Qué hace con la IP del cliente |
|---|---|
| La principal (.10) | La manda en la cabecera `X-Real-IP`. Ya lo hace desde el apartado 4 |
| back1 (.11) | Decide si lee esa cabecera y de quién se la cree. Es lo que vas a configurar |

### 5.3 Los cambios en back1

En `back1` vas a añadir tres líneas al sitio por defecto:

- `real_ip_header X-Real-IP;`: «la IP del cliente es la que diga la cabecera `X-Real-IP`».
- `set_real_ip_from 192.168.56.10;`: «pero créetela solo si la petición viene de la `.10`». Es imprescindible: si `back1` creyera la cabecera venga de quien venga, cualquiera podría mandar `X-Real-IP: 1.2.3.4` y hacerse pasar por otra IP. Lo probarás en el apartado 5.5.
- `add_header X-Servidor $hostname;`: añade a cada respuesta una cabecera con el nombre de la máquina (`$hostname`), como una firma.

Ve a la pestaña de **back1** (`ana@debian-garcia-back1:~$`).

1. Abre el sitio por defecto:

    ```sh { .back1 }
    sudo nano /etc/nginx/sites-available/default
    ```

2. El fichero ya existe y tiene muchos comentarios (líneas que empiezan por `#`). Pulsa **Ctrl+W**, escribe `server_name _;` y **Enter**: el cursor se pone en esa línea.
3. Pulsa **Ctrl+E** para ir al final de la línea y **Enter** dos veces para abrir una línea en blanco debajo.
4. Copia estas dos líneas y pégalas con **clic derecho**:

    ```nginx title="/etc/nginx/sites-available/default"
        set_real_ip_from 192.168.56.10;
        real_ip_header   X-Real-IP;
    ```

5. Pulsa **Ctrl+W**, escribe `try_files` y **Enter**: el cursor se pone en la línea `try_files $uri $uri/ =404;`, dentro de `location /`.
6. Pulsa **Ctrl+E** y **Enter** para abrir una línea debajo, y pega esta:

    ```nginx title="/etc/nginx/sites-available/default"
            add_header X-Servidor $hostname;
    ```

7. Guarda con **Ctrl+O** y **Enter**.
8. Sal con **Ctrl+X**.
9. Comprueba cómo ha quedado esa parte del fichero:

    ```sh { .back1 }
    grep -A 10 'server_name _;' /etc/nginx/sites-available/default
    ```

    Las líneas nuevas son las marcadas:

    ```nginx hl_lines="3 4 10"
        server_name _;

        set_real_ip_from 192.168.56.10;
        real_ip_header   X-Real-IP;

        location / {
            # First attempt to serve request as file, then
            # as directory, then fall back to displaying a 404.
            try_files $uri $uri/ =404;
            add_header X-Servidor $hostname;
        }
    ```

    A Nginx le da igual la sangría, pero con cuatro espacios se ve mejor dentro de qué bloque está cada línea. Si `add_header` ha quedado debajo de la `}` de `location`, vuelve al paso 1, ponte en esa línea, bórrala con **Ctrl+K** y pégala en su sitio.

10. Comprueba la configuración:

    ```sh { .back1 }
    sudo nginx -t
    ```

    Tiene que terminar en `test is successful`. Si sale un error, dice la línea: vuelve al paso 1 y corrígela.

11. Recarga Nginx:

    ```sh { .back1 }
    sudo systemctl reload nginx
    ```

### 5.4 El cambio en la principal

La principal también firmará sus respuestas, con su propio nombre. Ve a la pestaña de la **principal** (`ana@debian-garcia:~$`).

1. Abre el sitio:

    ```sh { .principal }
    sudo nano /etc/nginx/sites-available/app.garcia.test
    ```

2. Pulsa **Ctrl+W**, escribe `X-Forwarded-Proto` y **Enter**: el cursor se pone en la última línea `proxy_set_header`.
3. Pulsa **Ctrl+E** y **Enter** para abrir una línea debajo, y pega esta:

    ```nginx title="/etc/nginx/sites-available/app.garcia.test"
            add_header X-Proxy $hostname;
    ```

4. Guarda con **Ctrl+O** y **Enter**.
5. Sal con **Ctrl+X**.
6. Comprueba cómo ha quedado el bloque `location`:

    ```sh { .principal }
    grep -A 7 'location /' /etc/nginx/sites-available/app.garcia.test
    ```

    ```nginx hl_lines="7"
        location / {
            proxy_pass http://192.168.56.11;
            proxy_set_header Host              $host;
            proxy_set_header X-Real-IP         $remote_addr;
            proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
            add_header X-Proxy $hostname;
        }
    ```

7. Comprueba la configuración:

    ```sh { .principal }
    sudo nginx -t
    ```

    Tiene que terminar en `test is successful`.

8. Recarga Nginx:

    ```sh { .principal }
    sudo systemctl reload nginx
    ```

### 5.5 Comprobarlo

#### La IP real

1. En la pestaña de **tu ordenador**, haz otra petición por el proxy:

    === "Windows (PowerShell)"

        ```powershell { .pc }
        curl.exe -s -o NUL http://app.garcia.test
        ```

    === "Linux / macOS"

        ```sh { .pc }
        curl -s -o /dev/null http://app.garcia.test
        ```

2. Pásate a la pestaña de **back1** (`ana@debian-garcia-back1:~$`) y mira la última línea del registro:

    ```sh { .back1 }
    sudo tail -n 1 /var/log/nginx/access.log
    ```

    ```
    192.168.56.1 - - [15/Nov/2026:19:40:05 +0100] "GET / HTTP/1.0" 200 268 "-" "curl/8.12.1"
    ```

    Si sigue saliendo `192.168.56.10`, `back1` no ha cogido los cambios: revisa el paso 9 del apartado 5.3 y vuelve a ejecutar `sudo nginx -t` y `sudo systemctl reload nginx` en `back1`.

Compárala con la de antes:

| | IP apuntada | Versión de HTTP |
|---|---|---|
| Antes (apartado 5.1) | `192.168.56.10`, el proxy | `HTTP/1.0` |
| Ahora | `192.168.56.1`, tu ordenador | `HTTP/1.0` |

Solo ha cambiado la IP. La petición sigue llegando por el proxy (por eso sigue siendo `HTTP/1.0`), pero `back1` ya apunta al cliente real.

#### Una IP falsa

Ahora haz de tramposo: pide la página **directamente a `back1`**, saltándote el proxy, y mándale tú una cabecera `X-Real-IP` inventada.

1. En la pestaña de **tu ordenador** (`-H` añade una cabecera a la petición):

    === "Windows (PowerShell)"

        ```powershell { .pc }
        curl.exe -s -o NUL -H "X-Real-IP: 1.2.3.4" http://192.168.56.11
        ```

    === "Linux / macOS"

        ```sh { .pc }
        curl -s -o /dev/null -H "X-Real-IP: 1.2.3.4" http://192.168.56.11
        ```

2. En la pestaña de **back1** (`ana@debian-garcia-back1:~$`):

    ```sh { .back1 }
    sudo tail -n 1 /var/log/nginx/access.log
    ```

    ```
    192.168.56.1 - - [15/Nov/2026:19:40:09 +0100] "GET / HTTP/1.1" 200 268 "-" "curl/8.12.1"
    ```

`back1` apunta `192.168.56.1` y no `1.2.3.4`: la cabecera venía de tu ordenador, no de la `.10`, y `set_real_ip_from` hace que no se la crea. Fíjate también en el `HTTP/1.1`: esta petición no ha pasado por el proxy.

#### Las firmas

En la pestaña de **tu ordenador**, pide solo las cabeceras de la respuesta:

=== "Windows (PowerShell)"

    ```powershell { .pc }
    curl.exe -I http://app.garcia.test
    ```

=== "Linux / macOS"

    ```sh { .pc }
    curl -I http://app.garcia.test
    ```

```
HTTP/1.1 200 OK
Server: nginx
Date: Sun, 15 Nov 2026 18:40:13 GMT
Content-Type: text/html
Content-Length: 268
Connection: keep-alive
Last-Modified: Sun, 15 Nov 2026 18:39:35 GMT
ETag: "6af9fc67-10c"
X-Servidor: debian-garcia-back1
Accept-Ranges: bytes
X-Proxy: debian-garcia
```

La respuesta lleva las dos firmas: `X-Servidor` dice que ha salido de `back1` y `X-Proxy` que ha pasado por la principal. La hora de `Date` va en GMT, una hora menos que la de los registros. Si falta `X-Servidor`, revisa el apartado 5.3; si falta `X-Proxy`, el 5.4.

## 6. Cuando el de detrás falla: 502

![El 502 Bad Gateway: la principal recibe la petición, intenta conectar con back1, que tiene Nginx parado, y devuelve el error](img/T2-proxy-esquema-502.svg){ .diagrama }

1. En la pestaña de **back1** (`ana@debian-garcia-back1:~$`), para Nginx:

    ```sh { .back1 }
    sudo systemctl stop nginx
    ```

2. Comprueba que está parado:

    ```sh { .back1 }
    systemctl is-active nginx
    ```

    ```
    inactive
    ```

3. En **tu ordenador**, entra otra vez en `http://app.garcia.test` con el navegador (o pulsa **F5** si ya la tenías abierta). El proxy responde **`502 Bad Gateway`**:

    ![Error 502 Bad Gateway en http://app.garcia.test, con nginx debajo](img/T2-proxy-502.png)

    Esa página de error la genera el proxy, no `back1`, que está parado. El proxy funciona, pero no consigue respuesta del servidor de detrás. El motivo queda en el registro de errores del proxy.

4. En la pestaña de la **principal** (`ana@debian-garcia:~$`):

    ```sh { .principal }
    sudo tail -n 1 /var/log/nginx/app.error.log
    ```

    ```
    2026/11/15 19:40:26 [error] 1006#1006: *12 connect() failed (111: Connection refused) while connecting to upstream, client: 192.168.56.1, server: app.garcia.test, request: "GET / HTTP/1.1", upstream: "http://192.168.56.11:80/", host: "app.garcia.test"
    ```

    Es una línea muy larga. Por partes:

    | Trozo | Qué quiere decir |
    |---|---|
    | `2026/11/15 19:40:26 [error]` | Cuándo pasó y lo grave que es |
    | `1006#1006: *12` | El proceso de Nginx que lo atendió y el número de conexión. No hace falta para entender el error |
    | `connect() failed (111: Connection refused)` | El proxy intentó conectarse y le dijeron que no |
    | `while connecting to upstream` | Al conectarse con el servidor de detrás. *Upstream* es el nombre que le da Nginx |
    | `client: 192.168.56.1` | Quién hizo la petición: tu ordenador |
    | `server: app.garcia.test` | Qué sitio de la principal la atendió |
    | `request: "GET / HTTP/1.1"` | Qué pidió el cliente |
    | `upstream: "http://192.168.56.11:80/"` | A quién llamó el proxy: `back1`, puerto 80 |
    | `host: "app.garcia.test"` | El nombre que pidió el cliente |

    `Connection refused` quiere decir que la máquina `back1` está encendida y contesta, pero nadie escucha en su puerto 80. Si `back1` estuviera apagada o no se pudiera llegar a ella, el mensaje sería otro:

    | Mensaje | Qué pasa |
    |---|---|
    | `111: Connection refused` | La máquina está viva, pero el servicio está parado |
    | `113: No route to host` o `upstream timed out (110: Connection timed out)` | No se llega a la máquina: está apagada, o la red o un cortafuegos no dejan pasar |

5. Déjalo como estaba. En la pestaña de **back1**, arranca Nginx:

    ```sh { .back1 }
    sudo systemctl start nginx
    ```

6. Comprueba que está en marcha:

    ```sh { .back1 }
    systemctl is-active nginx
    ```

    ```
    active
    ```

7. En **tu ordenador**, recarga `http://app.garcia.test` con **F5**: vuelve la página de `back1`.

!!! info "Lo verás mucho"
    En el Tema 3 pondrás Nginx delante de servidores de aplicaciones. Cuando una aplicación se cae, lo que ve el usuario es este `502`, y lo primero que hay que mirar es el registro de errores del proxy.

## 7. Que nadie se salte el proxy

Lo vas a hacer en tres pasos: ver el problema, entender por qué la solución de la práctica 2.3 no sirve aquí, y aplicar la que sí funciona.

### 7.1 El problema

En **tu ordenador**, entra con el navegador en `http://192.168.56.11`. Sale la página de `back1`, igual que en el apartado 3: cualquiera que llegue a su IP se salta el proxy. Un servidor de detrás debería aceptar **solo** al proxy.

### 7.2 Por qué allow y deny no sirven aquí

Lo primero que se te ocurrirá es lo de la práctica 2.3: `allow 192.168.56.10;` y `deny all;`. No lo hagas; no funciona.

`allow` y `deny` miran la IP que Nginx tiene apuntada como cliente. Y en el apartado 5 le has dicho a `back1` que, cuando la petición venga del proxy, el cliente es el que diga `X-Real-IP`. Con `allow 192.168.56.10; deny all;` las dos peticiones dirían `192.168.56.1` y las dos se rechazarían, también la buena. Para saber quién llama de verdad hay que mirar otra variable:

![Qué mira cada regla: por el proxy, el remite es la .10 y la IP del cliente la .1; directa, las dos son la .1. allow y deny rechazan las dos; el if del 7.3 solo la directa](img/T2-proxy-allow-deny.svg){ .diagrama }

| Variable | Qué contiene | Por el proxy | Directa |
|---|---|---|---|
| `$remote_addr` | La IP del cliente, ya corregida con `X-Real-IP`. Es la que miran `allow` y `deny` | `192.168.56.1` | `192.168.56.1` |
| `$realip_remote_addr` | Quien se conecta de verdad, el remite del sobre | `192.168.56.10` | `192.168.56.1` |

### 7.3 La solución

La regla es: si quien se conecta (`$realip_remote_addr`) no es la `.10`, responde `403`.

Ve a la pestaña de **back1** (`ana@debian-garcia-back1:~$`).

1. Abre el sitio por defecto:

    ```sh { .back1 }
    sudo nano /etc/nginx/sites-available/default
    ```

2. Pulsa **Ctrl+W**, escribe `real_ip_header` y **Enter**: el cursor se pone en la línea que añadiste en el apartado 5.3.
3. Pulsa **Ctrl+E** y **Enter** dos veces para abrir una línea en blanco debajo.
4. Copia estas tres líneas y pégalas con **clic derecho**:

    ```nginx title="/etc/nginx/sites-available/default"
        if ($realip_remote_addr != 192.168.56.10) {
            return 403;
        }
    ```

    Tienen que quedar dentro del bloque `server` y **fuera** de `location /`, es decir, antes de la línea `location / {`.

5. Guarda con **Ctrl+O** y **Enter**.
6. Sal con **Ctrl+X**.
7. Comprueba cómo ha quedado:

    ```sh { .back1 }
    grep -A 9 'server_name _;' /etc/nginx/sites-available/default
    ```

    ```nginx hl_lines="6 7 8"
        server_name _;

        set_real_ip_from 192.168.56.10;
        real_ip_header   X-Real-IP;

        if ($realip_remote_addr != 192.168.56.10) {
            return 403;
        }

        location / {
    ```

8. Comprueba la configuración:

    ```sh { .back1 }
    sudo nginx -t
    ```

    Tiene que terminar en `test is successful`. Si dice `"if" directive is not allowed here`, el bloque ha quedado en otro sitio: vuelve al paso 1, bórralo con **Ctrl+K** (tres veces, una por línea) y pégalo debajo de `real_ip_header`.

9. Recarga Nginx:

    ```sh { .back1 }
    sudo systemctl reload nginx
    ```

10. Prueba las dos rutas. En la pestaña de **tu ordenador**:

    === "Windows (PowerShell)"

        ```powershell { .pc }
        curl.exe -s -o NUL -w "%{http_code}\n" http://192.168.56.11
        curl.exe -s -o NUL -w "%{http_code}\n" http://app.garcia.test
        ```

    === "Linux / macOS"

        ```sh { .pc }
        curl -s -o /dev/null -w "%{http_code}\n" http://192.168.56.11
        curl -s -o /dev/null -w "%{http_code}\n" http://app.garcia.test
        ```

    ```
    403
    200
    ```

    Con `-w "%{http_code}\n"` curl escribe solo el código de la respuesta: una línea por petición. La directa (`192.168.56.11`) da `403` y la que pasa por el proxy (`app.garcia.test`), `200`. Si las dos dan `403`, has usado `allow` y `deny` o `$remote_addr`: revisa el paso 7.

11. En la pestaña de **back1**, mira las dos últimas líneas del registro:

    ```sh { .back1 }
    sudo tail -n 2 /var/log/nginx/access.log
    ```

    ```
    192.168.56.1 - - [15/Nov/2026:19:40:32 +0100] "GET / HTTP/1.1" 403 146 "-" "curl/8.12.1"
    192.168.56.1 - - [15/Nov/2026:19:40:32 +0100] "GET / HTTP/1.0" 200 268 "-" "curl/8.12.1"
    ```

    Las dos muestran la IP real. La primera llegó directa (`HTTP/1.1`) y fue rechazada; la segunda llegó por el proxy (`HTTP/1.0`) y se sirvió.

12. Mira la configuración completa del sitio por defecto de `back1`, sin los comentarios:

    ```sh { .back1 }
    grep -v '^\s*#' /etc/nginx/sites-available/default | grep -v '^\s*$'
    ```

    ```nginx
    server {
        listen 80 default_server;
        listen [::]:80 default_server;
        root /var/www/html;
        index index.html index.htm index.nginx-debian.html;
        server_name _;
        set_real_ip_from 192.168.56.10;
        real_ip_header   X-Real-IP;
        if ($realip_remote_addr != 192.168.56.10) {
            return 403;
        }
        location / {
            try_files $uri $uri/ =404;
            add_header X-Servidor $hostname;
        }
    }
    ```

!!! info "En el mundo real"
    Esto se suele resolver un paso antes, con un **cortafuegos** que solo deja llegar al puerto 80 de los servidores de detrás las conexiones del proxy. Así ni siquiera llegan a Nginx.

## 8. Haz las instantáneas

Apaga las dos máquinas: primero `back1` y después la principal.

1. En la pestaña de **back1** (`ana@debian-garcia-back1:~$`):

    ```sh { .back1 }
    sudo poweroff
    ```

    La sesión se corta y la pestaña vuelve a tu ordenador.

2. En la pestaña de la **principal** (`ana@debian-garcia:~$`):

    ```sh { .principal }
    sudo poweroff
    ```

3. En VirtualBox, espera a que las dos digan **Powered Off**.
4. Selecciona la principal, abre **Snapshots**, pulsa **Take** y llama a la instantánea `p2.4-proxy`.
5. Selecciona `debian-garcia-back1` y haz lo mismo, con el nombre `back1-listo`.

La principal tiene ya una instantánea por práctica:

![Árbol de instantáneas de la principal: base-limpia, p2.1-nginx, p2.2-https, p2.3-auth y p2.4-proxy](img/T2-proxy-instantaneas-principal.png)

`back1` tiene su propio árbol, con una sola instantánea. Aunque comparte el disco con la principal por ser un clon enlazado, para VirtualBox es otra máquina, con sus instantáneas aparte:

![Árbol de instantáneas de back1, con back1-listo](img/T2-proxy-instantaneas-back1.png)

Debajo de la última instantánea siempre aparece **Current State**, que es la máquina tal como está ahora. Si pone **Current State (changed)**, solo quiere decir que algo ha cambiado desde la última instantánea; es normal en cuanto vuelves a encender la máquina.

---

## Cuestiones finales

!!! question "Cuestión 1"
    ¿Qué diferencia hay entre un proxy de reenvío y un proxy inverso? Pon un ejemplo de cada uno que hayas usado o visto, aunque no lo supieras.

!!! question "Cuestión 2"
    ¿Por qué hay que apagar la máquina principal antes de arrancar el clon por primera vez? ¿Qué tres cosas le has cambiado al clon y por qué cada una?

!!! question "Cuestión 3"
    Sin `set_real_ip_from`, ¿qué IP aparecería en el registro de `back1`? ¿Y si pusieras `real_ip_header` pero no `set_real_ip_from`? ¿Qué riesgo habría?

!!! question "Cuestión 4"
    Explica qué significa un `502 Bad Gateway` y en qué se diferencia de un `404` y de un `503`. ¿En qué máquina buscas la causa?

!!! question "Cuestión 5"
    ¿Por qué conviene que `back1` solo acepte peticiones del proxy? ¿Por qué `allow 192.168.56.10` no sirve cuando usas `real_ip_header`, y qué diferencia hay entre `$remote_addr` y `$realip_remote_addr`?

## Entrega

Esta práctica cuenta como un **ejercicio**: se califica solo con el **documento de evidencias**. No hay demostración en clase.

### Documento de evidencias

Un **PDF** llamado `P2.4-Apellido-Nombre.pdf` con portada, las evidencias (en texto, con comando y *prompt*) y las respuestas a las cuestiones.

| # | Qué hay que demostrar | Dónde | Comando cuya salida se pega |
|---|---|---|---|
| 1 | `back1` tiene su propio nombre e IP | back1 | `hostnamectl` e `ip -br a` (sin `sudo`, `hostnamectl` empieza con dos avisos `Failed to query ... Access denied`: son normales) |
| 2 | `back1` tiene sus propias claves de host | back1 y la principal | `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` en las dos, para compararlas |
| 3 | La configuración del proxy | La principal | `cat /etc/nginx/sites-available/app.garcia.test` |
| 4 | La configuración de `back1` (IP real, cabecera y restricción al proxy) | back1 | `grep -v '^\s*#' /etc/nginx/sites-available/default` |
| 5 | La respuesta pasa por las dos máquinas | Tu ordenador | `curl.exe -I http://app.garcia.test` |
| 6 | Los dos registros de la misma petición | Las dos | La última línea de `app.access.log` (principal) y de `access.log` (`back1`) |
| 7 | El `502` y su causa | La principal | La última línea de `app.error.log` con Nginx parado en `back1` |
| 8 | `back1` solo acepta al proxy | Tu ordenador y back1 | Los dos `curl.exe` del apartado 7.3 y `sudo tail -n 2 /var/log/nginx/access.log` en `back1` |
| 9 | Las instantáneas | Tu ordenador | **Captura** del árbol de instantáneas de cada máquina en VirtualBox |

Cada evidencia, con **una frase tuya** explicando qué demuestra.

### Criterios de evaluación

| Criterio | Peso |
|---|---|
| Las nueve evidencias están completas, en texto (salvo las capturas), y muestran el resultado que se pide | 50 % |
| Cada evidencia lleva una frase tuya que explica qué demuestra | 20 % |
| Las cinco cuestiones están respondidas, las respuestas son correctas y están explicadas con tus palabras, apoyándote en lo que has hecho en la práctica | 30 % |

Si en el documento aparecen una máquina o unos dominios que no son los tuyos (el *hostname*, el apellido de los dominios), esa evidencia cuenta como no superada.

### Antes de entregar, comprueba que…

- ☐ `back1` se llama `debian-garcia-back1`, tiene la IP `.11`, 512 MB y su propia huella SSH.
- ☐ `http://app.garcia.test` muestra la página de `back1`, con las cabeceras `X-Servidor` y `X-Proxy`.
- ☐ El registro de `back1` muestra la IP de tu ordenador, no la del proxy.
- ☐ `http://192.168.56.11` devuelve `403` desde tu ordenador.
- ☐ Existen las instantáneas `p2.4-proxy` y `back1-listo`.
- ☐ El archivo se llama `P2.4-Apellido-Nombre.pdf`.

## Referencias

- [Documentación de Nginx: proxy inverso](https://docs.nginx.com/nginx/admin-guide/web-server/reverse-proxy/)
- [Módulo `ngx_http_proxy_module`](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)
- [Módulo `ngx_http_realip_module`](https://nginx.org/en/docs/http/ngx_http_realip_module.html)
- [Cloudflare: ¿Qué es un proxy inverso?](https://www.cloudflare.com/es-es/learning/cdn/glossary/reverse-proxy/)
