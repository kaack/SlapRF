---
title: Resumen de Mobile Link
weight: 13
audience: [pilots, race_directors, practice_directors]
---

**Mobile Link** permite que cualquier piloto con Android o iOS se registre, elija un canal de video, se una a mangas y escuche sus tiempos de vuelta directo desde el navegador de su teléfono. No requiere instalar nada.

En la pista, los pilotos se conectan al Wi-Fi del evento y escanean el código QR del director de carrera para abrir Mobile Link. También puedes probarlo ahora mismo en tu navegador en [slaprf.link](https://slaprf.link) eligiendo un teléfono, o en la demo [slaprf.fly](https://slaprf.fly).

## Cuándo usar Mobile Link

- Un piloto vuela con una radio sin ExpressLRS integrado o con un modelo que Radio Link todavía no soporta.
- Un piloto invitado llega a una noche de práctica o carrera de club y quiere sumarse de inmediato escaneando un código QR.
- Un piloto ya usa **Radio Link** en una radio EdgeTX y también quiere una pantalla más grande en boxes para revisar su historial de vueltas y la clasificación. Ambos dispositivos pueden permanecer conectados al mismo perfil de piloto a la vez.

## Diseñado igual que la app de radio

Mobile Link reproduce pantalla por pantalla la app Lua de EdgeTX, así que cambiar entre radio y teléfono resulta natural:

- **Práctica**: **My Practice**, **Canales**, **Vueltas**, **Perfil** y **Ajustes**.
- **Carrera**: **My Race**, **Cola** (durante etapas de Clasificatoria abierta), **Calendario**, **Clasificación**, **Perfil** y **Ajustes**.

El inicio de sesión también sigue el mismo flujo que la radio: ingresa tu frase de vinculación, confirma tu perfil de piloto y únete al evento activo.

## Qué obtienen los pilotos en la pista

- **Seguimiento de práctica**: Elige o comparte un canal VTX de `5.8 GHz`, envíalo a tu dron con **Sync VTX**, ve tu última vuelta junto a un minigráfico de ritmo y sigue tu **Mejor marca personal**, **Mejor 3 consec.** y **Promedio**.
- **Limpieza rápida de vueltas**: Toca cualquier vuelta para anularla o restaurarla, y luego toca el botón de eliminar en una vuelta anulada para borrarla de forma permanente.
- **Flujo de día de carrera**: Consulta tu próxima manga, tu canal asignado y la cuenta regresiva, toca **Marcar listo** en la línea de vuelo, toma puestos libres en la **Cola** durante etapas de Clasificatoria abierta y sigue la **Clasificación** en vivo.
- **Audio de vueltas por voz**: Escucha pitidos de portal, tiempos de vuelta hablados y avisos de `Siguiente`, `En pista` y `Parada de emergencia` por auriculares o por el altavoz de tu teléfono, con una voz neuronal integrada o cualquier voz instalada en tu dispositivo.
- **Alertas del director y pantalla activa**: Recibe alertas de **Vibrar** como un sonido de vibración y ventanas emergentes de **Mensaje** del director de carrera. Mobile Link mantiene la pantalla encendida mientras está abierto y se adapta sin problemas a orientación vertical y horizontal.

## Cómo funciona Sync VTX desde un teléfono

Tu teléfono no transmite directo a tu dron. Cuando tocas **Sync VTX**, SlapRF envía el canal desde el Hub SlapRF al backpack ExpressLRS dentro de tu radio, y tu radio ajusta el VTX de tu dron.

Para usar **Sync VTX** desde Mobile Link:

- Conecta el Hub SlapRF a la app SlapRF.
- Guarda tu frase de vinculación ExpressLRS real en tu perfil de piloto.
- Enciende tu radio dentro del alcance del Hub.

## Siguientes pasos

{{< cards cols="2" >}}
  {{< card link="../mobile-link-guide" title="Cómo usar Mobile Link" icon="cursor-click" subtitle="Inicia sesión desde tu teléfono y recorre cada pantalla de Práctica y Carrera." >}}
  {{< card link="../pilot-link-settings" title="Ajustes y Pilot Link" icon="adjustments" subtitle="Activa Mobile Link y muestra el código QR desde la página de configuración Pilot Link." >}}
  {{< card link="../authentication-and-pairing" title="Identidad y vinculación de pilotos" icon="lock-closed" subtitle="Cómo funcionan la vinculación por frase, Acceder, No soy yo y Cerrar sesión." >}}
{{< /cards >}}
