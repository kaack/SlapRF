---
title: Timers tiers (FPVGate, RotorHazard et LapRF)
linkTitle: Timers tiers
weight: 6
audience: [practice_directors, race_directors]
---

Connectez SlapRF App à des timers FPVGate, RotorHazard ou ImmersionRC LapRF 8-Way en Wi-Fi, Ethernet ou USB en conservant le firmware actuel de votre timer.

## Choisir votre mode

Ouvrez **Réseau** dans l'application SlapRF et sélectionnez votre matériel dans le menu déroulant **Système de chronométrage** :

| Option du menu | Connexion | Matériel et cas d'usage |
| :--- | :--- | :--- |
| **FPVGate (Network)** | Wi-Fi ou Ethernet | [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO) ou timer DIY S3 en Wi-Fi ou Ethernet sur toute plateforme. |
| **FPVGate (USB Net)** | USB-C du S3 (`RNDIS`) | [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO) ou timer DIY S3 branché sous Windows ou Linux via le port USB-C **S3**. |
| **FPVGate (USB Serial)** | USB série | Carte réceptrice [FPVGate C5MK Standalone](https://fpvgate.xyz/c5.html) branchée en USB-C sur un ordinateur ou un téléphone Android sans carte S3. |
| **RotorHazard (Network)** | Wi-Fi ou Ethernet | Serveur RotorHazard complet sur le réseau local. |
| **RotorHazard (USB)** | USB série | Carte nœud RotorHazard autonome branchée directement en USB sans Raspberry Pi. |
| **LapRF 8-Way (Network)** | Ethernet LAN | Boîtier ImmersionRC LapRF 8-Way branché sur un routeur de terrain ou un switch réseau. |
| **LapRF 8-Way (USB)** | USB série | Boîtier ImmersionRC LapRF 8-Way branché directement en USB sur votre téléphone ou ordinateur. |

> [!NOTE]
> Tant qu'un timer est connecté, le menu **Système de chronométrage** est verrouillé afin d'éviter tout changement de mode accidentel en cours de session. Cliquez sur **Déconnecter** à côté du menu pour changer de système.

## Configuration FPVGate

{{< tabs >}}
  {{< tab name="FPVGate (Réseau)" >}}
  ### FPVGate (Network)

  Utilisez **FPVGate (Network)** pour connecter des timers [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO) et FPVGate S3 DIY en Wi-Fi ou Ethernet sous Windows, macOS, Linux, iOS ou Android. SlapRF se connecte directement à l'interface HTTP + Server-Sent Events (SSE) `/api/rh/*` du timer sans serveur RotorHazard.

  1. Connectez votre appareil hôte au réseau du timer selon l'une de ces trois méthodes :
     - **Point d'accès Wi-Fi du timer** : rejoignez le réseau Wi-Fi du timer (`FPVGate_xxxx`) depuis votre ordinateur portable, téléphone ou tablette. Le timer écoute sur `192.168.4.1`. Vous pouvez l'alimenter avec une batterie externe USB tout en chronométrant en Wi-Fi.
     - **Réseau Wi-Fi de terrain** : connectez un ou plusieurs timers FPVGate en mode Station à un routeur Wi-Fi partagé sur le terrain afin de relier plusieurs timers simultanément pour les partiels par secteur (`192.168.1.x`).
     - **Ethernet (`S3-ETH`)** : branchez un timer `Waveshare ESP32-S3-ETH` sur votre switch LAN ou le port Ethernet de l'ordinateur. Avec un routeur, le timer reçoit une adresse DHCP (`192.168.x.x`). Sur un câble Ethernet direct ou un switch PoE non administré sans serveur DHCP, le timer s'attribue automatiquement une adresse Link-Local **`169.254.x.x`** (ou `192.168.8.1` en repli) et répond en mDNS sur `fpvgate.local`.
  2. Ouvrez **Réseau** et sélectionnez **FPVGate (Network)** dans **Système de chronométrage**.
  3. Cliquez sur **Découvrir** pour scanner automatiquement `192.168.4.1`, `192.168.8.1`, `fpvgate.local`, les liaisons Ethernet `169.254.x.x` et votre sous-réseau LAN, ou saisissez l'adresse IP du timer et cliquez sur **Connecter**.
  4. Vérifiez que la carte du timer affiche `10-bit C5 · 8 nodes` (pour [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO)) ou `RX5808 · 1 node`, une horloge `Synchronisé` à la microseconde et les barres RSSI `0`-`255` en direct (flux `20 Hz` avec maintien de crête).
  5. Facultatif : activez **LED/Audio du timer** sur la carte du timer pour répercuter les départs et arrêts de course SlapRF sur les LED WS2812, le haut-parleur et l'écran LCD intégrés du timer.
  {{< /tab >}}
  {{< tab name="FPVGate (USB Net)" >}}
  ### FPVGate (USB Net)

  Utilisez **FPVGate (USB Net)** lorsque vous branchez un câble de données USB-C sur le port USB-C **S3** d'un timer [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO) ou FPVGate S3 DIY sous **Windows** ou **Linux**. Le firmware S3 expose automatiquement une interface Ethernet USB (`RNDIS`), sans adresse IP à saisir.

  1. Branchez un câble de données USB-C sur le port USB-C **S3** du timer et reliez-le à votre ordinateur Windows ou Linux.
  2. Ouvrez **Réseau** et sélectionnez **FPVGate (USB Net)** dans **Système de chronométrage**.
  3. Cliquez sur **Connecter USB**.
  4. Vérifiez que la carte du timer affiche `USB Net`, `10-bit C5 · 8 nodes` (ou `RX5808 · 1 node`), une horloge `Synchronisé` à la microseconde et les barres RSSI `0`-`255` en direct.

  > [!NOTE]
  > macOS, iOS et Android n'intègrent pas de pilote natif pour le réseau USB `RNDIS` du S3. Sur ces plateformes, alimentez le timer en USB si vous le souhaitez, rejoignez son réseau Wi-Fi (`FPVGate_xxxx`) et sélectionnez **FPVGate (Network)**.
  {{< /tab >}}
  {{< tab name="FPVGate (USB Série)" >}}
  ### FPVGate (USB Serial)

  Utilisez **FPVGate (USB Serial)** pour vous connecter directement à une carte réceptrice [FPVGate C5MK Standalone](https://fpvgate.xyz/c5.html) ([XIAO C5](https://fpvgate.xyz/shop?id=SeedStudio+XIAO+C5)) (ou au port USB-C **C5** d'un [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO) sous firmware NodeMode) via le protocole série binaire `API 36`.

  1. Branchez un câble de données USB-C sur le port USB-C **C5** de la carte.
  2. Ouvrez **Réseau** et sélectionnez **FPVGate (USB Serial)** dans **Système de chronométrage**.
  3. Cliquez sur **Connecter USB** à côté du menu déroulant et choisissez le port série.
  4. Vérifiez que la carte de l'appareil affiche `Connecté`, le nombre de nœuds, le RTT série et les barres RSSI `0`-`255` en direct. Vous pouvez aussi lancer des balayages de spectre `5180`-`5945 MHz` et des vues en cascade dans **Débogage**.
  {{< /tab >}}
{{< /tabs >}}

## Configuration RotorHazard

{{< tabs >}}
  {{< tab name="RotorHazard (Réseau)" >}}
  ### RotorHazard (Network)

  Utilisez **RotorHazard (Network)** lorsque votre timer RotorHazard repose sur un hôte Raspberry Pi en Wi-Fi ou Ethernet.

  1. Ouvrez **Réseau** et sélectionnez **RotorHazard (Network)** dans **Système de chronométrage**.
  2. Cliquez sur **Connecter** à côté du menu déroulant pour rechercher sur le réseau local les serveurs RotorHazard sur le port `5000`, ou saisissez manuellement l'IP et le port du serveur (par exemple `192.168.1.101` et `5000`).
  3. À l'ouverture de la fenêtre de connexion, saisissez l'identifiant et le mot de passe administrateur RotorHazard (`admin` / `rotorhazard` par défaut) puis cliquez sur **Se connecter**.
  4. Vérifiez que la carte de l'appareil affiche `Admin`, les barres RSSI `0`-`255` en direct et la synchronisation d'horloge. Attribuez les canaux VTX des pilotes dans **Pilotes** (ou dans une manche de **Course**) et volez en **Entraînement** ou en **Courses**.
  {{< /tab >}}
  {{< tab name="RotorHazard (USB)" >}}
  ### RotorHazard (USB)

  Utilisez **RotorHazard (USB)** lorsque vous branchez une carte nœud série RotorHazard autonome (protocole série binaire `API 36`, 1 à 8 récepteurs RX5808) directement sur votre ordinateur ou téléphone Android en USB-C.

  1. Branchez la carte nœud RotorHazard sur votre appareil hôte avec un câble de données USB.
  2. Ouvrez **Réseau** et sélectionnez **RotorHazard (USB)** dans **Système de chronométrage**.
  3. Cliquez sur **Connecter USB** à côté du menu, laissez **Débit en bauds** sur `Auto (115200 / 921600)` (ou sélectionnez `115200` / `921600`) et choisissez le port série.
  4. Vérifiez que la carte affiche `Connecté`, le nombre de nœuds, le RTT série et les barres RSSI `0`-`255` en direct. Vous pouvez aussi lancer des balayages de spectre `5180`-`5945 MHz` et des vues en cascade dans **Débogage**.
  {{< /tab >}}
{{< /tabs >}}

## Configuration LapRF 8-Way

{{< tabs >}}
  {{< tab name="LapRF 8-Way (Réseau)" >}}
  ### LapRF 8-Way (Network)

  Utilisez **LapRF 8-Way (Network)** lorsque votre boîtier LapRF 8-Way est connecté au même routeur Wi-Fi ou switch Ethernet que votre ordinateur portable, Raspberry Pi ou téléphone.

  1. Ouvrez **Réseau** et sélectionnez **LapRF 8-Way (Network)** dans **Système de chronométrage**.
  2. Cliquez sur **Connecter** à côté du menu pour découvrir les boîtiers allumés sur `TCP :5403`, ou saisissez manuellement l'adresse IP (`192.168.1.2` par défaut) et le port (`5403`).
  3. Vérifiez que la carte du timer affiche la tension d'alimentation, l'horloge `Synchronisé` et les barres RSSI `300`-`3500` en direct sur les 8 emplacements récepteurs. SlapRF envoie automatiquement les fréquences et les seuils des pilotes au démarrage d'une session ou d'une manche.
  {{< /tab >}}
  {{< tab name="LapRF 8-Way (USB)" >}}
  ### LapRF 8-Way (USB)

  Utilisez **LapRF 8-Way (USB)** lorsque vous branchez un boîtier LapRF 8-Way directement en USB (`115200` bauds série CDC) sur votre ordinateur portable, Raspberry Pi ou téléphone Android. Le LapRF 8-Way nécessite toujours une alimentation externe `10 V`-`25 V` DC sur son entrée XT60 pour alimenter ses récepteurs RF `5.8 GHz`.

  1. Alimentez le LapRF 8-Way avec une batterie LiPo sur la prise XT60 et reliez son port USB à votre appareil hôte.
  2. Ouvrez **Réseau** et sélectionnez **LapRF 8-Way (USB)** dans **Système de chronométrage**.
  3. Cliquez sur **Connecter USB** à côté du menu et sélectionnez le port série du LapRF.
  4. Vérifiez que la carte du timer affiche la tension d'alimentation, l'horloge `Synchronisé` et les mesures RSSI en direct sur les 8 emplacements.
  {{< /tab >}}
{{< /tabs >}}

## Pistes multi-timers et partiels par secteur

La plupart des clubs placent un timer 8 canaux FPVGate, RotorHazard ou LapRF 8-Way sur la porte Départ / Arrivée. Si vous connectez simultanément au moins deux timers FPVGate, RotorHazard ou LapRF, ouvrez votre session d'**Entraînement** ou votre espace **Course**, sélectionnez l'onglet **Piste** et glissez chaque boîtier sur la ligne de piste dans l'ordre de vol pour enregistrer les partiels `S1`, `S2` et `S3`. Pour installer des portes partielles sans câble sur tout un terrain sans tirer de réseau LAN jusqu'à chaque porte, utilisez des [timers DIY SlapRF](../../hardware/parts-and-assembly/) sur batterie.

## Émulateur LapRF 8-Way

Lorsque vous chronométrez avec du matériel DIY SlapRF, FPVGate ou RotorHazard sous Windows, macOS, Linux ou Android, ouvrez **Réglages -> Émulateur LapRF 8-Way** pour héberger un serveur local ImmersionRC LapRF 8-Way sur `TCP :5403`. Les logiciels de course tiers compatibles LapRF (comme LiveTime) et les incrustations vidéo de diffusion peuvent se connecter au port `5403` pour recevoir en direct les passages détectés par SlapRF. L'émulateur est automatiquement masqué tant que **LapRF 8-Way (Network)** ou **LapRF 8-Way (USB)** est actif afin d'éviter toute boucle sur le port `5403`.
