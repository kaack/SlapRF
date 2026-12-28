---
title: Solución de problemas
description: "Diagnóstico rápido y soluciones para flasheo de firmware por USB, enlaces inalámbricos de Spokes en 2.4 GHz, baterías externas y detección de cruces de portal en 5.8 GHz."
weight: 3
---

Diagnóstico rápido y soluciones para flasheo por USB, conectividad inalámbrica, fuentes de alimentación y detección de portales.

{{< board-selector >}}

## USB y flasheo

### No aparece el puerto USB

Si tu placa `ESP32-C5` no aparece en el selector de puertos serie del navegador:

1. Cambia a un cable USB-C con líneas de datos verificadas. Muchos cables incluidos sirven solo para carga.
2. Conecta la placa directamente a tu teléfono Android con la aplicación SlapRF o a un puerto USB del ordenador en lugar de usar un concentrador sin alimentación. Si flasheas desde un navegador web de escritorio, usa Chrome, Edge u Opera.
3. En Linux, confirma que tu usuario pertenece al grupo `dialout` o `uucp` para poder abrir `/dev/ttyACM0`.
4. Si una placa no responde, mantén pulsado el pequeño botón `BOOT` (`B`) mientras conectas el cable USB-C, suelta `BOOT` y haz clic en **Flashear por USB**:

{{< board-only id="xiao_c5" >}}
{{< themed-image light="/images/xiao-c5-boot.jpg" dark="/images/xiao-c5-boot-dark.jpg" alt="Ubicación del botón BOOT en Seeed Studio XIAO ESP32-C5" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{< themed-image light="/images/c5-zero-boot.jpg" dark="/images/c5-zero-boot-dark.jpg" alt="Ubicación del botón BOOT en Waveshare ESP32-C5-Zero" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
{{< themed-image light="/images/c5-mini-kit-boot.jpg" dark="/images/c5-mini-kit-boot-dark.jpg" alt="Ubicación del botón BOOT en Waveshare ESP32-C5-MINI-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
{{< themed-image light="/images/c5-pico-boot.jpg" dark="/images/c5-pico-boot-dark.jpg" alt="Ubicación del botón BOOT en Waveshare ESP32-C5-Pico" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
> [!IMPORTANT]
> En la placa Waveshare ESP32-C5-WIFI6-KIT, conecta el cable USB-C en el puerto marcado como **`USB`** junto a **`RST`**, no en el puerto `UART` junto a `BOOT`. SlapRF flashea y transmite datos por el puerto `USB` nativo (`303A:1001`).

{{< themed-image light="/images/c5-wifi6-kit-boot.jpg" dark="/images/c5-wifi6-kit-boot-dark.jpg" alt="Ubicación del botón BOOT en Waveshare ESP32-C5-WIFI6-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
> [!IMPORTANT]
> Conecta el cable USB-C de datos en el puerto **USB-C** superior (`USB & Power`, `USB Single Serial`), no en el puerto host USB-A inferior. Cuando termine el flasheo, mantén el cable USB-C conectado durante `10 a 15 segundos` para que la placa complete la actualización del coprocesador `ESP32-C5` integrado.

{{< themed-image light="/images/p4-nano-wifi6-db-boot.jpg" dark="/images/p4-nano-wifi6-db-boot-dark.jpg" alt="Ubicación del botón BOOT en Waveshare ESP32-P4-NANO-WIFI6-DB" >}}
{{< /board-only >}}

### Flasheo interrumpido

Si el flasheo se detiene a mitad del proceso o las placas se reinician por USB, desconecta las placas XIAO adicionales para dejar solo una placa conectada a la vez. Varias radios ESP32-C5 calibrándose en `2.4 GHz` al mismo tiempo pueden hacer caer la línea compartida de `5 V` de un portátil.

## Hubs y Spokes inalámbricos

### No se encuentra el Hub Bluetooth

Si tu teléfono o portátil no detecta el Hub Bluetooth en **Red**:

1. Verifica que la placa fue flasheada como **Hub Bluetooth** y que muestra modo de vinculación (doble parpadeo amarillo rápido o parpadeo azul a `2 Hz`) o espera de enlace (parpadeo lento a `1 Hz`).
2. Abre **Red** y confirma que el selector **Sistema de cronometraje** está en **SlapRF (Bluetooth)**. Si hay otro timer activo, haz clic primero en **Desconectar** para desbloquear el selector.
3. Desconecta cualquier otro teléfono o pestaña del navegador que ya esté vinculado al Hub, ya que el anuncio BLE se pausa mientras hay un host conectado. Para cambiar el Hub a otro teléfono, ordenador o Raspberry Pi, haz clic en **Olvidar dispositivo** en **Red** desde el dispositivo anterior, o mantén pulsado `BOOT` en el Hub durante `3.0 s` hasta que la ráfaga rápida del LED borre el vínculo previo.
4. En Linux, SlapRF enciende automáticamente el adaptador BlueZ predeterminado. Si tu equipo tiene más de un controlador Bluetooth, ejecuta `bluetoothctl list` y define `SLAPRF_BLE_ADAPTER=hci1` con el nombre de tu adaptador activo.

### No se encuentra el Hub Wi-Fi

Si **Conectar** o **Descubrir** en **Red** no encuentra tu Hub Wi-Fi:

1. Verifica que el Hub fue flasheado con **Crear punto de acceso** o **Unirse a red Wi-Fi** en **Flasheador**, y que **Sistema de cronometraje** en **Red** está configurado en **`SlapRF (Wi-Fi)`**.
2. En el modo **Crear punto de acceso**, abre los ajustes Wi-Fi de tu dispositivo, conéctate a la red de `2.4 GHz` del Hub (`SlapRF-H1-xxxx` o tu nombre personalizado) y haz clic en **Conectar**.
3. En el modo **Unirse a red Wi-Fi**, confirma que el router emite Wi-Fi en `2.4 GHz` con el aislamiento de clientes desactivado, conecta tu dispositivo a esa misma red y haz clic en **Descubrir**.
4. Desconecta cualquier otro teléfono, tableta o portátil conectado al Hub. Un Hub Wi-Fi admite solo una conexión activa a la vez.

### El Bluetooth de Raspberry Pi no conecta o se corta

En Raspberry Pi 4, el Wi-Fi de `2.4 GHz` y Bluetooth LE comparten una misma radio y antena en placa. Tanto el tráfico Wi-Fi en `2.4 GHz` como la saturación RF a corta distancia pueden bloquear la conexión con el Hub Bluetooth:

1. **No uses Wi-Fi de `2.4 GHz` en la Raspberry Pi.** Conecta la Pi a **Wi-Fi de `5 GHz` o Ethernet por cable** y desactiva la conexión automática a redes Wi-Fi de `2.4 GHz` para que el tráfico del navegador no interrumpa Bluetooth:
   ```bash
   # Verificar la frecuencia Wi-Fi activa (~5xxx MHz = 5 GHz, ~24xx MHz = 2.4 GHz)
   nmcli -f IN-USE,SSID,CHAN,FREQ dev wifi
   # Desactivar la conexión automática en un perfil de red de 2.4 GHz
   sudo nmcli connection modify "<2.4GHz-SSID>" connection.autoconnect no
   ```
   Si en tu pista solo hay Wi-Fi de `2.4 GHz`, vuelve a flashear el Hub en modo **Cable USB** y conéctalo a la Raspberry Pi con un cable USB-C de datos.
2. **Mantén entre `30 cm` y `1 m` de separación entre el Hub y la Raspberry Pi.** Colocar la antena del timer pegada a la Raspberry Pi satura su receptor de `2.4 GHz` y corta la negociación Bluetooth.
3. **Usa una fuente dedicada USB-C de `5 V / 3 A`.** No alimentes una Raspberry Pi y timers de portal desde el mismo concentrador USB.

### El Spoke permanece sin conexión

Si un Spoke parpadea lento a `1 Hz` y sigue sin conexión en **Red**:

1. Enciende primero el Hub y verifica que aparece en línea.
2. Vuelve a flashear el Hub y todos los Spokes desde la misma versión de SlapRF para que coincida su protocolo inalámbrico.
3. Revisa la antena en ambas placas y verifica que ningún par de Spokes comparta el mismo identificador de ranura:

{{< board-only id="xiao_c5" >}}
{{< themed-image light="/images/xiao-c5-antenna.jpg" dark="/images/xiao-c5-antenna-dark.jpg" alt="Conector de antena U.FL en XIAO ESP32-C5" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
> [!IMPORTANT]
> En la Waveshare ESP32-C5-Zero, confirma que la opción **Antena de 5.8 GHz** en **Flasheador** coincide con tu placa: elige **Cerámica integrada** cuando el conector `IPEX-1` esté libre, o **Externa U.FL / IPEX** solo cuando haya una antena externa conectada en `IPEX-1`.

{{< themed-image light="/images/c5-zero-antenna.jpg" dark="/images/c5-zero-antenna-dark.jpg" alt="Rutas de antena dual en Waveshare ESP32-C5-Zero" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
> [!IMPORTANT]
> Si tienes la versión `-U` para antena externa de la Waveshare ESP32-C5-MINI-KIT (`ESP32-C5-MINI-KIT-U`), verifica que la antena de doble banda `IPEX-4` (`MHF4`) esté bien encajada en el conector del módulo.

{{< themed-image light="/images/c5-mini-kit-antenna.jpg" dark="/images/c5-mini-kit-antenna-dark.jpg" alt="Conector de antena IPEX-4 en Waveshare ESP32-C5-MINI-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
> [!IMPORTANT]
> Si tienes la versión `-U` para antena externa de la Waveshare ESP32-C5-Pico (`ESP32-C5-Pico-U`), verifica que la antena de doble banda `IPEX-4` (`MHF4`) esté bien encajada en el conector del módulo.

{{< themed-image light="/images/c5-pico-antenna.jpg" dark="/images/c5-pico-antenna-dark.jpg" alt="Conector de antena IPEX-4 en Waveshare ESP32-C5-Pico" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
> [!IMPORTANT]
> Si tienes la versión `-U` o `-UM` para antena externa de la Waveshare ESP32-C5-WIFI6-KIT (`ESP32-C5-WROOM-1U`), verifica que la antena de doble banda `U.FL` esté conectada al módulo. Las placas `WROOM-1` estándar utilizan la antena integrada en PCB y no requieren cable externo.
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
> [!IMPORTANT]
> Verifica que la antena incluida de doble banda `2.4 / 5 GHz` `IPEX-4` (`MHF4`) esté firmemente conectada en el zócalo del módulo `ESP32-C5-MINI-1U` integrado. Sin la antena conectada, tanto la sensibilidad VTX en `5.8 GHz` como el alcance de Spokes en `2.4 GHz` caen de forma acusada.

{{< themed-image light="/images/p4-nano-wifi6-db-antenna.jpg" dark="/images/p4-nano-wifi6-db-antenna-dark.jpg" alt="Conector de antena IPEX-4 en Waveshare ESP32-P4-NANO-WIFI6-DB" >}}
{{< /board-only >}}

### Apagado automático de baterías USB

Como una placa XIAO ESP32-C5 consume menos de `100 mA`, algunas baterías externas USB interpretan que no hay carga conectada y se apagan tras 30 a 60 segundos. Alimenta los timers de portal con una batería LiPo 3S-6S mediante un BEC XT60 a USB-C de `5 V`, que nunca entra en reposo automático, o activa el modo de carga de baja corriente en tu batería USB.

### No se descubre el Hub Ethernet PoE

Si **Descubrir** en **Red** (`SlapRF (Network)` o `FPVGate (Network)`) no muestra tu Hub PoE `Waveshare ESP32-P4-NANO-WIFI6-DB`:

1. Si conectaste el cable Ethernet directamente a tu ordenador o a un switch PoE no gestionado sin router DHCP, espera de 5 a 15 segundos tras activarse el enlace para que ambos extremos asignen direcciones Link-Local Auto-IP **`169.254.x.x`** y haz clic de nuevo en **Descubrir**. Confirma que el adaptador Ethernet de tu ordenador está en **Automático (DHCP)** y no en una subred estática incompatible.
2. Verifica que tanto el LED rojo de alimentación `USER` como los LEDs de enlace del puerto RJ45 están encendidos. Confirma que el módulo PoE acoplable está asentado en los cabezales de 4 pines `PoE` y de 2 pines `5V/GND`, y que la placa fue flasheada con **Hub -> Placa P4 + C5 -> Ethernet**.
3. Una vez conectado, abre la pestaña de Puente PoE (`#/poe`) para asignar una dirección IPv4 estática fija, por ejemplo `192.168.10.50`, o inspeccionar el estado del coprocesador `ESP32-C5` integrado. Consulta [Ethernet PoE](../../hardware/poe-ethernet/).

## Detección en portales

### Vueltas falsas por carriles adyacentes

Si volar por un carril cercano dispara vueltas en un portal contiguo:

1. Vuela de 2 a 3 pases limpios por el portal y haz clic en **Calibrar**, o abre **Ajuste fino** y sube el umbral de entrada más cerca de `0 dBm`, por ejemplo de `-58 dBm` a `-50 dBm`.
2. Ajusta **Tiempo mínimo de vuelta** justo por debajo de tu vuelta rápida real en el circuito.
3. En pistas estrechas, coloca el timer dentro de un recipiente metálico poco profundo abierto por arriba o una bandeja forrada de aluminio bajo el portal para apantallar la radiación lateral de los carriles vecinos.

### Pases rápidos no detectados

Si los pases a alta velocidad por un portal no se registran:

1. Confirma en **Pilotos** que el canal asignado coincide con la banda y frecuencia exactas del VTX y que el modo Pit está desactivado.
2. Quita las plazas de pilotos inactivos de la sesión para que los timers barran menos frecuencias y muestreen más rápido a cada piloto activo.
3. Abre **Ajuste fino** en el timer de ese portal y baja ligeramente el umbral de entrada, por ejemplo de `-48 dBm` a `-55 dBm`.

## Registros de diagnóstico

### Registros operativos en la aplicación

SlapRF guarda las acciones del usuario, los eventos de carrera y práctica, las vueltas completadas y los cambios de enlace de hardware en un archivo rotativo `slaprf.log` junto a la aplicación en escritorio, Android e iOS, y en un búfer en memoria de `1,000` líneas en el modo Demo del navegador, marcando la actividad simulada con `[SIM]`:

1. Abre **Ajustes** y desplázate hasta la sección **Diagnósticos** al final de la página.
2. Cambia el nivel de registro de `INFO (predeterminado)` a `DEBUG` o `TRACE` antes de reproducir el problema.
3. Haz clic en **Descargar** para guardar `slaprf-YYYY-MM-DD.log` para revisarlo o adjuntarlo a un reporte, y vuelve a dejar el nivel en `INFO (predeterminado)`.

### La aplicación de Android no abre

Si la aplicación de Android se cierra de inmediato o no llega a abrirse desde el lanzador:

1. Si aparece la pantalla **Diagnóstico de inicio de SlapRF**, toca **Compartir registro** o **Guardar archivo...** para guardar `slaprf-startup-log.txt`.
2. Si no aparece ninguna pantalla, toca una vez más el icono de **SlapRF** para que la aplicación exporte la traza del arranque fallido anterior a **`Downloads/slaprf-startup-log.txt`**.
3. Abre la aplicación **Archivos** de Android, entra en **Descargas** (`Downloads`) y localiza `slaprf-startup-log.txt`. Este archivo incluye la versión de Android, puntos de control de arranque, causa de salida nativa y el final de `slaprf.log` sin datos personales de carreras.
4. Abre un reporte en [GitHub Issues](https://github.com/kaack/SlapRF/issues/new) y adjunta `slaprf-startup-log.txt`.
