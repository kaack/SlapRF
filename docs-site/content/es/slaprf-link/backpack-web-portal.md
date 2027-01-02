---
title: Portal web del Backpack
weight: 10
aliases:
  - /es/slaprf-link/web-portal-and-security/
audience: [pilots, race_directors, practice_directors]
---

Después de flashear tu radio con SlapRF Link, el firmware del Backpack ejecuta un portal web integrado para gestionar redes Wi-Fi guardadas, ajustes del servidor SlapRF y actualizaciones inalámbricas de firmware desde un teléfono u ordenador.

## Abrir el portal web

Abre la app Lua **SlapRF Link** en tu radio y, en la pantalla de Wi-Fi, selecciona `More -> Web Portal`:

- **Conectada al Wi-Fi local**: La pantalla muestra la dirección `http://slaprf-link-xxxx.local` y la dirección IP de tu radio para abrir el portal desde cualquier teléfono u ordenador en la misma red Wi-Fi.
- **No conectada al Wi-Fi (o si un router bloquea el acceso entre dispositivos)**: Selecciona `Start Hotspot` en esa pantalla y conéctate al punto de acceso de tu radio (`SlapRF Link XXXX`, contraseña `slaprflink`). La mayoría de teléfonos y portátiles abren el portal automáticamente; si el tuyo no lo hace, abre `http://slaprf-link-xxxx.local` o `http://10.0.0.1`.

| Modo Wi-Fi de la radio | Dirección a abrir |
| :--- | :--- |
| Conectada al Wi-Fi local de `2.4 GHz` | `http://slaprf-link-xxxx.local` o `http://<ip-de-la-radio>` |
| Modo punto de acceso (`SlapRF Link XXXX`, contraseña `slaprflink`) | `http://slaprf-link-xxxx.local` o `http://10.0.0.1` |

Una vez que tu radio está sincronizada con tu frase de vinculación, el acceso por la red Wi-Fi local queda restringido y requiere tu frase de vinculación.

## Qué puedes gestionar

### Pestaña `Wi-Fi`

- **Red Wi-Fi**: Elige una red cercana de `2.4 GHz` o escribe el nombre de una red oculta, introduce su contraseña y haz clic en `Save & connect`. Haz clic en el icono de la lupa dentro del cuadro para volver a buscar redes.
- **Redes guardadas**: Consulta hasta 5 redes Wi-Fi guardadas, cambia entre ellas con `Join` o elimina las antiguas con `Forget`.

### Pestaña `Server`

- **Servidor SlapRF**: Deja `Host` en blanco para la detección automática en la red local. Si un router bloquea la detección, introduce la dirección IP y el puerto del ordenador que ejecuta SlapRF.
- **Inicio de sesión en el servidor**: Usuario y contraseña opcionales si el director de carrera protegió el servidor SlapRF con contraseña.

### Pestaña `Firmware`

- **Actualización de firmware**: Sube un archivo `.bin` descargado desde el Flasheador de Radio para actualizar el Backpack de forma inalámbrica.
- **Registro de traza**: Registro de diagnóstico en vivo con los eventos recientes de Wi-Fi y conexión de la radio, útil para depurar problemas con un router conflictivo.
- **Dispositivo**: `Reboot` reinicia el chip del Backpack; `Factory reset` borra todas las redes Wi-Fi guardadas, los ajustes del servidor y tu frase de vinculación asociada.
