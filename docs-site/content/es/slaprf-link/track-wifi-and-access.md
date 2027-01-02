---
title: Wi-Fi de Pista y Acceso en Red
linkTitle: Wi-Fi de Pista y Acceso
weight: 3
audience: [race_directors, practice_directors, pilots]
---

Cuando ejecutas SlapRF en una computadora de cronometraje y activas **Mobile Link** o **Radio Link**, SlapRF separa los controles del director de carrera en tu computadora de un **entorno aislado para pilotos** en el Wi-Fi de la pista. Los pilotos pueden registrarse y ver sus vueltas en vivo desde el teléfono o la radio, mientras que los ajustes de carrera, los brackets y los timers permanecen protegidos en tu computadora.

```mermaid
flowchart LR
    Admin["<b>PC de Cronometraje</b><br/>http://127.0.0.1:8090<br/>Control de Carrera Completo"]
    Sandbox["<b>Entorno de Pilotos en Wi-Fi</b><br/>http://&lt;server-ip&gt;:8090<br/>Bloquea la App Admin"]
    Phone["<b>Teléfono del Piloto</b><br/>/fly/ o Código QR<br/>ELRS o Clave 6+ Car."]
    Radio["<b>Radio EdgeTX</b><br/>SlapRF.lua<br/>Descubre el Servidor"]
    Portal["<b>Portal Backpack Radio</b><br/>slaprf-link-xxxx.local<br/>Bloqueado por Frase"]

    Admin ---|"Puerto LAN 8090"| Sandbox
    Sandbox <-->|"Mobile Link"| Phone
    Sandbox <-->|"Radio Link"| Radio
    Radio ---|"Wi-Fi de esa Radio"| Portal
```

## Qué Dirección Abrir

| Quién | Dirección | Qué Abre |
| :--- | :--- | :--- |
| **Director de carrera (PC)** | `http://127.0.0.1:8090` | App completa de SlapRF (mangas, brackets, timers, ajustes), solo en la PC |
| **Teléfono de cualquier piloto** | `http://<server-ip>:8090/fly/` | Registro en Mobile Link y anuncios de voz de vueltas (con o sin ELRS, entorno aislado) |
| **Radio EdgeTX del piloto** | Descubre `<server-ip>:8090` | Pantallas de piloto en `SlapRF.lua` (y de director si tiene el rol) en el entorno aislado |
| **Dueño de la radio (Ajustes)** | `http://slaprf-link-xxxx.local` | [Portal web del Backpack](../backpack-web-portal/) de esa radio, protegido por la frase de ese piloto |

## Protección Predeterminada: Entorno Aislado para Pilotos

Cuando inicias SlapRF Portable de forma normal en Windows, macOS o Linux, la app completa de SlapRF escucha únicamente en `127.0.0.1:8090` dentro de esa computadora.

Al activar **Activar Mobile Link** o **Activar Radio Link** en **Ajustes -> SlapRF Link**, se abre el puerto `8090` en tu adaptador de red en modo aislado para pilotos:

- Abrir `http://<server-ip>:8090` o `http://<server-ip>:8090/fly/` desde otro teléfono, tableta o portátil en el Wi-Fi abre **Mobile Link** en lugar de la interfaz principal de control de carrera.
- Las solicitudes desde el Wi-Fi hacia los ajustes de carrera, la configuración de timers o la edición de brackets devuelven `403 Forbidden`.
- Cada interruptor controla su propio acceso: **Activar Mobile Link** habilita navegadores móviles en `/fly/`, y **Activar Radio Link** habilita radios EdgeTX y el descubrimiento automático en red (`mDNS` `_slaprf._tcp.local` y puerto `UDP` `5489`).

## Pilotos sin ExpressLRS

Los pilotos que vuelan Analog, DJI, HDZero, Walksnail, Crossfire o Ghost no necesitan una radio EdgeTX compatible ni hardware ExpressLRS para consultar sus tiempos por vuelta.

1. Activa **Activar Mobile Link** en **Ajustes -> SlapRF Link**.
2. Abre la página **Pilot Link** en la barra lateral y haz clic en **Mobile Link QR**.
3. Pide al piloto que se conecte al Wi-Fi de la pista y escanee el código QR con la cámara de su teléfono para abrir `/fly/`:
   - **Modo abierto (predeterminado)**: El piloto introduce su frase de vinculación de ExpressLRS o inventa cualquier contraseña personal de `6` o más caracteres, y después elige o crea su indicativo.
   - **Modo autenticado**: Guarda una contraseña de `6+` caracteres (o frase de vinculación) en la fila del piloto en **Pilotos -> SlapRF Link**, e indícale que inicie sesión en `/fly/` con esa misma clave.

> [!NOTE]
> Los anuncios de voz de vueltas, el calendario de mangas, la tabla de posiciones y la anulación de vueltas de práctica funcionan en Mobile Link sin ExpressLRS. Solo el `OSD` de **Goggles Link** y **Sync VTX** requieren hardware ExpressLRS.

## Abrir Control de Carrera o Pantallas Remotas en un Segundo Dispositivo

De forma predeterminada, abrir `http://<server-ip>:8090` en una segunda tableta, portátil o televisor en boxes abre Mobile Link (`/fly/`).

Para abrir la **app completa de SlapRF** o una tabla de clasificación a pantalla completa en otro dispositivo de la misma red Wi-Fi:

- **Windows, macOS y Linux**: Inicia SlapRF Portable con el parámetro `-lan` (por ejemplo `slaprf.exe -lan` en Windows o `./slaprf -lan` en macOS y Linux).
- **Android e iOS**: Activa el uso compartido en red local desde **Ajustes** en la app móvil nativa.

> [!IMPORTANT]
> Iniciar con `-lan` expone la app completa de SlapRF a todos los dispositivos conectados al Wi-Fi. Activa la **Autenticación básica** en **Ajustes -> Autenticación** siempre que uses `-lan` para que solo quienes tengan tu usuario y contraseña de administrador puedan abrir el control de carrera. Los pilotos podrán seguir entrando a `/fly/` y Radio Link sin conocer tu contraseña de administrador. Consulta [Activar la autenticación](/docs/es/journeys/authentication/).

## Portal Backpack de la Radio frente al Servidor SlapRF

Cada radio EdgeTX flasheada también recibe su propia dirección IP del router Wi-Fi (por ejemplo `http://192.168.10.115` o `http://slaprf-link-xxxx.local`).

- Esa dirección pertenece al [Portal web del Backpack](../backpack-web-portal/) interno de la radio y sirve para gestionar sus redes Wi-Fi guardadas y actualizaciones inalámbricas de firmware. Los demás pilotos no se conectan a ella.
- Si otra persona en el Wi-Fi de la pista abre la dirección IP de una radio en el navegador, el portal se muestra en modo de solo lectura y oculta el `UID` del piloto (`••••••••••••`). Para cambiar ajustes de Wi-Fi, servidor o firmware es obligatorio desbloquear el portal con la frase de vinculación de ExpressLRS de ese piloto, o seleccionar **Enable Backpack WiFi** en la herramienta Lua de ExpressLRS desde la propia radio.
