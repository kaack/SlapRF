---
title: Flasheo e instalación
weight: 7
audience: [pilots, race_directors, practice_directors]
---

Instala SlapRF Link en dos pasos: flashea el firmware de radio de SlapRF Link en los chips integrados **ExpressLRS TX** y **ELRS Backpack** de tu radio por USB, y copia la app Lua en la tarjeta SD de la radio. Ambos pasos se ejecutan directamente desde tu navegador a continuación.

{{< radio-flasher >}}

> [!IMPORTANT]
> SlapRF Link utiliza ambos chips integrados en tu radio: el chip **ExpressLRS TX** y el chip **ELRS Backpack**. Ejecuta **`1. Radio Firmware`** una vez por USB aunque tu radio ya tenga instalado el firmware oficial de ExpressLRS. Tu frase de vinculación actual, los ajustes del modelo y la compatibilidad con receptores `3.x` / `4.x` se conservan intactos.

## Antes de empezar

- Una [radio EdgeTX compatible](../supported-radios/) con módulo ExpressLRS integrado y chip ELRS Backpack. Los módulos ExpressLRS externos no son compatibles.
- Un cable de datos USB conectado al **puerto de datos USB-C** de tu radio (no al puerto exclusivo de carga).
- Un modelo activo en tu radio que utilice el módulo ExpressLRS integrado.

## Paso 1: Flashear el firmware de la radio por USB

### Opción A: Flasheo USB en un solo paso (recomendado)

1. Enciende tu radio.
2. Conecta el ordenador al **puerto de datos USB-C** de la radio y selecciona `USB Serial (VCP)` en la pantalla de la radio.
3. Haz clic en **Abrir Flasheador de Radio** arriba, elige **`1. Radio Firmware`** y selecciona tu modelo de radio.
4. Haz clic en **`Flash Radio`** y selecciona el puerto USB de tu radio. El flasheador actualiza ambos chips integrados en una sola pasada:
   - **Chip ExpressLRS TX**: Detecta ExpressLRS `3.x` o `4.x`, actualiza el chip para SlapRF Link y conserva tu frase de vinculación y tus ajustes actuales. Las actualizaciones posteriores omiten este paso automáticamente cuando el chip ya está listo.
   - **Chip ELRS Backpack**: Instala el firmware Wi-Fi de SlapRF Link y vincula automáticamente la frase de vinculación conservada.

### Opción B: Actualización inalámbrica del Backpack (instalaciones existentes de SlapRF Link)

Después de flashear una radio por USB la primera vez, puedes instalar futuras actualizaciones del **ELRS Backpack** por Wi-Fi:

1. Abre el **Flasheador de Radio** arriba, elige **`1. Radio Firmware`**, selecciona tu modelo de radio y haz clic en **`Download .bin`** en el último paso.
2. Abre la app Lua **SlapRF Link** en tu radio y selecciona `More -> Web Portal -> Start Hotspot` en la pantalla de Wi-Fi.
3. Conecta tu ordenador o teléfono al punto de acceso Wi-Fi del Backpack (`SlapRF Link XXXX`, contraseña `slaprflink`).
4. En el portal que se abre automáticamente (o en `http://10.0.0.1` / `http://slaprf-link-xxxx.local`), ve a la pestaña `Firmware`, sube el archivo `.bin` y espera unos segundos a que el Backpack se reinicie.

> [!NOTE]
> El Backpack mantiene su punto de acceso Wi-Fi apagado durante el arranque normal para no saturar los eventos de carreras con redes adicionales de `2.4 GHz`.

## Paso 2: Cargar la app Lua en la tarjeta SD

1. Enciende tu radio y conecta el ordenador al **puerto de datos USB-C** de la radio.
2. Selecciona `USB Storage (SD)` en la pantalla de la radio.
3. Haz clic en **Abrir Flasheador de Radio** arriba, elige **`2. EdgeTX Lua App`**, haz clic en **`Install Lua App`** y selecciona la unidad montada de la tarjeta SD de tu radio. En Safari o Firefox, haz clic en **`Download .zip`** y extrae su contenido en la raíz de tu tarjeta SD.
4. Expulsa de forma segura las unidades de la radio en tu ordenador, desconecta el cable USB y reinicia la radio.
5. Abre `SYS -> Tools -> SlapRF Link` para iniciar la app Lua.
