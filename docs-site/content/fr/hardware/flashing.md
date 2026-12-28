---
title: Flasher le firmware
description: "Flashez le firmware SlapRF Hub (Ethernet, USB, Wi-Fi, Bluetooth) et Spoke (T1-T6) en USB-C depuis Chrome, Edge ou l'application Android SlapRF."
weight: 4
---

Flashez le firmware Hub et Spoke sur vos cartes timer de porte directement depuis cette page en USB-C, ou depuis l'écran **Flasheur** de l'application SlapRF. Aucun logiciel ni pilote supplémentaire n'est requis.

{{< board-selector >}}

## Flasheur navigateur

{{< board-only id="xiao_c5" >}}
Branchez votre Seeed Studio XIAO ESP32-C5 à votre ordinateur avec un câble de données USB-C, puis ouvrez cette page dans Chrome, Edge ou Opera pour flasher. Vous pouvez aussi flasher depuis l'écran **Flasheur** de l'application SlapRF :
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Branchez votre Waveshare ESP32-C5-Zero à votre ordinateur avec un câble de données USB-C, puis ouvrez cette page dans Chrome, Edge ou Opera pour flasher. Vous pouvez aussi flasher depuis l'écran **Flasheur** de l'application SlapRF :
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Branchez votre Waveshare ESP32-C5-MINI-KIT à votre ordinateur avec un câble de données USB-C, puis ouvrez cette page dans Chrome, Edge ou Opera pour flasher. Vous pouvez aussi flasher depuis l'écran **Flasheur** de l'application SlapRF :
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Branchez votre Waveshare ESP32-C5-Pico à votre ordinateur avec un câble de données USB-C, puis ouvrez cette page dans Chrome, Edge ou Opera pour flasher. Vous pouvez aussi flasher depuis l'écran **Flasheur** de l'application SlapRF :
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Branchez votre Waveshare ESP32-C5-WIFI6-KIT à votre ordinateur avec un câble de données USB-C connecté au port **`USB`** à côté de **`RST`** (et non `UART`), puis ouvrez cette page dans Chrome, Edge ou Opera pour flasher. Vous pouvez aussi flasher depuis l'écran **Flasheur** de l'application SlapRF :
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Branchez votre Waveshare ESP32-P4-NANO-WIFI6-DB à votre ordinateur avec un câble de données USB-C connecté au port supérieur **`USB & Power`**, puis ouvrez cette page dans Chrome, Edge ou Opera pour flasher. Vous pouvez aussi flasher depuis l'écran **Flasheur** de l'application SlapRF :
{{< /board-only >}}

{{< web-flasher >}}

> [!WARNING]
> Branchez une seule carte timer à la fois pendant le flash. Plusieurs cartes sur un hub USB non alimenté peuvent faire chuter la tension `5 V` et interrompre l'écriture.

## Avant de flasher

| Prérequis | Détails |
| :--- | :--- |
| Hôte compatible | **Flasheur** intégré à l'application SlapRF sur Android ou ordinateur, ou Chrome, Edge ou Opera sur ordinateur pour le flasheur navigateur ci-dessus. |
| Câble de données USB-C | Branchez-le directement sur un port USB de l'ordinateur ou du téléphone. Évitez les câbles de charge seule et les hubs USB non alimentés. |
| Versions identiques | Lors d'une mise à jour du firmware, reflashez le Hub ainsi que tous les Spokes pour conserver le même protocole radio. Les Spokes utilisent un firmware universel compatible avec tous les modes de Hub. |

## Étapes de flash

{{< board-only id="xiao_c5" >}}
{{% steps %}}

### Ouvrir le flasheur

Cliquez sur **Ouvrir le Flasheur de Firmware** ci-dessus pour lancer l'assistant.

### Choisir le rôle et la connexion

1. Choisissez **Hub** pour votre timer principal de porte départ / arrivée, ou **Spoke** pour une porte partielle supplémentaire.
2. Choisissez **Carte C5** ou cliquez sur **Détection auto**.
3. Laissez la carte sur **Détection auto** ou sélectionnez **Seeed Studio XIAO ESP32-C5**. Pour un Hub, choisissez son mode de connexion. Pour un Spoke, choisissez un numéro de porte de `T1` à `T6`.

### Flasher en USB

Cliquez sur **Flasher en USB**, sélectionnez le port série USB dans la fenêtre du navigateur et cliquez sur **Connecter**. Le flash se termine en environ 20 secondes sans maintenir le bouton `BOOT`.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{% steps %}}

### Ouvrir le flasheur

Cliquez sur **Ouvrir le Flasheur de Firmware** ci-dessus pour lancer l'assistant.

### Choisir le rôle et l'antenne

1. Choisissez **Hub** pour votre timer principal de porte départ / arrivée, ou **Spoke** pour une porte partielle supplémentaire.
2. Choisissez **Carte C5** ou cliquez sur **Détection auto**.
3. Laissez la carte sur **Détection auto** ou sélectionnez **Waveshare ESP32-C5-Zero**, choisissez le mode de connexion du Hub ou l'identifiant du Spoke, puis réglez l'**antenne 5.8 GHz** sur **Céramique intégrée** ou **U.FL / IPEX externe** selon l'antenne montée sur la carte.

### Flasher en USB

Cliquez sur **Flasher en USB**, sélectionnez le port série USB dans la fenêtre du navigateur et cliquez sur **Connecter**. Le flash se termine en environ 20 secondes sans maintenir le bouton `BOOT`.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
{{% steps %}}

### Ouvrir le flasheur

Cliquez sur **Ouvrir le Flasheur de Firmware** ci-dessus pour lancer l'assistant.

### Choisir le rôle et la connexion

1. Choisissez **Hub** pour votre timer principal de porte départ / arrivée, ou **Spoke** pour une porte partielle supplémentaire.
2. Choisissez **Carte C5** ou cliquez sur **Détection auto**.
3. Laissez la carte sur **Détection auto** ou sélectionnez **Waveshare ESP32-C5-MINI-KIT**, puis choisissez le mode de connexion du Hub ou l'identifiant du Spoke. Les versions à antenne PCB et `-U` à antenne externe utilisent le même firmware.

### Flasher en USB

Cliquez sur **Flasher en USB**, sélectionnez le port `USB JTAG/serial debug unit` dans la fenêtre du navigateur et cliquez sur **Connecter**. Le flash se termine en environ 20 secondes sans maintenir le bouton `BOOT`.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
{{% steps %}}

### Ouvrir le flasheur

Cliquez sur **Ouvrir le Flasheur de Firmware** ci-dessus pour lancer l'assistant.

### Choisir le rôle et la connexion

1. Choisissez **Hub** pour votre timer principal de porte départ / arrivée, ou **Spoke** pour une porte partielle supplémentaire.
2. Choisissez **Carte C5** ou cliquez sur **Détection auto**.
3. Laissez la carte sur **Détection auto** ou sélectionnez **Waveshare ESP32-C5-Pico**, puis choisissez le mode de connexion du Hub ou l'identifiant du Spoke. Les versions à antenne PCB et `-U` à antenne externe utilisent le même firmware.

### Flasher en USB

Cliquez sur **Flasher en USB**, sélectionnez le port `USB JTAG/serial debug unit` dans la fenêtre du navigateur et cliquez sur **Connecter**. Le flash se termine en environ 20 secondes sans maintenir le bouton `BOOT`.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
{{% steps %}}

### Ouvrir le flasheur

Branchez votre câble de données USB-C sur le port **`USB`** à côté de **`RST`** (laissez `UART` débranché), puis cliquez sur **Ouvrir le Flasheur de Firmware** ci-dessus.

### Choisir le rôle et la connexion

1. Choisissez **Hub** pour votre timer principal de porte départ / arrivée, ou **Spoke** pour une porte partielle supplémentaire.
2. Choisissez **Carte C5** ou cliquez sur **Détection auto**.
3. Laissez la carte sur **Détection auto** ou sélectionnez **Waveshare ESP32-C5-WIFI6-KIT**, puis choisissez le mode de connexion du Hub ou l'identifiant du Spoke. Les versions à antenne PCB et `-U` à antenne externe utilisent le même firmware.

### Flasher en USB

Cliquez sur **Flasher en USB**, sélectionnez le port `USB JTAG/serial debug unit` dans la fenêtre du navigateur et cliquez sur **Connecter**. Le flash se termine en environ 20 secondes sans maintenir le bouton `BOOT`.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
{{% steps %}}

### Ouvrir le flasheur

Branchez votre câble de données USB-C sur le port supérieur **`USB & Power`** de votre Waveshare ESP32-P4-NANO-WIFI6-DB, puis cliquez sur **Ouvrir le Flasheur de Firmware** ci-dessus.

### Choisir le rôle et la liaison du Hub

1. Choisissez **Hub** pour votre timer principal de porte départ / arrivée, ou **Spoke** pour une porte partielle supplémentaire.
2. Choisissez **Carte P4 + C5** ou cliquez sur **Détection auto**.
3. Laissez la carte sur **Détection auto** ou sélectionnez **Waveshare ESP32-P4-NANO-WIFI6-DB**. Pour un Hub, choisissez **Ethernet** pour une porte PoE, ou sélectionnez un autre mode de connexion.

### Flasher en USB et attendre la synchronisation du coprocesseur

Cliquez sur **Flasher en USB**, sélectionnez le port `USB Single Serial` dans la fenêtre du navigateur et cliquez sur **Connecter**. Laissez le câble USB-C branché pendant 10 à 15 secondes après la fin de l'écriture pour que la carte mette automatiquement à jour sa radio `ESP32-C5` intégrée.

{{% /steps %}}
{{< /board-only >}}

## Réglages Wi-Fi du Hub

Lorsque vous choisissez **Créer un point d'accès** ou **Rejoindre un réseau Wi-Fi** pour un Hub, l'étape 3 affiche deux champs Wi-Fi inscrits directement dans le firmware :

| Option | Nom du réseau Wi-Fi | Mot de passe Wi-Fi |
| :--- | :--- | :--- |
| **Créer un point d'accès** | Nom de point d'accès prérempli (`SlapRF-H1-xxxx`, jusqu'à `32` caractères). Modifiez-le si vous souhaitez un nom personnalisé. | Mot de passe WPA2 facultatif (`8` à `39` caractères), ou laissez vide pour un point d'accès ouvert. Un seul client peut s'y connecter à la fois. |
| **Rejoindre un réseau Wi-Fi** | Nom obligatoire du routeur `2.4 GHz` (`32` caractères max.). Dans l'application de bureau, cliquez sur la flèche déroulante pour choisir un réseau Wi-Fi `2.4 GHz` à proximité, ou saisissez son nom. | Mot de passe WPA2 (`8` à `39` caractères) du routeur `2.4 GHz`, ou laissez vide si le réseau est ouvert. |

## Référence des voyants LED

Une fois le flash terminé, la carte redémarre automatiquement et indique son rôle et l'état de sa liaison sur sa LED intégrée. Consultez [Voyants LED d'état](../status-leds/) pour visualiser les animations en direct et les codes lumineux de votre carte.
