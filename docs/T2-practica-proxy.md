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

    En los ejemplos el usuario de Debian es `ana` y el apellido `garcia`: escribe **tu** usuario y **tu** apellido en todos los comandos y ficheros.

!!! info "Dónde se escribe cada comando"
    En esta práctica trabajas con tres equipos:

    | Equipo | Nombre | IP | *Prompt* |
    |---|---|---|---|
    | Tu ordenador | El tuyo | `192.168.56.1` | `PS C:\Users\ana>` en PowerShell |
    | La principal | `debian-garcia` | `192.168.56.10` | `ana@debian-garcia:~$` |
    | back1 | `debian-garcia-back1` | `192.168.56.11` | `ana@debian-garcia-back1:~$` |

    Encima de cada bloque de comandos tienes una línea que dice dónde va: **En tu ordenador**, **En la principal (.10)** o **En back1 (.11)**. Los bloques de las dos máquinas virtuales llevan la misma marca, «Máquina virtual (por SSH)»: la línea de encima te dice cuál de las dos es, y el *prompt* te confirma que estás en la buena antes de pulsar Enter. Los bloques sin etiqueta son lo que te tiene que salir o el contenido de un fichero.

---

## 1. Qué es un proxy inverso

Un **proxy** es un intermediario: recibe tu petición, la hace él en tu lugar y te devuelve la respuesta. Hay dos tipos, y los dos hacen eso mismo. Lo que cambia es de qué lado están: junto a los clientes o junto a los servidores.

### Un proxy normal: el del colegio

En muchos centros los ordenadores del aula no salen a Internet directamente. Salen por un proxy, que decide qué páginas se pueden ver y apunta quién pide qué:

```
  PC 1 del aula  192.168.1.21 ──┐                                 ┌──►  wikipedia.org   permitida
                                │     PROXY del colegio           │     ve llegar a 80.30.1.5
  PC 2 del aula  192.168.1.22 ──┼──►  IP pública 80.30.1.5  ──────┤
                                │     filtra y apunta             │
  PC 3 del aula  192.168.1.23 ──┘     quién pide qué              └──X  juegos.com      bloqueada
```

El proxy está **junto a los clientes**. Los ordenadores del aula lo tienen configurado, saben que existe y le pueden pedir cualquier web. Wikipedia, en cambio, solo ve llegar peticiones de `80.30.1.5`: no sabe qué alumno pidió la página.

### Un proxy inverso: una tienda online

Cuando compras en una tienda grande, escribes `tienda.com` y ya está. Detrás suele haber varios servidores, cada uno con su trabajo, y delante de todos un proxy inverso:

```
                                                          ┌──►  Servidor A   10.0.0.11
                                                          │     productos
  Tú, en tu casa  ──────►  PROXY INVERSO  203.0.113.10  ──┤
  escribes                 es lo que contesta             ├──►  Servidor B   10.0.0.12
  tienda.com               en tienda.com                  │     carrito y pagos
                                                          │
                                                          └──►  Servidor C   10.0.0.13
                                                                fotos
```

Ahora el proxy está **junto a los servidores**. Tú solo conoces `tienda.com`: no sabes que hay tres servidores ni cuáles son sus IP, y no puedes hablar con ellos directamente. Para ti, el proxy inverso *es* la tienda.

Fíjate en que tú sigues siendo el cliente y la tienda sigue siendo el servidor. Lo único que cambia de un caso a otro es de qué lado se pone el intermediario.

### Lo mismo, en tu práctica

Tu máquina principal hará de proxy inverso y la máquina nueva, `back1`, tendrá la página:

```
  Tu ordenador                  debian-garcia                  debian-garcia-back1
  192.168.56.1                  192.168.56.10                  192.168.56.11

  Chrome pide       ───(1)──►   proxy inverso     ───(3)──►    aquí está
  app.garcia.test               no tiene la web,               la página
                    ◄──(5)───   solo reenvía (2)  ◄──(4)───
```

1. Tu fichero `hosts` dice que `app.garcia.test` es la `.10`, y Chrome le pide la página a la `.10`.
2. Nginx, en la `.10`, mira su configuración: lo de `app.garcia.test` lo tiene la `.11`.
3. La `.10` hace ella misma la petición a la `.11`.
4. La `.11` responde a la `.10`. Para ella, el cliente es la `.10`.
5. La `.10` devuelve esa respuesta a Chrome, que no se entera de que existe la `.11`.

Lo comprobarás en el apartado 5: el registro de `back1` dirá que quien pidió la página fue la `.10`, no tu ordenador. Y fíjate en otra cosa: Chrome no tiene ningún proxy configurado y aun así llegará a `back1`. Al proxy inverso no lo configura el cliente; lo pone quien publica la web.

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

    Hoy los contenedores (Docker) son muy habituales, y más rápidos de montar. Pero no son la única forma buena de hacerlo: también se despliega en máquinas virtuales, en servidores físicos y en la nube. Aquí el servidor de detrás es una máquina virtual porque aún no has visto contenedores; en el Tema 6 montarás el mismo escenario con Docker Compose, un contenedor de proxy y otro de `back1`. Lo que aprendes aquí es idéntico. Con máquinas virtuales tienes, además, una ventaja: ves una red con IP distintas sin la capa de red que añade Docker.

!!! info "¿Por qué clonar?"
    Podrías crear una máquina nueva e instalar Debian otra vez, pero no hace falta:

    | | Instalar Debian | Clonar `base-limpia` |
    |---|---|---|
    | Qué hay que hacer | ISO, instalador, usuario, SSH, red… | Clic derecho y unas pocas opciones |
    | Cuánto se tarda | Entre 20 y 30 minutos | Un par de minutos |
    | Cuánto ocupa | Varios GB | Unos cientos de MB |

    Un **clon enlazado** (*linked clone*) no copia el disco: comparte el de la máquina original y solo guarda lo que cambie a partir de ahí. Por eso ocupa tan poco. Se hace desde una **instantánea** porque es un punto congelado: la instantánea `base-limpia` tiene Debian, tu usuario y SSH con clave, y nada más, y ya no va a cambiar aunque sigas trabajando en la principal.

    Un clon es una copia exacta, así que hereda todo lo que hace única a una máquina: el nombre, la IP, las claves SSH y la dirección MAC de la tarjeta de red. La MAC se arregla al clonar (paso 5 del apartado 2.1). Lo demás lo cambias en el apartado 2.2, para que el clon pase a ser otra máquina.

### 2.1 Clonar en VirtualBox

Según la versión de VirtualBox, y según si lo tienes en modo básico o experto, los menús pueden verse algo distintos. Las opciones son las mismas.

1. **Apaga la máquina principal.** El clon arrancará con la misma IP, `192.168.56.10`, y no pueden estar las dos encendidas a la vez hasta que se la cambies.

    **En la principal (.10)**:

    ```sh { .vm }
    sudo poweroff
    ```

2. En VirtualBox, selecciona tu máquina, abre **Snapshots** y selecciona la instantánea **`base-limpia`**.
3. Clic derecho sobre ella y **Clone**.
4. **Name:** `debian-garcia-back1`.
5. **MAC Address Policy:** **Generate new MAC addresses for all network adapters**. Sin esto, las dos máquinas tendrían las mismas MAC y la red fallaría.
6. **Clone type:** **Linked Clone**.
7. Pulsa **Finish**.

    ![Diálogo de clonado de VirtualBox con el nombre debian-garcia-back1, MAC nuevas y clon enlazado](img/T2-proxy-clonar.png)

8. Con el clon seleccionado, en **Settings**, **System**, baja la memoria (**Base Memory**) a **512 MB**. Un servidor sin escritorio con Nginx va sobrado, y así te caben tres máquinas encendidas.

    ![Ajustes del sistema del clon con la memoria base en 512 MB](img/T2-proxy-clon-memoria.png)

### 2.2 Darle su propia identidad

Antes de seguir, comprueba en VirtualBox que la principal está apagada (*Powered Off*). Arranca **solo el clon** y espera a que termine de arrancar.

De momento el clon tiene la IP de la principal, así que te conectas igual que siempre.

**En tu ordenador**:

```sh { .pc }
ssh ana@192.168.56.10
```

No te pedirá `yes`: el clon tiene las mismas claves que la principal y tu ordenador ya las conoce. El *prompt* sale con el nombre de la principal, porque es una copia exacta:

```
ana@debian-garcia:~$
```

Si se queda esperando y acaba en `Connection timed out`, es que el clon aún no ha terminado de arrancar o que la principal sigue encendida. Espera un poco, compruébalo en VirtualBox y vuelve a probar.

Vas a cambiarle tres cosas: el nombre, la IP y las claves SSH. Todos los comandos de este apartado van **en el clon**, en esa sesión.

#### El nombre

Son los dos comandos de la práctica 1.1.

**En back1 (todavía con la IP .10)**:

```sh { .vm }
sudo hostnamectl set-hostname debian-garcia-back1
sudo sed -i 's/^127\.0\.1\.1.*/127.0.1.1\tdebian-garcia-back1/' /etc/hosts
```

El primer `sudo` te pedirá la contraseña de `ana`. Al escribirla no se ve nada en pantalla; es normal.

El segundo comando avisará `sudo: unable to resolve host debian-garcia-back1`. La máquina ya tiene el nombre nuevo, pero `/etc/hosts` todavía no: eso es justo lo que arregla ese comando, y el aviso no volverá a salir.

El *prompt* seguirá diciendo `debian-garcia` hasta que vuelvas a entrar. Para comprobar el nombre ahora mismo:

```sh { .vm }
hostnamectl | head -1
```

```
 Static hostname: debian-garcia-back1
```

Antes de esa línea pueden salir dos avisos `Failed to query product UUID: Access denied` y `Failed to query hardware serial: Access denied`. Salen porque lo ejecutas sin `sudo` y no tienen importancia: lo que cuenta es la línea `Static hostname`.

#### La IP

```sh { .vm }
sudo nano /etc/network/interfaces
```

El fichero tiene dos interfaces. `enp0s3` es la de NAT, la que sale a Internet: no la toques. `enp0s8` es la Host-only, la que configuraste en la práctica 1.1, y en su línea `address` está la IP. Cambia **solo** esa línea, de `192.168.56.10/24` a `192.168.56.11/24`:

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

Puede que tu fichero tenga alguna línea más (por ejemplo, una de IPv6 debajo de `enp0s3`): déjalas como están. Guarda con **Ctrl+O** y **Enter** y sal con **Ctrl+X**.

La IP nueva no se aplica hasta que reinicies, así que tu sesión SSH sigue viva.

#### Las claves de host SSH

El clon tiene las mismas claves que la principal, así que las dos máquinas tendrían la misma huella y no podrías distinguirlas. Borra las claves y genera unas nuevas:

```sh { .vm }
sudo rm /etc/ssh/ssh_host_*
sudo dpkg-reconfigure openssh-server
```

Mientras se ejecuta puede aparecer una pantalla azul, **Configuring openssh-server**, que avisa de que hay una versión nueva de `/etc/ssh/sshd_config` y de que la tuya está modificada. Lo está: la cambiaste en la práctica 1.1 para endurecer SSH. Deja la opción que ya viene marcada, **keep the local version currently installed**, y pulsa **Enter**. La otra opción sustituiría tu configuración por la de fábrica y podrías quedarte sin poder entrar.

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

Son tres claves nuevas, ya con el nombre nuevo. La última línea no es un error: en tu máquina, SSH no arranca por *socket*. **Apunta la huella de la clave `ED25519`** (lo que va detrás de `SHA256:`), porque la vas a comparar en cuanto te conectes.

Reinicia el clon. La sesión SSH se cortará, porque al volver la máquina ya tendrá la `.11`:

```sh { .vm }
sudo reboot
```

### 2.3 Conectarte a las dos

Arranca también la principal desde VirtualBox. Ahora tienes dos servidores, y vas a tener una sesión SSH abierta en cada uno. Abre dos pestañas de PowerShell (o de Terminal), una para cada máquina.

**En tu ordenador, primera pestaña**, la principal:

```sh { .pc }
ssh ana@192.168.56.10
```

El *prompt* tiene que ser `ana@debian-garcia:~$`.

**En tu ordenador, segunda pestaña**, `back1`:

```sh { .pc }
ssh ana@192.168.56.11
```

Es la primera vez que entras en la `.11`, así que SSH te enseña su huella y te pregunta:

```
The authenticity of host '192.168.56.11 (192.168.56.11)' can't be established.
ED25519 key fingerprint is SHA256:0LH4c6ncgLOppX80jLOw2xNsSHPSxsuGTHCb11GSQgM.
This key is not known by any other names.
Are you sure you want to continue connecting (yes/no/[fingerprint])?
```

Compárala con la que apuntaste al regenerar las claves. Si es la misma, escribe `yes`. Es la misma comprobación que hiciste en la práctica 1.1, y por eso has regenerado las claves: ahora cada máquina tiene su propia huella. El *prompt* ya sale con el nombre nuevo:

```
ana@debian-garcia-back1:~$
```

!!! tip "Dos pestañas"
    No mezcles las pestañas: antes de ejecutar algo, mira el *prompt*. Si te equivocas de máquina, lo normal es que el comando funcione igual y no te des cuenta hasta mucho después.

## 3. Configurar el servidor de detrás

Este apartado va entero en `back1`. La principal todavía no hace falta.

**En back1 (.11)**, instala Nginx:

```sh { .vm }
sudo apt update
sudo apt install nginx
```

`apt install` te preguntará si quieres continuar (`[Y/n]`): pulsa **Enter**.

Ahora crea una página que diga quién es:

```sh { .vm }
sudo nano /var/www/html/index.html
```

El fichero es nuevo y estará vacío; si tuviera algo, bórralo con **Ctrl+K** varias veces. Pega esto:

```html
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

El sitio por defecto de Nginx sirve `index.html` antes que su propia página de bienvenida, así que no hace falta tocar la configuración.

**En tu ordenador**, entra con el navegador en `http://192.168.56.11`:

![Página verde de back1 en el navegador, en http://192.168.56.11](img/T2-proxy-back1.png)

## 4. Configurar el proxy inverso

Pasas a la **principal**: usa su pestaña y comprueba que el *prompt* es `ana@debian-garcia:~$`.

**En la principal (.10)**, crea un sitio nuevo:

```sh { .vm }
sudo nano /etc/nginx/sites-available/app.garcia.test
```

```nginx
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

Tiene dos partes.

**El bloque `server` dice cuándo se aplica.** Es como los sitios de la práctica 2.1:

| Línea | Qué hace |
|---|---|
| `listen 80;` y `listen [::]:80;` | Atiende las peticiones HTTP que llegan al puerto 80, por IPv4 y por IPv6 |
| `server_name app.garcia.test;` | Solo las que piden ese nombre |
| `access_log` y `error_log` | Este sitio tiene sus propios registros, separados de los de `web1` y `web2` |

**El bloque `location /` dice qué hacer.** `proxy_pass http://192.168.56.11;` es la línea que convierte este sitio en un proxy inverso: cada petición que llegue se reenvía a `back1`. No hay `root` porque este sitio no sirve ningún fichero, solo hace de intermediario.

Las cuatro líneas `proxy_set_header` añaden cabeceras a la petición que la `.10` le hace a `back1`. Sin ellas, `back1` solo sabría que le ha llegado una petición desde la `.10`. Con ellas, se entera de cómo era la petición original. En esta práctica, cuando tu ordenador pida la página, valdrán esto:

| Cabecera | Qué le cuenta a `back1` | Valor en esta práctica | Sin ella |
|---|---|---|---|
| `Host` | El nombre que pidió el cliente | `app.garcia.test` | `back1` recibiría `Host: 192.168.56.11` |
| `X-Real-IP` | La IP del cliente real | `192.168.56.1` | `back1` solo conocería la IP de la principal |
| `X-Forwarded-For` | Las IP por las que ha pasado la petición, por si hay varios proxys | `192.168.56.1` | Igual que la anterior |
| `X-Forwarded-Proto` | Si el cliente llegó por `http` o por `https` | `http` | `back1` no sabría si el cliente usó HTTPS |

El recorrido de una petición queda así:

1. Tu ordenador pide `http://app.garcia.test` a la `.10`.
2. Nginx, en la `.10`, ve que el nombre es `app.garcia.test` y aplica este sitio.
3. Hace la misma petición a `http://192.168.56.11`, con las cuatro cabeceras.
4. Recibe la respuesta de `back1` y se la devuelve a tu ordenador.

### Activarlo

Igual que en la práctica 2.1: un enlace en `sites-enabled`, comprobar y recargar.

**En la principal (.10)**:

```sh { .vm }
sudo ln -s /etc/nginx/sites-available/app.garcia.test /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

```
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

Si `nginx -t` da un error, te dice el fichero y la línea: corrígelo y repite el segundo comando. Con `&&`, la recarga solo se hace si la comprobación sale bien.

### El nombre, en tu ordenador

Añade `app.garcia.test` a tu fichero `hosts`, **apuntando a la `.10`**, que es el proxy. No a la `.11`: esa es la gracia. Tu ordenador solo hablará con la `.10`, y la `.10` irá a buscar la página a `back1`.

La línea ya existe desde la práctica 2.1; solo tienes que añadir el nombre nuevo al final.

=== "Windows"

    Pulsa **Win + X** y elige **Terminal (Administrador)** (o **Windows PowerShell (Administrador)**). En esa ventana:

    ```powershell { .pc }
    notepad C:\Windows\System32\drivers\etc\hosts
    ```

    La línea tiene que quedar así:

    ```
    192.168.56.10    web1.garcia.test    web2.garcia.test    app.garcia.test
    ```

    Guarda con **Ctrl+S** y cierra el Bloc de notas. Si al guardar te dice que no tienes permiso, es que no lo abriste desde una terminal de administrador.

=== "Linux / macOS"

    ```sh { .pc }
    sudo nano /etc/hosts
    ```

    La línea tiene que quedar así:

    ```
    192.168.56.10    web1.garcia.test    web2.garcia.test    app.garcia.test
    ```

**En tu ordenador**, entra en `http://app.garcia.test`. Verás la página de `back1`, aunque tu ordenador solo ha hablado con la `.10`:

![La página de back1 en el navegador, pedida como http://app.garcia.test](img/T2-proxy-app.png)

!!! tip "Si ves la página por defecto de Nginx"
    Justo después de un `reload`, la primera petición puede atenderla todavía la configuración anterior. Recarga otra vez.

## 5. Seguir la petición

Este apartado tiene tres partes. Primero miras qué apunta cada máquina en su registro. Después haces todos los cambios, agrupados por máquina, con una sola recarga en cada una. Al final compruebas el resultado.

### 5.1 Qué ve cada máquina

**En tu ordenador**, haz una petición:

=== "Windows (PowerShell)"

    ```powershell { .pc }
    curl.exe -s -o NUL http://app.garcia.test
    ```

=== "Linux / macOS"

    ```sh { .pc }
    curl -s -o /dev/null http://app.garcia.test
    ```

Ahora mira la última línea del registro de cada máquina, cada una en su pestaña.

**En la principal (.10)**:

```sh { .vm }
sudo tail -n 1 /var/log/nginx/app.access.log
```

```
192.168.56.1 - - [15/Nov/2026:19:39:51 +0100] "GET / HTTP/1.1" 200 268 "-" "curl/8.12.1"
```

**En back1 (.11)** (si es el primer `sudo` de la sesión, te pedirá la contraseña):

```sh { .vm }
sudo tail -n 1 /var/log/nginx/access.log
```

```
192.168.56.10 - - [15/Nov/2026:19:39:51 +0100] "GET / HTTP/1.0" 200 268 "-" "curl/8.12.1"
```

Las dos líneas tienen la misma hora porque son la misma petición, vista desde cada lado:

| Máquina | Quién le ha pedido la página | Versión de HTTP |
|---|---|---|
| La principal | `192.168.56.1`, tu ordenador | `HTTP/1.1` |
| back1 | `192.168.56.10`, el proxy | `HTTP/1.0` |

Para `back1`, el cliente es el proxy. Si tuviera que saber quién es el usuario de verdad (para sus estadísticas, para bloquear una IP, para saber desde dónde se conecta la gente), no podría.

La versión también cambia: tu ordenador habla con el proxy en `HTTP/1.1`, pero el proxy habla con `back1` en `HTTP/1.0`, que es lo que usa Nginx por defecto para reenviar. Te servirá más adelante para distinguir qué peticiones han pasado por el proxy.

### 5.2 Por qué se toca back1

El proxy ya le manda a `back1` la IP de tu ordenador: es la cabecera `X-Real-IP` del apartado 4. Pero `back1` no le hace caso y sigue apuntando la IP de quien se conecta, que es la `.10`.

Piénsalo como una carta. La IP de la conexión es el remite del sobre, y ese siempre será el proxy, porque es quien se conecta de verdad. La cabecera es una nota dentro del sobre: «esto me lo ha pedido `192.168.56.1`». Leer la nota, y decidir si se la cree, solo lo puede hacer quien recibe la carta.

| Máquina | Qué hace con la IP del cliente |
|---|---|
| La principal (.10) | La manda en la cabecera `X-Real-IP`. Ya lo hace desde el apartado 4 |
| back1 (.11) | Decide si lee esa cabecera y de quién se la cree. Es lo que vas a configurar |

### 5.3 Los cambios en back1

En `back1` vas a añadir tres líneas al sitio por defecto, todas de una vez:

- `real_ip_header X-Real-IP;`: «la IP del cliente es la que diga la cabecera `X-Real-IP`».
- `set_real_ip_from 192.168.56.10;`: «pero créetela solo si la petición viene de la `.10`». Es imprescindible: si `back1` creyera la cabecera venga de quien venga, cualquiera podría mandar `X-Real-IP: 1.2.3.4` y hacerse pasar por otra IP. Lo probarás en el apartado 5.5.
- `add_header X-Servidor $hostname;`: añade a cada respuesta una cabecera con el nombre de la máquina (`$hostname`), como una firma.

**En back1 (.11)**:

```sh { .vm }
sudo nano /etc/nginx/sites-available/default
```

El fichero tiene muchos comentarios. Las dos primeras líneas van dentro del bloque `server`, justo debajo de `server_name _;`. La tercera va dentro de `location /`, debajo de `try_files`. Tiene que quedar así:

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

A Nginx le da igual la sangría, pero con cuatro espacios se ve mejor dentro de qué bloque está cada línea. Guarda, comprueba y recarga:

```sh { .vm }
sudo nginx -t && sudo systemctl reload nginx
```

### 5.4 El cambio en la principal

La principal también firmará sus respuestas, con su propio nombre.

**En la principal (.10)**:

```sh { .vm }
sudo nano /etc/nginx/sites-available/app.garcia.test
```

Añade una línea al final del bloque `location /`, debajo de `proxy_set_header X-Forwarded-Proto`:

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

```sh { .vm }
sudo nginx -t && sudo systemctl reload nginx
```

### 5.5 Comprobarlo

#### La IP real

**En tu ordenador**, repite la petición del apartado 5.1:

=== "Windows (PowerShell)"

    ```powershell { .pc }
    curl.exe -s -o NUL http://app.garcia.test
    ```

=== "Linux / macOS"

    ```sh { .pc }
    curl -s -o /dev/null http://app.garcia.test
    ```

**En back1 (.11)**:

```sh { .vm }
sudo tail -n 1 /var/log/nginx/access.log
```

```
192.168.56.1 - - [15/Nov/2026:19:40:05 +0100] "GET / HTTP/1.0" 200 268 "-" "curl/8.12.1"
```

Compárala con la de antes:

| | IP apuntada | Versión de HTTP |
|---|---|---|
| Antes (apartado 5.1) | `192.168.56.10`, el proxy | `HTTP/1.0` |
| Ahora | `192.168.56.1`, tu ordenador | `HTTP/1.0` |

Solo ha cambiado la IP. La petición sigue llegando por el proxy (por eso sigue siendo `HTTP/1.0`), pero `back1` ya apunta al cliente real.

#### Una IP falsa

Ahora haz de tramposo: pide la página **directamente a `back1`**, saltándote el proxy, y mándale tú una cabecera `X-Real-IP` inventada.

**En tu ordenador**:

=== "Windows (PowerShell)"

    ```powershell { .pc }
    curl.exe -s -o NUL -H "X-Real-IP: 1.2.3.4" http://192.168.56.11
    ```

=== "Linux / macOS"

    ```sh { .pc }
    curl -s -o /dev/null -H "X-Real-IP: 1.2.3.4" http://192.168.56.11
    ```

`-H` añade una cabecera a la petición.

**En back1 (.11)**:

```sh { .vm }
sudo tail -n 1 /var/log/nginx/access.log
```

```
192.168.56.1 - - [15/Nov/2026:19:40:09 +0100] "GET / HTTP/1.1" 200 268 "-" "curl/8.12.1"
```

`back1` apunta `192.168.56.1` y no `1.2.3.4`: la cabecera venía de tu ordenador, no de la `.10`, y `set_real_ip_from` hace que no se la crea. Fíjate también en el `HTTP/1.1`: esta petición no ha pasado por el proxy, que habría hablado en `HTTP/1.0`.

#### Las firmas

**En tu ordenador**, pide solo las cabeceras de la respuesta:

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

La respuesta lleva las dos firmas: `X-Servidor` dice que ha salido de `back1` y `X-Proxy` que ha pasado por la principal. La hora de `Date` va en GMT, una hora menos que la de los registros.

## 6. Cuando el de detrás falla: 502

**En back1 (.11)**, para Nginx:

```sh { .vm }
sudo systemctl stop nginx
```

**En tu ordenador**, recarga `http://app.garcia.test`. El proxy responde **`502 Bad Gateway`**:

![Error 502 Bad Gateway en http://app.garcia.test, con nginx debajo](img/T2-proxy-502.png)

Esa página de error la genera el proxy, no `back1`, que está parado. El proxy funciona, pero no consigue respuesta del servidor de detrás. Mira por qué en su registro de errores.

**En la principal (.10)**:

```sh { .vm }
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

Vuelve a arrancar Nginx.

**En back1 (.11)**:

```sh { .vm }
sudo systemctl start nginx
```

**En tu ordenador**, recarga `http://app.garcia.test`: vuelve la página de `back1`.

!!! info "Lo verás mucho"
    En el Tema 3 pondrás Nginx delante de servidores de aplicaciones. Cuando una aplicación se cae, lo que ve el usuario es este `502`, y lo primero que hay que mirar es el registro de errores del proxy.

## 7. Que nadie se salte el proxy

Lo vas a hacer en tres pasos: ver el problema, entender por qué la solución de la práctica 2.3 no sirve aquí, y aplicar la que sí funciona.

### 7.1 El problema

**En tu ordenador**, entra con el navegador en `http://192.168.56.11`. Sale la página de `back1`, igual que en el apartado 3: cualquiera que llegue a su IP se salta el proxy. Un servidor de detrás debería aceptar **solo** al proxy.

### 7.2 Por qué allow y deny no sirven aquí

Lo primero que se te ocurrirá es lo de la práctica 2.3: `allow 192.168.56.10;` y `deny all;`. No lo hagas; te explico por qué no funciona.

`allow` y `deny` miran la IP que Nginx tiene apuntada como cliente. Y en el apartado 5 le has dicho a `back1` que, cuando la petición venga del proxy, el cliente es el que diga `X-Real-IP`:

| | IP del cliente para `back1` |
|---|---|
| Sin `real_ip_header` | `192.168.56.10`, el proxy |
| Con `real_ip_header` | `192.168.56.1`, tu ordenador |

Así que con `allow 192.168.56.10; deny all;` pasaría esto:

| Petición | IP del cliente para `back1` | Resultado |
|---|---|---|
| Por el proxy (`app.garcia.test`) | `192.168.56.1` | `403`: no es la `.10` |
| Directa (`192.168.56.11`) | `192.168.56.1` | `403`: no es la `.10` |

Las dos rechazadas, también la buena. Cuando le dices a Nginx «créete la IP que te manda el proxy», se la cree para todo. Para saber quién llama de verdad hay que mirar otra variable.

### 7.3 La solución

Nginx guarda las dos IP en dos variables:

| Variable | Qué contiene | Por el proxy | Directa |
|---|---|---|---|
| `$remote_addr` | La IP del cliente, ya corregida con `X-Real-IP`. Es la que miran `allow` y `deny` | `192.168.56.1` | `192.168.56.1` |
| `$realip_remote_addr` | Quien se conecta de verdad, el remite del sobre | `192.168.56.10` | `192.168.56.1` |

La que distingue las dos peticiones es `$realip_remote_addr`. La regla es: si quien se conecta no es la `.10`, responde `403`.

**En back1 (.11)**:

```sh { .vm }
sudo nano /etc/nginx/sites-available/default
```

Añade el bloque `if` dentro del bloque `server`, debajo de las dos líneas de la IP real y fuera de `location /`, con cuatro espacios de sangría:

```nginx hl_lines="6 7 8"
    server_name _;

    set_real_ip_from 192.168.56.10;
    real_ip_header   X-Real-IP;

    if ($realip_remote_addr != 192.168.56.10) {
        return 403;
    }

    location / {
```

Si la conexión no viene del proxy, `back1` responde `403` sin mirar nada más. Guarda, comprueba y recarga:

```sh { .vm }
sudo nginx -t && sudo systemctl reload nginx
```

**En tu ordenador**, prueba las dos rutas:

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

Con `-s` curl no enseña la barra de progreso, con `-o NUL` (`-o /dev/null` en Linux y macOS) tira la página, y con `-w "%{http_code}\n"` escribe solo el código de la respuesta. Así ves una línea por petición:

| Petición | Resultado |
|---|---|
| Directa (`192.168.56.11`) | `403` |
| Por el proxy (`app.garcia.test`) | `200` |

**En back1 (.11)**, mira las dos últimas líneas del registro:

```sh { .vm }
sudo tail -n 2 /var/log/nginx/access.log
```

```
192.168.56.1 - - [15/Nov/2026:19:40:32 +0100] "GET / HTTP/1.1" 403 146 "-" "curl/8.12.1"
192.168.56.1 - - [15/Nov/2026:19:40:32 +0100] "GET / HTTP/1.0" 200 268 "-" "curl/8.12.1"
```

Las dos muestran la IP real. La primera llegó directa (`HTTP/1.1`) y fue rechazada; la segunda llegó por el proxy (`HTTP/1.0`) y se sirvió.

La configuración completa del sitio por defecto de `back1` queda así, sin los comentarios:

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

Apaga las dos máquinas: primero `back1` y después la principal. Es el mismo comando del apartado 2.1.

**En back1 (.11)**:

```sh { .vm }
sudo poweroff
```

**En la principal (.10)**:

```sh { .vm }
sudo poweroff
```

En VirtualBox, con las dos apagadas:

1. Selecciona la principal, abre **Snapshots**, pulsa **Take** y llama a la instantánea `p2.4-proxy`.
2. Selecciona `debian-garcia-back1` y haz lo mismo, con el nombre `back1-listo`.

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
| 3 | La configuración del proxy | La principal | `cat /etc/nginx/sites-available/app.tuapellido.test` |
| 4 | La configuración de `back1` (IP real, cabecera y restricción al proxy) | back1 | `grep -v '^\s*#' /etc/nginx/sites-available/default` |
| 5 | La respuesta pasa por las dos máquinas | Tu ordenador | `curl.exe -I http://app.tuapellido.test` |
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

- ☐ `back1` se llama `debian-tuapellido-back1`, tiene la IP `.11`, 512 MB y su propia huella SSH.
- ☐ `http://app.tuapellido.test` muestra la página de `back1`, con las cabeceras `X-Servidor` y `X-Proxy`.
- ☐ El registro de `back1` muestra la IP de tu ordenador, no la del proxy.
- ☐ `http://192.168.56.11` devuelve `403` desde tu ordenador.
- ☐ Existen las instantáneas `p2.4-proxy` y `back1-listo`.
- ☐ El archivo se llama `P2.4-Apellido-Nombre.pdf`.

## Referencias

- [Documentación de Nginx: proxy inverso](https://docs.nginx.com/nginx/admin-guide/web-server/reverse-proxy/)
- [Módulo `ngx_http_proxy_module`](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)
- [Módulo `ngx_http_realip_module`](https://nginx.org/en/docs/http/ngx_http_realip_module.html)
- [Cloudflare: ¿Qué es un proxy inverso?](https://www.cloudflare.com/es-es/learning/cdn/glossary/reverse-proxy/)
