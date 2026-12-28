---
title: Ejecuta tu propia verificación
description: "Guía paso a paso para configurar GateCam en un teléfono Android con trípode y evaluar el cronometraje de portal SlapRF de 5.8 GHz a 120 o 240 FPS."
weight: 5
---

Usa **GateCam** en la aplicación SlapRF para Android para medir tu propio montaje de portal con video de alta velocidad a `120 FPS` o `240 FPS`.

## Qué necesitas

- **Teléfono Android**: Un teléfono Android capaz de grabar video a `120 FPS` o `240 FPS` con la [aplicación SlapRF para Android](../../getting-started/installation) instalada. La mayoría de los teléfonos con modo **Cámara lenta** en su aplicación de cámara admiten `120 FPS` o `240 FPS`.
- **Trípode y soporte horizontal**: Mantiene la cámara fija para que la sustracción de fondo aísle únicamente el dron en movimiento.
- **Timer conectado por USB**: Un timer SlapRF con [firmware USB](../../hardware/flashing) y un cable USB-C lo bastante largo para llegar desde el centro del portal hasta el trípode. El enlace USB elimina el retardo inalámbrico para que el sesgo de cada cruce refleje solo la geometría de la antena.
- **Un dron FPV**: Un solo dron transmitiendo en un canal configurado de `5.8 GHz`.

## Configuración paso a paso

{{% steps %}}

### Coloca el timer y posiciona el trípode

1. Coloca tu timer SlapRF en el suelo, centrado justo debajo de la abertura cuadrada del portal de salida / meta.
2. Monta tu teléfono Android en posición horizontal sobre un trípode rígido a `1-4 m` al costado del portal, apuntando a `90°` de perfil a través de ambos postes verticales para que el poste cercano quede alineado sobre el poste lejano en un solo plano vertical.
3. Conecta el cable USB-C del timer al teléfono, abre **Red** en SlapRF, selecciona **SlapRF (USB)** y toca **Conectar USB**.

### Activa GateCam

Abre **Ajustes** (**Más -> Ajustes** en teléfonos), desplázate hasta la sección **GateCam**, activa **Verificación óptica GateCam** y toca **Abrir GateCam**.

### Alinea y bloquea la línea del portal

En la pestaña **En vivo** dentro de GateCam:
- Arrastra los dos extremos amarillos hasta que la línea amarilla del portal baje recta por los postes alineados del portal de salida / meta.
- Si es necesario, toca **Invertir** para que la flecha amarilla apunte en la dirección en que tu dron cruzará el portal.
- Elige un ajuste manual de **Enfoque** acorde a la distancia del trípode (**`1m`** para portales Tiny Whoop en interiores, **`3m`** para portales estándar o **`∞`** para circuitos amplios en exteriores) para evitar que el enfoque automático fluctúe durante un pase.
- Selecciona **`240`** (o **`120`**) en **FPS** y toca **Bloquear** para fijar la línea del portal.

### Vuela vueltas consecutivas

Abre **Práctica**, asigna el canal de `5.8 GHz` de tu piloto, toca **Iniciar** y vuela `5-15` vueltas consecutivas con un dron sin mover el trípode. Cada vez que SlapRF registra un cruce de salida / meta, GateCam decodifica la ráfaga de video de alta velocidad circundante y calcula el cruce visual subfotograma de forma automática.

### Revisa los pases y exporta

1. Vuelve a **GateCam** y abre la pestaña **Revisión**. Usa **`<`**, **`Reproducir`** y **`>`** para avanzar pase por pase e inspeccionar la trayectoria verde del dron, el punto amarillo **`RF`** de cruce espacial y la curva RSSI de `5.8 GHz`.
2. Si la baja iluminación hace que un pase muestre **REVIEW**, arrastra el control de la línea de tiempo hasta el fotograma donde el dron cruza la línea amarilla y toca **Fijar**, o toca **Excluir** para omitir un pase abortado.
3. Abre la pestaña **Precisión** para ver el **Delta medio de vuelta** y el **Jitter de portal** de toda la sesión, o toca **Exportar ZIP** para guardar un paquete `.zip` autónomo que puedes abrir en cualquier momento en el [Inspector GateCam](../gatecam-inspector/) con **Inspect Local .zip**.

{{% /steps %}}
