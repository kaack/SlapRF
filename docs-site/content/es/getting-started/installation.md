---
title: Instalación
weight: 2
---

Descarga la compilación nativa más reciente de SlapRF para tu sistema operativo en la página de [Descargas](../../downloads/). Cada compilación es autónoma y no requiere entornos de ejecución externos ni servidores de base de datos.

> [!NOTE]
> La vista previa en línea en `https://slaprf.app` ejecuta una pista simulada para explorar la interfaz. Como los navegadores web limitan el audio y las pestañas en segundo plano, instala la aplicación nativa de Android, la aplicación para iOS/iPadOS o el binario de escritorio para cronometrar vuelos reales.

## Plataformas verificadas

| Plataforma | BLE | Wi-Fi | USB | Flasheador | LAN | Descarga y notas |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| Android (`ARM64`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | [slaprf-android-arm64.apk](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-android-arm64.apk)<br/>Usa un cable de datos USB-C OTG para el Hub USB y el Flasheador integrado. |
| iOS / iPadOS (`ARM64`) | {{< yes >}} | {{< yes >}} | {{< no >}} | {{< no >}} | {{< yes >}} | [slaprf-ios-arm64.ipa](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-ios-arm64.ipa)<br/>iOS y iPadOS `16.0+` (instalación gratuita mediante Sideloadly, SideStore o Xcode). |
| Windows 11 (`x86_64`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | [slaprf-windows-amd64.exe](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-windows-amd64.exe)<br/>Ejecutable portátil en un solo archivo, sin instalador. |
| macOS | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | [slaprf-macos-arm64](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-macos-arm64) · [slaprf-macos-amd64](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-macos-amd64)<br/>Compilaciones nativas para Apple Silicon (`arm64`) e Intel (`amd64`). |
| Linux (`x86_64`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | [slaprf-linux-amd64](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-linux-amd64)<br/>Binario único para Ubuntu, Debian, Fedora y Arch. |
| Raspberry Pi 4 (`ARM64`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | [slaprf-linux-arm64](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-linux-arm64)<br/>Raspberry Pi OS de `64-bit`; usa Wi-Fi de `5 GHz` o Ethernet con Hub Bluetooth. |

<div class="doc-status-legend not-prose" aria-label="Leyenda de compatibilidad por plataforma">
  <span class="doc-status-legend-item">{{< yes >}} <span>Verificado en hardware físico</span></span>
  <span class="doc-status-legend-item">{{< no >}} <span>No compatible</span></span>
</div>

## Configuración por plataforma

{{< tabs >}}
  {{< tab name="Android" >}}
  ### Android

  1. Abre [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest) en tu teléfono o tableta y descarga `slaprf-android-arm64.apk`.
  2. Toca el archivo `.apk` descargado para instalarlo y autoriza la instalación desde tu navegador o gestor de archivos si el sistema lo solicita.
  3. Abre **SlapRF**. La aplicación ejecuta localmente el motor de cronometraje en Go con almacenamiento sin conexión, anuncios de voz, Bluetooth LE y serie por USB OTG.

  > [!TIP]
  > Puedes flashear timers de portal `ESP32-C5` directamente desde tu teléfono o tableta Android mediante la pantalla **Flasheador** integrada en la aplicación SlapRF con un cable de datos USB-C.
  {{< /tab >}}
  {{< tab name="iOS / iPadOS" >}}
  ### iOS y iPadOS (Instalación gratuita por Sideload)

  SlapRF distribuye `slaprf-ios-arm64.ipa` para iPhone y iPad con iOS o iPadOS `16.0` o superior. Puedes instalarlo con un Apple ID gratuito (no requiere cuenta de desarrollador de pago).

  #### Opción A: Sideloadly (Recomendada en Windows y macOS)
  1. Instala [Sideloadly](https://sideloadly.io/) en tu PC con Windows o Mac, conecta tu iPhone o iPad por USB una vez y toca **Confiar en esta computadora**.
  2. Descarga `slaprf-ios-arm64.ipa` desde [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest) (o haz clic en **Instalar con Sideloadly** en **Ajustes -> Origen de datos** en `https://slaprf.app`), introduce tu Apple ID en Sideloadly y haz clic en **Start**.
  3. En tu iPhone o iPad, activa **Ajustes -> Privacidad y seguridad -> Modo de desarrollador** (aparece al final bajo **Seguridad** tras la primera instalación), reinicia cuando se indique, abre **Ajustes -> General -> Administración de VPN y dispositivos**, selecciona el perfil de tu Apple ID y toca **Confiar**.
  4. Deja Sideloadly en segundo plano en tu computadora con la renovación automática por Wi-Fi activada para que la firma gratuita de 7 días se renueve automáticamente en tu red Wi-Fi doméstica sin conectar cables.

  #### Opción B: SideStore o AltStore (Actualizaciones en el dispositivo)
  Añade la URL de origen de SlapRF en SideStore o AltStore para instalar y actualizar en un toque:
  ```text
  https://slaprf.app/altstore-source.json
  ```

  #### Hardware compatible en iPhone y iPad
  - **Hub Bluetooth de SlapRF**: Abre **Red**, selecciona **SlapRF (Bluetooth)**, toca **Conectar** y permite el acceso a Bluetooth cuando se solicite.
  - **Hub Wi-Fi de SlapRF**: Conéctate al punto de acceso Wi-Fi del Hub o al mismo router de `2.4 GHz`, abre **Red**, selecciona **SlapRF (Wi-Fi)** y toca **Conectar** o **Descubrir**.
  - **Hub Ethernet PoE de SlapRF**: Conecta tu iPhone o iPad a la misma red local, selecciona **SlapRF (Network)** y toca **Conectar**.
  - **Serie USB-C directo**: iOS no expone controladores serie USB genéricos, por lo que los enlaces con Hub USB y el flasheo de firmware por USB no aparecen en iOS. Flashea las placas una vez desde Chrome, Edge, Opera o Android antes de conectarlas en iOS.
  {{< /tab >}}
  {{< tab name="Windows" >}}
  ### Windows

  1. Descarga `slaprf-windows-amd64.exe` desde [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest).
  2. Mueve el ejecutable a una carpeta dedicada, desbloquea la marca de descarga e inícialo en PowerShell (o muévelo y haz doble clic en el Explorador de archivos):
     ```powershell
     New-Item -ItemType Directory -Force -Path "$HOME\SlapRF" | Out-Null
     Move-Item -Force "$HOME\Downloads\slaprf-windows-amd64.exe" "$HOME\SlapRF\slaprf.exe"
     Unblock-File "$HOME\SlapRF\slaprf.exe"
     Set-Location "$HOME\SlapRF"
     .\slaprf.exe
     ```
  3. SlapRF crea `slaprf.db` en esa carpeta, inicia en `http://127.0.0.1:8090` y abre automáticamente tu navegador predeterminado.
  {{< /tab >}}
  {{< tab name="macOS" >}}
  ### macOS

  1. Descarga `slaprf-macos-arm64` (Apple Silicon) o `slaprf-macos-amd64` (Intel) desde [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest).
  2. Mueve el binario a una carpeta dedicada, elimina el atributo de cuarentena de macOS y ejecútalo:
     ```bash
     mkdir -p ~/SlapRF && mv ~/Downloads/slaprf-macos-* ~/SlapRF/slaprf
     cd ~/SlapRF
     xattr -d com.apple.quarantine ./slaprf 2>/dev/null || true
     chmod +x ./slaprf
     ./slaprf
     ```
  3. SlapRF inicia en `http://127.0.0.1:8090` y abre tu navegador. Al conectar un Hub Bluetooth de SlapRF por primera vez, autoriza el acceso a Bluetooth para tu aplicación de terminal si macOS lo solicita. Usa Chrome, Edge u Opera para flashear firmware por USB en **Flasheador**.
  {{< /tab >}}
  {{< tab name="Linux" >}}
  ### Linux (Escritorio `x86_64`)

  1. Descarga `slaprf-linux-amd64` desde [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest).
  2. Mueve el binario a una carpeta dedicada, márcalo como ejecutable e inícialo:
     ```bash
     mkdir -p ~/SlapRF && mv ~/Downloads/slaprf-linux-amd64 ~/SlapRF/slaprf
     cd ~/SlapRF
     chmod +x ./slaprf
     ./slaprf
     ```
     SlapRF inicia en `http://127.0.0.1:8090` y abre tu navegador predeterminado.
  3. Para timers por USB Serie (`/dev/ttyACM*`), añade tu usuario al grupo `dialout` (Ubuntu/Debian) o `uucp` (Arch) y cierra e inicia sesión una vez:
     ```bash
     sudo usermod -aG dialout $USER
     ```
     Para otorgar acceso inmediato a placas `ESP32-C5` (`303a:1001`) sin cerrar sesión, añade una regla `udev` ordenada antes de `73-seat-late.rules`:
     ```bash
     echo 'SUBSYSTEM=="tty", ENV{ID_VENDOR_ID}=="303a", ENV{ID_MODEL_ID}=="1001", MODE="0660", GROUP="dialout", TAG+="uaccess"' | sudo tee /etc/udev/rules.d/70-slaprf-esp32c5.rules
     sudo udevadm control --reload-rules && sudo udevadm trigger --subsystem-match=tty
     ```
  4. En modo Hub Bluetooth, SlapRF enciende BlueZ automáticamente y selecciona el primer adaptador activo. Si tu PC tiene varios controladores Bluetooth, define `SLAPRF_BLE_ADAPTER=hci1` para elegir un adaptador específico.
  {{< /tab >}}
  {{< tab name="Raspberry Pi" >}}
  ### Raspberry Pi (`ARM64`)

  > [!NOTE]
  > Probado en **Raspberry Pi 4 Model B** con **Raspberry Pi OS de 64-bit**. Raspberry Pi OS de 32-bit no es compatible.

  1. Conecta la Raspberry Pi a **Wi-Fi de `5 GHz` o Ethernet por cable** y descarga `slaprf-linux-arm64` desde [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest) en la Pi:
     ```bash
     mkdir -p ~/SlapRF && cd ~/SlapRF
     curl -fLO https://github.com/kaack/SlapRF/releases/latest/download/slaprf-linux-arm64
     chmod +x ./slaprf-linux-arm64
     ./slaprf-linux-arm64
     ```
  2. Al ejecutarse sin monitor por SSH o `systemd`, SlapRF activa automáticamente el modo LAN e imprime su URL de acceso web, por ejemplo `http://raspberrypi.local:8090`.
  3. Para el modo Hub USB, Raspberry Pi OS incluye tu usuario en el grupo `dialout` por defecto, por lo que `/dev/ttyACM0` funciona de inmediato sin reglas adicionales.

  > [!IMPORTANT]
  > **Requisitos de Raspberry Pi 4 con Hub Bluetooth:**
  > - **Usa Wi-Fi de `5 GHz` o Ethernet en la Pi.** La Raspberry Pi 4 comparte una sola radio y antena en PCB entre Wi-Fi de `2.4 GHz` y Bluetooth, por lo que el Wi-Fi de `2.4 GHz` interfiere con los Hubs Bluetooth.
  > - **Mantén entre `30 cm` y `1 m` entre la Pi y el Hub.** Colocar la antena del Hub pegada a la placa Raspberry Pi satura su receptor y bloquea las conexiones Bluetooth.
  > - **Usa una fuente dedicada USB-C de `5 V / 3 A` para la Pi.** No alimentes la Pi y los timers de portal desde el mismo concentrador USB.
  {{< /tab >}}
{{< /tabs >}}

## Acceso compartido en red local Wi-Fi (LAN)

Por defecto, el binario de escritorio escucha en `127.0.0.1:8090` para uso local en ese equipo. Para alojar SlapRF en un portátil en pista o en una Raspberry Pi sin monitor y permitir que pilotos y espectadores consulten la clasificación en vivo por Wi-Fi, pasa la opción `-lan`:

{{< tabs >}}
  {{< tab name="Windows" >}}
  ```powershell
  .\slaprf.exe -lan
  ```
  {{< /tab >}}
  {{< tab name="macOS / Linux" >}}
  ```bash
  ./slaprf -lan
  ```
  {{< /tab >}}
{{< /tabs >}}

SlapRF escucha en `0.0.0.0:8090` e imprime su URL de red local (por ejemplo `http://192.168.1.42:8090`). Abre **Ajustes -> Autenticación** en la interfaz para configurar un usuario y contraseña de autenticación básica HTTP e impedir que los espectadores modifiquen los ajustes de la carrera (consulta [Activar la autenticación](/docs/es/journeys/authentication/)). Si pierdes el acceso, inicia el binario una vez con `-no-auth` para borrar las credenciales guardadas.

## Opciones de línea de comandos (CLI)

| Opción | Valor por defecto | Descripción |
| :--- | :--- | :--- |
| `-addr` | `127.0.0.1:8090` | Dirección IP y puerto de escucha HTTP. |
| `-lan` | `false` | Escucha en `0.0.0.0:8090` para acceso LAN por Wi-Fi (implica `-no-browser`). |
| `-db` | `slaprf.db` | Ruta al archivo de base de datos donde se guardan pilotos, sesiones y carreras. |
| `-no-browser` | `false` | No abre una ventana del navegador automáticamente al iniciar. |
| `-no-auth` | `false` | Borra las credenciales de autenticación básica HTTP al iniciar. |
| `-version` | `false` | Imprime la versión compilada y termina. |
