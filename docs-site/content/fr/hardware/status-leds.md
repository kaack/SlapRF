---
title: Voyants LED d'état
description: "Guide visuel des clignotements et couleurs RGB pour les voyants d'état Hub et Spoke sur les timers de porte FPV SlapRF."
weight: 5
---

Chaque timer de porte SlapRF utilise sa LED intégrée pour indiquer d'un coup d'œil l'alimentation, la liaison sans fil et les éventuels défauts.

{{< board-selector >}}

{{< board-only id="xiao_c5" >}}
Le Seeed Studio XIAO ESP32-C5 dispose d'une seule LED jaune d'état à côté du port USB-C :

{{< themed-image light="/images/xiao-c5-led.jpg" dark="/images/xiao-c5-led-dark.jpg" alt="Emplacement de la LED d'état sur le Seeed Studio XIAO ESP32-C5" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Le Waveshare ESP32-C5-Zero dispose d'une LED RGB intégrée sous le bouton `R` sur le côté droit de la carte :

{{< themed-image light="/images/c5-zero-led.jpg" dark="/images/c5-zero-led-dark.jpg" alt="Emplacement de la LED RGB sur le Waveshare ESP32-C5-Zero" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Le Waveshare ESP32-C5-MINI-KIT dispose d'une LED d'état `RGB` intégrée à gauche du port USB-C, au-dessus de `RESET` :

{{< themed-image light="/images/c5-mini-kit-led.jpg" dark="/images/c5-mini-kit-led-dark.jpg" alt="Emplacement de la LED d'état RGB sur le Waveshare ESP32-C5-MINI-KIT" >}}

> [!NOTE]
> Ignorez la LED de charge **`CHG`** située à droite au-dessus de `BOOT`. Lisez l'état SlapRF sur la LED **`RGB`** située au-dessus de `RESET`.
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Le Waveshare ESP32-C5-Pico dispose d'une LED d'état `RGB` centrée juste au-dessus du port USB-C :

{{< themed-image light="/images/c5-pico-led.jpg" dark="/images/c5-pico-led-dark.jpg" alt="Emplacement de la LED d'état RGB sur le Waveshare ESP32-C5-Pico" >}}

> [!NOTE]
> Ignorez les voyants fixes rouge **`PWR`** et vert **`CHG`** à côté du port USB-C. Lisez l'état SlapRF sur la LED **`RGB`** centrée au-dessus du port USB-C.
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Le Waveshare ESP32-C5-WIFI6-KIT dispose d'une LED `RGB` intégrée centrée entre les ports `USB` et `UART` :

{{< themed-image light="/images/c5-wifi6-kit-led.jpg" dark="/images/c5-wifi6-kit-led-dark.jpg" alt="Emplacement de la LED RGB sur le Waveshare ESP32-C5-WIFI6-KIT" >}}

> [!NOTE]
> Ignorez les voyants fixes rouge **`PWR`** et vert **`CHG`**. Lisez l'état SlapRF sur la LED **`RGB`** centrée entre les deux ports USB-C.
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Le Waveshare ESP32-P4-NANO-WIFI6-DB dispose d'une **LED rouge d'alimentation `5 V`** (marquée `USER` à côté du port USB-C) et des **voyants de liaison et d'activité Ethernet RJ45**, sans LED RGB programmable :

{{< themed-image light="/images/p4-nano-wifi6-db-led.jpg" dark="/images/p4-nano-wifi6-db-led-dark.jpg" alt="Voyants d'alimentation et RJ45 du Waveshare ESP32-P4-NANO-WIFI6-DB" >}}

> [!NOTE]
> La LED rouge `USER` reste allumée fixe dès que la carte est alimentée en USB-C ou en PoE. Consultez l'état en direct du Hub, des Spokes et du coprocesseur radio dans les écrans **Réseau** et Ethernet de l'application SlapRF.
{{< /board-only >}}

## Fonctionnement normal

{{< board-only id="xiao_c5" >}}
{{< led-pattern
  id="hub-active"
  title="Hub prêt et actif"
  roles="Hub USB · Hub Wi-Fi · Hub Bluetooth connecté"
  summary="Un flash court de 70 ms toutes les 2.0 secondes"
  timing="70 ms ON · 1930 ms OFF (cycle de 2000 ms)"
  window="2000"
  pulses="0-70"
>}}
Le Hub (`H1`) a réussi son autocontrôle radio 5.8 GHz et est prêt à chronométrer. Sur un Hub USB ou Wi-Fi, ce signal démarre dès la mise sous tension. Sur un Hub Bluetooth, il apparaît dès que votre téléphone ou ordinateur appairé se connecte et s'authentifie en Bluetooth LE.
{{< /led-pattern >}}

{{< led-pattern
  id="spoke-joined"
  title="Spoke relié et synchronisé"
  roles="Spoke (T1 à T6)"
  summary="Double flash de 70 ms toutes les 2.0 secondes"
  timing="70 ms ON · 150 ms OFF · 70 ms ON · 1710 ms OFF (cycle de 2000 ms)"
  window="2000"
  pulses="0-70,220-290"
>}}
Le Spoke sans fil a accroché la balise ESP-NOW 2.4 GHz du Hub au cours des `2.5 s` écoulées, synchronisé son horloge et transmet ses balayages RSSI 5.8 GHz au Hub.
{{< /led-pattern >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
{{< led-pattern
  id="rgb-solid"
  color="green"
  title="Hub prêt et actif (vert fixe)"
  roles="Hub USB · Hub Wi-Fi · Hub Bluetooth connecté"
  summary="Vert fixe (allumé en continu)"
  timing="Vert fixe tant qu'il est prêt (zéro trafic sur le bus RMT pendant les balayages)"
  window="2000"
  pulses="solid"
>}}
Le Hub (`H1`) a réussi son autocontrôle radio 5.8 GHz et est prêt à chronométrer. Sur un Hub USB ou Wi-Fi, le vert fixe s'allume dès le démarrage. Sur un Hub Bluetooth, le vert fixe s'allume dès que votre téléphone ou ordinateur appairé se connecte et s'authentifie.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-solid"
  color="cyan"
  title="Spoke relié et synchronisé (cyan fixe)"
  roles="Spoke (T1 à T6)"
  summary="Cyan fixe (allumé en continu)"
  timing="Cyan fixe tant qu'il reçoit la balise du Hub"
  window="2000"
  pulses="solid"
>}}
Le Spoke sans fil a accroché la balise ESP-NOW 2.4 GHz du Hub au cours des `2.5 s` écoulées, synchronisé son créneau TDMA et transmet ses balayages RSSI 5.8 GHz. Le cyan fixe permet de distinguer immédiatement les Spokes du Hub (`H1`) en vert fixe.
{{< /led-pattern >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
| Voyant matériel / écran | État normal |
| :--- | :--- |
| **LED rouge d'alimentation (`USER`)** | **Rouge fixe** dès que le `5 V` est fourni par PoE `802.3af` (module PoE `KIT-B`) ou `USB-C`. |
| **Voyants de liaison et d'activité RJ45** | **Liaison fixe + clignotement d'activité** lorsqu'il est relié à un switch PoE, un routeur ou un port Ethernet `100 Mbps`. |
| **Application SlapRF (`Réseau` et `#/poe`)** | Affiche le Hub `H1` **Actif** avec barres RSSI en direct, liaison `100 Mbps`, adresse IPv4 et coprocesseur `ESP32-C5` intégré en ligne (`Online`). |
{{< /board-only >}}

## Appairage et recherche

{{< board-only id="xiao_c5" >}}
{{< led-pattern
  id="ble-pairing"
  title="Hub Bluetooth : mode d'appairage (libre)"
  roles="Hub Bluetooth"
  summary="Double clignotement rapide toutes les 1.0 seconde"
  timing="80 ms ON · 100 ms OFF · 80 ms ON · 740 ms OFF (cycle de 1000 ms)"
  window="2000"
  pulses="0-80,180-260,1000-1080,1180-1260"
>}}
Le Hub Bluetooth n'est encore lié à aucun appareil et attend son premier appairage. Ouvrez **Réseau** dans l'application SlapRF et connectez-vous : le premier appareil connecté réserve le Hub afin qu'aucun spectateur à proximité ne puisse prendre le contrôle de votre timer sur le terrain.
{{< /led-pattern >}}

{{< led-pattern
  id="waiting-1hz"
  title="En attente de liaison (clignotement lent 1 Hz)"
  roles="Spoke en recherche · Hub Bluetooth appairé déconnecté"
  summary="Clignotement régulier à 1 Hz (rapport cyclique 50%)"
  timing="500 ms ON · 500 ms OFF (cycle de 1000 ms)"
  window="2000"
  pulses="0-500,1000-1500"
>}}
Sur un Spoke (`T1`-`T6`), la carte recherche un Hub en ESP-NOW 2.4 GHz. Sur un Hub Bluetooth réservé (`H1`), la carte émet en Bluetooth LE et attend la reconnexion de son téléphone ou ordinateur appairé.
{{< /led-pattern >}}

{{< led-pattern
  id="boot-reset"
  title="Effacer l'appairage Bluetooth (maintenir BOOT 3.0 s)"
  roles="Hub Bluetooth"
  summary="Fixe pendant l'appui sur BOOT -> rafale rapide de 800 ms -> mode d'appairage"
  timing="Maintenir BOOT 3.0 s (fixe) -> rafale 60 ms ON / 60 ms OFF (800 ms) -> mode d'appairage"
  window="4800"
  pulses="300-3000,3060-3120,3180-3240,3300-3360,3420-3480,3540-3600,3660-3720,3800-3880,3980-4060"
>}}
Pour associer un Hub Bluetooth réservé à un autre téléphone ou ordinateur, maintenez le bouton `BOOT` sous tension. La LED jaune reste allumée fixe pendant l'appui, émet une rafale rapide de `800 ms` à `3.0 s` lorsque la clé hôte est effacée, puis passe en mode d'appairage.
{{< /led-pattern >}}

{{< themed-image light="/images/xiao-c5-boot.jpg" dark="/images/xiao-c5-boot-dark.jpg" alt="Emplacement du bouton BOOT sur le Seeed Studio XIAO ESP32-C5" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
{{< led-pattern
  id="rgb-2hz"
  color="blue"
  title="Hub Bluetooth : mode d'appairage (clignotement bleu 2 Hz)"
  roles="Hub Bluetooth"
  summary="Clignotement bleu à 2 Hz (250 ms ON · 250 ms OFF)"
  timing="250 ms ON · 250 ms OFF (cycle de 500 ms)"
  window="2000"
  pulses="0-250,500-750,1000-1250,1500-1750"
>}}
Le Hub Bluetooth n'est encore lié à aucun appareil et attend son premier appairage. Ouvrez **Réseau** dans l'application SlapRF et connectez-vous : la LED passe au vert fixe une fois le Hub réservé.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-1hz"
  color="amber"
  title="En attente de liaison (clignotement ambre 1 Hz)"
  roles="Spoke en recherche · Hub Bluetooth appairé déconnecté"
  summary="Clignotement lent ambre à 1 Hz (500 ms ON · 500 ms OFF)"
  timing="500 ms ON · 500 ms OFF (cycle de 1000 ms)"
  window="2000"
  pulses="0-500,1000-1500"
>}}
Sur un Spoke (`T1`-`T6`), la carte recherche le Hub `H1` en ESP-NOW 2.4 GHz (puis passe au cyan fixe une fois reliée). Sur un Hub Bluetooth réservé (`H1`), la carte émet en Bluetooth LE en attendant son téléphone ou ordinateur appairé (puis passe au vert fixe à la reconnexion).
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-boot-reset"
  color="blue"
  title="Effacer l'appairage Bluetooth (maintenir BOOT 3.0 s)"
  roles="Hub Bluetooth"
  summary="Bleu fixe pendant l'appui sur BOOT -> rafale bleue de 800 ms -> appairage 2 Hz"
  timing="Maintenir BOOT 3.0 s (bleu fixe) -> rafale 60 ms ON / 60 ms OFF (800 ms) -> mode d'appairage"
  window="4800"
  pulses="300-3000,3060-3120,3180-3240,3300-3360,3420-3480,3540-3600,3660-3720,3800-3880,3980-4060"
>}}
Pour associer un Hub Bluetooth réservé à un autre téléphone ou ordinateur, maintenez le bouton `BOOT` sous tension. La LED RGB s'allume en bleu fixe pendant l'appui, émet une rafale bleue rapide à `3.0 s` lorsque la clé hôte est effacée, puis passe au clignotement bleu `2 Hz` d'appairage.
{{< /led-pattern >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{< themed-image light="/images/c5-zero-boot.jpg" dark="/images/c5-zero-boot-dark.jpg" alt="Emplacement du bouton BOOT sur le Waveshare ESP32-C5-Zero" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
{{< themed-image light="/images/c5-mini-kit-boot.jpg" dark="/images/c5-mini-kit-boot-dark.jpg" alt="Emplacement du bouton BOOT sur le Waveshare ESP32-C5-MINI-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
{{< themed-image light="/images/c5-pico-boot.jpg" dark="/images/c5-pico-boot-dark.jpg" alt="Emplacement du bouton BOOT sur le Waveshare ESP32-C5-Pico" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
{{< themed-image light="/images/c5-wifi6-kit-boot.jpg" dark="/images/c5-wifi6-kit-boot-dark.jpg" alt="Emplacement du bouton BOOT sur le Waveshare ESP32-C5-WIFI6-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Lorsqu'il est flashé en **Hub Bluetooth**, l'`ESP32-P4-NANO-WIFI6-DB` s'annonce automatiquement pour l'appairage dès le démarrage (sans clignotement LED). Pour effacer un lien Bluetooth enregistré et l'associer à un autre téléphone ou ordinateur, cliquez sur **Oublier l'appareil** dans **Réseau** pendant la connexion, ou reflashez la carte dans **Flasheur**.

{{< themed-image light="/images/p4-nano-wifi6-db-boot.jpg" dark="/images/p4-nano-wifi6-db-boot-dark.jpg" alt="Emplacement du bouton BOOT sur le Waveshare ESP32-P4-NANO-WIFI6-DB" >}}
{{< /board-only >}}

## Diagnostic et défauts

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Comme l'`ESP32-P4-NANO-WIFI6-DB` ne possède pas de LED RGB programmable, consultez les informations de diagnostic directement dans l'application SlapRF :

| Écran | Informations affichées |
| :--- | :--- |
| **Réseau (`SlapRF (Network)` / `USB`)** | Barres RSSI `5.8 GHz` en direct, badge en ligne du Hub `H1` et Spokes sans fil synchronisés (`T1` à `T6`). |
| **Ethernet / PoE (`#/poe`)** | État de la liaison Ethernet `100 Mbps`, adresse IPv4 active (`DHCP`, `169.254.x.x` ou Statique), état du coprocesseur `ESP32-C5` intégré (`Online` / `Updating`) et boutons de redémarrage en un clic du coprocesseur ou du Hub PoE. |
| **Debug (`#/debug`)** | Balayage du spectre Raceband `5.8 GHz` en direct, vue en cascade et télémétrie brute de console (`STATUS?`, `BRIDGE?`). |
{{< /board-only >}}

{{< board-only id="xiao_c5" >}}
{{< led-pattern
  id="identify"
  title="Identifier le timer (repérer ma porte)"
  roles="Toutes les cartes"
  summary="3 flashs rapides de 50 ms suivis d'une pause de 350 ms"
  timing="3 x (50 ms ON · 50 ms OFF) + 300 ms d'extinction supplémentaire (cycle de 600 ms)"
  window="2000"
  pulses="0-50,100-150,200-250,600-650,700-750,800-850,1200-1250,1300-1350,1400-1450,1800-1850,1900-1950"
>}}
Déclenché lorsque vous cliquez sur **Identifier** sur un timer dans l'interface SlapRF pour repérer à quelle carte physique correspondent `H1`, `T1` ou `T2`. La pause de `350 ms` entre les salves de 3 flashs le distingue du stroboscope continu de défaut à `10 Hz`.
{{< /led-pattern >}}

{{< led-pattern
  id="diag-5hz"
  title="Flux spectre en direct / debug actif (5 Hz)"
  roles="Toutes les cartes"
  summary="Clignotement rapide régulier à 5 Hz"
  timing="100 ms ON · 100 ms OFF (cycle de 200 ms)"
  window="2000"
  pulses="0-100,200-300,400-500,600-700,800-900,1000-1100,1200-1300,1400-1500,1600-1700,1800-1900"
>}}
Indique qu'un flux de diagnostic `LIVE` ou un balayage de spectre large bande 5.8 GHz `SCAN LIVE` est actif sur la console USB, Wi-Fi ou Bluetooth.
{{< /led-pattern >}}

{{< led-pattern
  id="fault-10hz"
  title="Défaut d'autocontrôle radio 5.8 GHz (10 Hz)"
  roles="Toutes les cartes"
  summary="Stroboscope rapide continu à 10 Hz (sans pause)"
  timing="50 ms ON · 50 ms OFF continu (cycle de 100 ms)"
  window="2000"
  pulses="0-50,100-150,200-250,300-350,400-450,500-550,600-650,700-750,800-850,900-950,1000-1050,1100-1150,1200-1250,1300-1350,1400-1450,1500-1550,1600-1650,1700-1750,1800-1850,1900-1950"
>}}
La chaîne radio 5.8 GHz de l'ESP32-C5 a échoué à son contrôle au démarrage ou en fonctionnement (`!rf_ok`). Débranchez l'alimentation pendant 5 secondes, vérifiez la stabilité de l'alimentation `5 V` et reflashez la dernière version du firmware SlapRF si le clignotement persiste.
{{< /led-pattern >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
{{< led-pattern
  id="rgb-5hz"
  color="white"
  title="Identifier le timer (stroboscope blanc vif 5 Hz)"
  roles="Toutes les cartes"
  summary="Stroboscope blanc vif à 5 Hz (100 ms ON · 100 ms OFF)"
  timing="100 ms ON · 100 ms OFF (cycle de 200 ms)"
  window="2000"
  pulses="0-100,200-300,400-500,600-700,800-900,1000-1100,1200-1300,1400-1500,1600-1700,1800-1900"
>}}
Déclenché lorsque vous cliquez sur **Identifier** sur un timer dans l'interface SlapRF pour repérer à distance quel timer de porte correspond à `H1`, `T1` ou `T2` sur le terrain.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-2hz"
  color="purple"
  title="Flux spectre en direct / debug actif (clignotement violet 2 Hz)"
  roles="Toutes les cartes"
  summary="Clignotement violet à 2 Hz (250 ms ON · 250 ms OFF)"
  timing="250 ms ON · 250 ms OFF (cycle de 500 ms)"
  window="2000"
  pulses="0-250,500-750,1000-1250,1500-1750"
>}}
Indique qu'un flux de diagnostic `LIVE` ou un balayage de spectre large bande 5.8 GHz `SCAN LIVE` est actif sur la console USB, Wi-Fi ou Bluetooth.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-5hz"
  color="red"
  title="Défaut d'autocontrôle radio 5.8 GHz (clignotement rouge 5 Hz)"
  roles="Toutes les cartes"
  summary="Clignotement rapide rouge à 5 Hz (100 ms ON · 100 ms OFF)"
  timing="100 ms ON · 100 ms OFF continu (cycle de 200 ms)"
  window="2000"
  pulses="0-100,200-300,400-500,600-700,800-900,1000-1100,1200-1300,1400-1500,1600-1700,1800-1900"
>}}
La chaîne radio 5.8 GHz de l'ESP32-C5 a échoué à son contrôle au démarrage ou en fonctionnement (`!rf_ok`). Débranchez l'alimentation pendant 5 secondes, branchez une source régulée `5 V / 500 mA` et reflashez la dernière version du firmware SlapRF si le clignotement rouge persiste.
{{< /led-pattern >}}
{{< /board-only >}}
