---
title: Composants et montage
description: "Liste du matériel, options de batterie, montage sans soudure et boîtiers clipsables imprimés en 3D pour les timers de porte FPV DIY ESP32-C5 SlapRF."
weight: 2
---

Chaque timer de porte SlapRF sur batterie s'assemble à partir de composants du commerce sans aucune soudure ni PCB sur mesure, et se glisse dans un boîtier compact imprimé en 3D pensé pour le terrain.

{{< board-selector >}}

## Schéma de la carte

{{< board-only id="xiao_c5" >}}
Repérez sur ce schéma le port USB-C, la LED jaune d'état (`L`), le connecteur d'antenne U.FL, le bouton `BOOT` (`B`) et le bouton `RESET` (`R`) du XIAO ESP32-C5 :

{{< themed-image light="/images/xiao-c5-board-guide.jpg" dark="/images/xiao-c5-board-guide-dark.jpg" alt="Schéma de la carte Seeed Studio XIAO ESP32-C5" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Repérez sur ce schéma le port USB-C, le bouton `BOOT` en haut à gauche (`B`), le bouton `RESET` en haut à droite (`R`), la LED d'état RGB, le connecteur d'antenne externe `IPEX-1` (`U.FL`) et l'antenne céramique intégrée rouge du Waveshare ESP32-C5-Zero :

{{< themed-image light="/images/c5-zero-board-guide.jpg" dark="/images/c5-zero-board-guide-dark.jpg" alt="Schéma de la carte Waveshare ESP32-C5-Zero" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Repérez sur ce schéma le port USB-C, la LED d'état `RGB` (à gauche au-dessus de `RESET`), la LED de charge `CHG` (à droite au-dessus de `BOOT`), le bouton `BOOT`, le bouton `RESET` et la zone antenne (connecteur `IPEX-4` sur les modèles `-U`, ou antenne PCB intégrée sur le bord supérieur des modèles standard) :

{{< themed-image light="/images/c5-mini-kit-board-guide.jpg" dark="/images/c5-mini-kit-board-guide-dark.jpg" alt="Schéma de la carte Waveshare ESP32-C5-MINI-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Repérez sur ce schéma le port USB-C, la LED d'état `RGB` centrée (au-dessus du port USB-C), les LED `PWR` et `CHG` d'alimentation et de charge, le bouton `RESET` au centre gauche, le bouton `BOOT` au centre droit et la zone antenne (connecteur `IPEX-4` sur les modèles `-U`, ou antenne PCB intégrée sur le bord supérieur des modèles standard) :

{{< themed-image light="/images/c5-pico-board-guide.jpg" dark="/images/c5-pico-board-guide-dark.jpg" alt="Schéma de la carte Waveshare ESP32-C5-Pico" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Repérez sur ce schéma le port natif **`USB`** (à côté de `RST`), la LED d'état RGB (centrée entre les deux ports USB-C), le bouton `BOOT`, le bouton `RESET` (`RST`) et la zone antenne (connecteur `U.FL` `ANT1` sur les modèles `WROOM-1U`, ou antenne PCB intégrée sur les modèles `WROOM-1`) :

{{< themed-image light="/images/c5-wifi6-kit-board-guide.jpg" dark="/images/c5-wifi6-kit-board-guide-dark.jpg" alt="Schéma de la carte Waveshare ESP32-C5-WIFI6-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Repérez sur ce schéma le port supérieur **USB-C** (`USB & Power`), la LED rouge d'alimentation `5 V` (marquée `USER`), le bouton `BOOT`, le bouton `RESET`, les connecteurs jaunes **`PoE` + `5V/GND`**, la prise **Ethernet RJ45 `100 Mbps`** et le **connecteur d'antenne `IPEX-4` (`MHF4`)** du module `ESP32-C5` intégré :

{{< themed-image light="/images/p4-nano-wifi6-db-board-guide.jpg" dark="/images/p4-nano-wifi6-db-board-guide-dark.jpg" alt="Schéma de la carte Waveshare ESP32-P4-NANO-WIFI6-DB" >}}

Le pack `KIT-B` inclut le module enfichable **`PoE Module (C)`**, qui se branche sur les connecteurs jaunes `PoE` et `5V/GND` :

{{< themed-image light="/images/p4-nano-poe-module-guide.jpg" dark="/images/p4-nano-poe-module-guide-dark.jpg" alt="Schéma du module Waveshare KIT-B PoE Module (C)" >}}
{{< /board-only >}}

## Liste du matériel

{{< board-only id="xiao_c5 waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
Choisissez **Avec LiPo de terrain** si vous emportez déjà des batteries de vol de rechange, ou **Avec batterie externe USB** pour une alimentation USB-C autonome offrant 50 à 60 heures d'autonomie par charge.

{{< tabs >}}
  {{< tab name="Avec LiPo de terrain" >}}
  {{< board-only id="xiao_c5" >}}
| Composant | Rôle | Exemple de source | Coût est. |
| :--- | :--- | :--- | ---: |
| XIAO ESP32-C5 | Mesure le RSSI VTX en 5.8 GHz et communique via ESP-NOW, Bluetooth LE, Wi-Fi 2.4 GHz ou USB-C (antenne U.FL clipsable fournie). | [Seeed Studio](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html)<br/>[Amazon](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20) | \$6.90 |
| BEC USB-C 5 V | Abaisse la tension d'une LiPo 3S-6S en alimentation USB-C régulée à `5 V`. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[BEC XT60 USB-C](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Câble USB-C court | Câble USB-C court reliant la sortie du BEC `5 V` au XIAO ESP32-C5. | [USB-C court](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| Batterie LiPo 3S-6S | Toute batterie de vol XT60 de réserve de votre sac (`650 mAh` 3S alimente un timer pendant ~8 heures). | Batterie de vol de réserve | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_zero" >}}
| Composant | Rôle | Exemple de source | Coût est. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Zero | Mesure le RSSI VTX en 5.8 GHz et communique via ESP-NOW, Bluetooth LE, Wi-Fi 2.4 GHz ou USB-C (version sans broches soudées ; intègre une antenne céramique et une prise `IPEX-1`). | [Waveshare](https://www.waveshare.com/esp32-c5-zero.htm)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) | \$6.99 |
| Antenne IPEX-1 en option | Antenne autocollante FPC `IPEX-1` (`U.FL`) ou rallonge `SMA` `2.4 / 5.8 GHz` facultative pour étendre la portée en extérieur (inutile avec le boîtier `Ceramic` ; voir [Choix de la carte et de l'antenne](../board-and-antenna-selection/)). | [Antenne FPC IPEX-1](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20) | \$0 - \$6 |
| BEC USB-C 5 V | Adaptateur XT60 vers USB-C régulé à `5 V` (`>= 500 mA`) pour batteries LiPo 3S-6S. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[BEC XT60 USB-C](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Câble USB-C court | Câble USB-C court reliant la sortie du BEC `5 V` à l'ESP32-C5-Zero. | [USB-C court](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| Batterie LiPo 3S-6S | Toute batterie de vol XT60 de réserve de votre sac (`650 mAh` 3S alimente un timer pendant ~8 heures). | Batterie de vol de réserve | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_mini_kit" >}}
| Composant | Rôle | Exemple de source | Coût est. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-MINI-KIT | Mesure le RSSI VTX en 5.8 GHz et communique via ESP-NOW, Bluetooth LE, Wi-Fi 2.4 GHz ou USB-C (carte sans broches soudées ; choisissez la version antenne PCB ou `-U` à antenne externe `IPEX-4` selon [Choix de la carte et de l'antenne](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-mini-kit.htm)<br/>[Amazon](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20) | \$7.99 - \$13.79 |
| BEC USB-C 5 V | Adaptateur XT60 vers USB-C régulé à `5 V` (`>= 500 mA`) pour batteries LiPo 3S-6S. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[BEC XT60 USB-C](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Câble USB-C court | Câble USB-C court reliant la sortie du BEC `5 V` à l'ESP32-C5-MINI-KIT. | [USB-C court](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| Batterie LiPo 3S-6S | Toute batterie de vol XT60 de réserve de votre sac (`650 mAh` 3S alimente un timer pendant ~8 heures). | Batterie de vol de réserve | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_pico" >}}
| Composant | Rôle | Exemple de source | Coût est. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Pico | Mesure le RSSI VTX en 5.8 GHz et communique via ESP-NOW, Bluetooth LE, Wi-Fi 2.4 GHz ou USB-C (carte sans broches soudées ; choisissez la version antenne PCB ou `-U` à antenne externe `IPEX-4` selon [Choix de la carte et de l'antenne](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20) | \$9.99 - \$14.99 |
| BEC USB-C 5 V | Adaptateur XT60 vers USB-C régulé à `5 V` (`>= 500 mA`) pour batteries LiPo 3S-6S. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[BEC XT60 USB-C](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Câble USB-C court | Câble USB-C court reliant la sortie du BEC `5 V` à l'ESP32-C5-Pico. | [USB-C court](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| Batterie LiPo 3S-6S | Toute batterie de vol XT60 de réserve de votre sac (`650 mAh` 3S alimente un timer pendant ~8 heures). | Batterie de vol de réserve | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_wifi6_kit" >}}
| Composant | Rôle | Exemple de source | Coût est. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-WIFI6-KIT | Mesure le RSSI VTX en 5.8 GHz et communique via ESP-NOW, Bluetooth LE, Wi-Fi 2.4 GHz ou USB-C (carte sans broches soudées ; choisissez la version antenne PCB ou `-U` à antenne externe `U.FL` selon [Choix de la carte et de l'antenne](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20) | \$11.99 |
| BEC USB-C 5 V | Adaptateur XT60 vers USB-C régulé à `5 V` (`>= 500 mA`) pour batteries LiPo 3S-6S. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[BEC XT60 USB-C](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Câble USB-C court | Câble USB-C court reliant la sortie du BEC `5 V` au port **`USB`** (à côté de `RST`). | [USB-C court](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| Batterie LiPo 3S-6S | Toute batterie de vol XT60 de réserve de votre sac (`650 mAh` 3S alimente un timer pendant ~8 heures). | Batterie de vol de réserve | \$0 |
  {{< /board-only >}}
  {{< /tab >}}

  {{< tab name="Avec batterie externe USB" >}}
  {{< board-only id="xiao_c5" >}}
| Composant | Rôle | Exemple de source | Coût est. |
| :--- | :--- | :--- | ---: |
| XIAO ESP32-C5 | Mesure le RSSI VTX en 5.8 GHz et communique via ESP-NOW, Bluetooth LE, Wi-Fi 2.4 GHz ou USB-C (antenne U.FL clipsable fournie). | [Seeed Studio](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html)<br/>[Amazon](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20) | \$6.90 |
| Batterie externe USB-C 10,000 mAh | Alimente un timer pendant **50 à 60 heures** sur une charge complète (`37 Wh`), gère les faibles courants et inclut un **câble USB-C amovible** (aucun BEC ni câble supplémentaire requis). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_zero" >}}
| Composant | Rôle | Exemple de source | Coût est. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Zero | Mesure le RSSI VTX en 5.8 GHz et communique via ESP-NOW, Bluetooth LE, Wi-Fi 2.4 GHz ou USB-C (version sans broches soudées ; intègre une antenne céramique et une prise `IPEX-1`). | [Waveshare](https://www.waveshare.com/esp32-c5-zero.htm)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) | \$6.99 |
| Antenne IPEX-1 en option | Antenne autocollante FPC `IPEX-1` (`U.FL`) ou rallonge `SMA` `2.4 / 5.8 GHz` facultative pour étendre la portée en extérieur (inutile avec le boîtier `Ceramic` ; voir [Choix de la carte et de l'antenne](../board-and-antenna-selection/)). | [Antenne FPC IPEX-1](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20) | \$0 - \$6 |
| Batterie externe USB-C 10,000 mAh | Alimente un timer pendant **50 à 60 heures** sur une charge complète (`37 Wh`), gère les faibles courants et inclut un **câble USB-C amovible** (aucun BEC ni câble supplémentaire requis). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_mini_kit" >}}
| Composant | Rôle | Exemple de source | Coût est. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-MINI-KIT | Mesure le RSSI VTX en 5.8 GHz et communique via ESP-NOW, Bluetooth LE, Wi-Fi 2.4 GHz ou USB-C (carte sans broches soudées ; choisissez la version antenne PCB ou `-U` à antenne externe `IPEX-4` selon [Choix de la carte et de l'antenne](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-mini-kit.htm)<br/>[Amazon](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20) | \$7.99 - \$13.79 |
| Batterie externe USB-C 10,000 mAh | Alimente un timer pendant **50 à 60 heures** sur une charge complète (`37 Wh`), gère les faibles courants et inclut un **câble USB-C amovible** (aucun BEC ni câble supplémentaire requis). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_pico" >}}
| Composant | Rôle | Exemple de source | Coût est. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Pico | Mesure le RSSI VTX en 5.8 GHz et communique via ESP-NOW, Bluetooth LE, Wi-Fi 2.4 GHz ou USB-C (carte sans broches soudées ; choisissez la version antenne PCB ou `-U` à antenne externe `IPEX-4` selon [Choix de la carte et de l'antenne](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20) | \$9.99 - \$14.99 |
| Batterie externe USB-C 10,000 mAh | Alimente un timer pendant **50 à 60 heures** sur une charge complète (`37 Wh`), gère les faibles courants et inclut un **câble USB-C amovible** (aucun BEC ni câble supplémentaire requis). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_wifi6_kit" >}}
| Composant | Rôle | Exemple de source | Coût est. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-WIFI6-KIT | Mesure le RSSI VTX en 5.8 GHz et communique via ESP-NOW, Bluetooth LE, Wi-Fi 2.4 GHz ou USB-C (carte sans broches soudées ; choisissez la version antenne PCB ou `-U` à antenne externe `U.FL` selon [Choix de la carte et de l'antenne](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20) | \$11.99 |
| Batterie externe USB-C 10,000 mAh | Alimente un timer pendant **50 à 60 heures** sur une charge complète (`37 Wh`), gère les faibles courants et inclut un **câble USB-C amovible** branché sur le port **`USB`** (aucun BEC ni câble supplémentaire requis). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}
  {{< /tab >}}
{{< /tabs >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
| Composant | Rôle | Exemple de source | Coût est. |
| :--- | :--- | :--- | ---: |
| ESP32-P4-NANO-WIFI6-DB-KIT-B | Pack comprenant l'`ESP32-P4-NANO-WIFI6-DB`, le module enfichable `802.3af` `PoE Module (C)`, les entretoises M2 et l'antenne `IPEX-4` `2.4 / 5 GHz`. Un seul câble PoE se branche directement en `RJ45`. | [Waveshare (`KIT-B`)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB+PoE&tag=oneeyefpv-20) | \$25 - \$29 |
| Switch ou injecteur PoE 802.3af | Fournit l'alimentation filaire et le réseau Ethernet `100 Mbps` depuis la table des pilotes via un seul câble. | [Switch PoE](https://www.amazon.com/s?k=5+port+802.3af+poe+switch&tag=oneeyefpv-20)<br/>[Injecteur PoE](https://www.amazon.com/s?k=802.3af+poe+injector&tag=oneeyefpv-20) | \$15 - \$28 |
| Câble Cat5e ou Cat6 | Transporte alimentation et Ethernet entre la table des pilotes et la porte départ / arrivée (jusqu'à `100 m`). | [Cat6 extérieur](https://www.amazon.com/s?k=outdoor+cat6+ethernet+cable&tag=oneeyefpv-20) | \$10 - \$25 |
{{< /board-only >}}

<p class="doc-table-note">Les liens Amazon sont des liens affiliés qui soutiennent le développement de l'application SlapRF.</p>

{{< board-only id="xiao_c5" >}}
> [!IMPORTANT]
> Alimentez toujours le timer en `5 V` régulé via USB-C (ne branchez jamais la tension brute d'une LiPo directement sur la carte). Un XIAO ESP32-C5 consomme environ `90 à 120 mA` sous `5 V` : une LiPo 3S `650 mAh` alimente une porte pendant ~8 heures, et une batterie externe USB-C `10,000 mAh` (`37 Wh`) tient **50 à 60 heures** (si votre batterie externe se coupe automatiquement à faible courant, activez son mode faible intensité).
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
> [!IMPORTANT]
> Alimentez toujours le timer en `5 V` (`>= 500 mA`) régulé via USB-C (ne branchez jamais la tension brute d'une LiPo sur `5V` ou `3V3`). Un Waveshare ESP32-C5-Zero consomme environ `100 mA` en moyenne avec des pics d'émission `2.4 GHz` à `+20 dBm` jusqu'à `350 mA`, soit **50 à 60 heures** d'autonomie sur une batterie externe `10,000 mAh`.
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
> [!IMPORTANT]
> Alimentez toujours le timer en `5 V` (`>= 500 mA`) régulé via USB-C (ne branchez jamais une LiPo 3S-6S directement sur `BAT`, `5V` ou `3V3`). Un Waveshare ESP32-C5-MINI-KIT consomme environ `100 mA` en moyenne sous `5 V`, soit **50 à 60 heures** d'autonomie sur une batterie externe `10,000 mAh`.
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
> [!IMPORTANT]
> Alimentez toujours le timer en `5 V` (`>= 500 mA`) régulé via USB-C (ne branchez jamais une LiPo 3S-6S directement sur `BAT`, `VSYS` ou `3V3`). Un Waveshare ESP32-C5-Pico consomme environ `100 mA` en moyenne sous `5 V`, soit **50 à 60 heures** d'autonomie sur une batterie externe `10,000 mAh`.
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
> [!IMPORTANT]
> Alimentez toujours le timer en `5 V` (`>= 500 mA`) régulé via USB-C sur le port **`USB`** (ne branchez jamais la tension brute d'une LiPo sur `5V` ou `3V3`). Un Waveshare ESP32-C5-WIFI6-KIT consomme environ `100 mA` en moyenne sous `5 V`, soit **50 à 60 heures** d'autonomie sur une batterie externe `10,000 mAh`.
{{< /board-only >}}

### Exemples de budget par circuit

| Configuration | Cartes requises | Avec LiPo de terrain (réserve) | Avec batterie externe incluse |
| :--- | :--- | ---: | ---: |
| 1 porte sans fil | 1 Hub Bluetooth ou Wi-Fi (`H1`) | \$20 - \$36 | \$25 - \$34 |
| 1 porte filaire PoE | 1 `ESP32-P4-NANO-WIFI6-DB-KIT-B` | \$25 - \$29 | \$25 - \$29 |
| 3 portes sans fil | 1 Hub Bluetooth ou Wi-Fi (`H1`) + 2 Spokes (`T1`, `T2`) | \$60 - \$108 | \$75 - \$102 |
| 3 portes avec PoE filaire | 1 Hub PoE `ESP32-P4-NANO-WIFI6-DB-KIT-B` (`H1`) + 2 Spokes sans fil `ESP32-C5` (`T1`, `T2`) | \$65 - \$101 | \$75 - \$97 |

## Montage matériel

{{< board-only id="xiao_c5" >}}
Le schéma ci-dessous présente le montage d'un timer de porte XIAO ESP32-C5 avec un adaptateur USB-C `5 V` et une LiPo de réserve. Placez la carte et son antenne U.FL dans un boîtier imprimé en 3D (voir [Boîtiers recommandés](#boîtiers-recommandés)) pour les protéger des hélices, de la poussière et de l'herbe humide.

```mermaid
flowchart LR
    subgraph Power["Alimentation terrain"]
        LiPo["<b>LiPo 3S-6S</b><br/>Batterie de vol XT60"]
        BEC["<b>BEC USB-C 5V</b><br/>Régulateur de tension"]
    end

    subgraph Timer["Timer de porte SlapRF"]
        XIAO["<b>XIAO ESP32-C5</b><br/>Timer de porte 5.8 GHz"]
        Ant["<b>Antenne 2.4 / 5 GHz</b><br/>Bi-bande fournie"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"USB-C court"| XIAO
    XIAO ---|"U.FL clipsable"| Ant
```

{{% steps %}}

### Clipser l'antenne

Alignez bien à plat la fiche U.FL de l'antenne bi-bande (`2.4 / 5 GHz`) fournie au-dessus de l'embase dorée du XIAO ESP32-C5 et appuyez droit jusqu'au déclic.

{{< themed-image light="/images/xiao-c5-antenna.jpg" dark="/images/xiao-c5-antenna-dark.jpg" alt="Connecteur d'antenne U.FL du XIAO ESP32-C5" >}}

> [!WARNING]
> Clipsez toujours l'antenne U.FL avant de mettre la carte sous tension. Faire fonctionner la carte sans antenne dégrade à la fois la sensibilité VTX en 5.8 GHz et la portée radio en 2.4 GHz.

### Flasher le firmware

Branchez un seul XIAO ESP32-C5 à la fois en USB-C sur votre téléphone (application Android SlapRF) ou votre ordinateur et flashez son rôle depuis l'écran **Flasheur** ou la page [Flasher le firmware](../flashing/). Repérez chaque carte (`H1`, `T1`, `T2`, `T3`) avec une étiquette ou un marqueur pour une mise en place rapide sur le terrain.

### Brancher l'alimentation

Branchez une batterie LiPo 3S-6S sur votre BEC XT60 vers USB-C `5 V` et reliez le câble USB-C court (ou branchez directement une batterie externe USB-C `10,000 mAh` via son câble intégré). Posez le timer à plat au sol, centré au pied de la porte.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Le Waveshare ESP32-C5-Zero intègre à la fois une antenne céramique `2.4 / 5 GHz` et une prise dorée `IPEX-1` (`U.FL`) sélectionnée par logiciel lors du flash. Utilisez l'antenne céramique intégrée pour les montages indoor compacts (boîtier `Ceramic`), ou branchez une antenne externe `IPEX-1` FPC ou `SMA` `2.4 / 5.8 GHz` (boîtier `FPC-ANT` ou `SMA-ANT`) pour gagner en portée extérieure (voir [Choix de la carte et de l'antenne](../board-and-antenna-selection/)).

```mermaid
flowchart LR
    subgraph Power["Alimentation terrain"]
        LiPo["<b>LiPo 3S-6S</b><br/>Batterie de vol XT60"]
        BEC["<b>BEC USB-C 5V</b><br/>Adaptateur 500 mA+"]
    end

    subgraph Timer["Timer de porte SlapRF"]
        ZERO["<b>ESP32-C5-Zero</b><br/>Timer de porte 5.8 GHz"]
        Ant["<b>Céramique ou IPEX-1</b><br/>Choisie au flash"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"USB-C court"| ZERO
    ZERO ---|"Double sortie antenne"| Ant
```

{{% steps %}}

### Choisir la sortie d'antenne

Laissez la prise `IPEX-1` libre et sélectionnez **Céramique intégrée** lors du flash pour utiliser le boîtier plat `Ceramic`. Si vous montez le boîtier `FPC-ANT` ou `SMA-ANT`, appuyez droit une fiche `IPEX-1` (`U.FL`) `2.4 / 5.8 GHz` sur l'embase dorée jusqu'au déclic et sélectionnez **U.FL / IPEX externe** lors du flash.

{{< themed-image light="/images/c5-zero-antenna.jpg" dark="/images/c5-zero-antenna-dark.jpg" alt="Double sortie d'antenne du Waveshare ESP32-C5-Zero" >}}

> [!IMPORTANT]
> Faites correspondre le réglage du Flasheur à votre antenne physique. Choisir **U.FL / IPEX externe** bascule la radio hors de l'antenne céramique intégrée : ne sélectionnez jamais **U.FL / IPEX externe** si la prise `IPEX-1` est vide.

### Flasher le firmware

Branchez un seul Waveshare ESP32-C5-Zero à la fois en USB-C, ouvrez **Flasheur** (ou la page [Flasher le firmware](../flashing/?board=waveshare_c5_zero)), sélectionnez **Waveshare ESP32-C5-Zero** à l'étape 3, choisissez **Céramique intégrée** ou **U.FL / IPEX externe**, puis flashez son rôle (`H1` ou `T1`-`T6`).

### Brancher l'alimentation

Branchez une batterie LiPo 3S-6S sur votre BEC XT60 vers USB-C `5 V` (`>= 500 mA`) et reliez le câble USB-C court à l'ESP32-C5-Zero (ou branchez directement une batterie externe USB-C `10,000 mAh`). La LED d'état RGB s'allume en **vert fixe** sur un Hub prêt ou en **cyan fixe** sur un Spoke synchronisé.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Le modèle standard à antenne PCB `ESP32-C5-MINI-KIT` (boîtier `PCB-ANT`) et le modèle `-U` à antenne externe `ESP32-C5-MINI-KIT-U` (boîtier `FPC-ANT` ou `SMA-ANT`) utilisent exactement le même firmware SlapRF sans commutation logicielle d'antenne. Consultez [Choix de la carte et de l'antenne](../board-and-antenna-selection/) pour choisir la variante adaptée à votre circuit.

```mermaid
flowchart LR
    subgraph Power["Alimentation terrain"]
        LiPo["<b>LiPo 3S-6S</b><br/>Batterie de vol XT60"]
        BEC["<b>BEC USB-C 5V</b><br/>Adaptateur 500 mA+"]
    end

    subgraph Timer["Timer de porte SlapRF"]
        MINI["<b>ESP32-C5-MINI-KIT</b><br/>Timer de porte 5.8 GHz"]
        Ant["<b>PCB ou IPEX-4 (-U)</b><br/>Antenne 2.4 / 5 GHz"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"USB-C court"| MINI
    MINI ---|"Intégrée ou IPEX-4"| Ant
```

{{% steps %}}

### Préparer l'antenne

Sur la carte standard à antenne PCB, aucun câble n'est à brancher. Sur le modèle `-U` (`ESP32-C5-MINI-1U`), alignez bien à plat l'antenne bi-bande (`2.4 / 5 GHz`) `IPEX-4` (`MHF4`) ou la rallonge `SMA` sur la prise en haut à droite du module et appuyez droit jusqu'au déclic (`IPEX-4` mesure `1.5 mm` de diamètre, plus petit que `U.FL` / `IPEX-1`).

{{< themed-image light="/images/c5-mini-kit-antenna.jpg" dark="/images/c5-mini-kit-antenna-dark.jpg" alt="Connecteur d'antenne IPEX-4 du Waveshare ESP32-C5-MINI-KIT" >}}

### Flasher le firmware

Branchez un seul Waveshare ESP32-C5-MINI-KIT à la fois en USB-C, ouvrez **Flasheur** (ou la page [Flasher le firmware](../flashing/?board=waveshare_c5_mini_kit)), laissez **Carte C5** sur **Détection auto** (ou cliquez sur **Détecter** / sélectionnez **Waveshare ESP32-C5-MINI-KIT**), puis flashez son rôle (`H1` ou `T1`-`T6`).

### Brancher l'alimentation

Branchez une batterie LiPo 3S-6S sur votre BEC XT60 vers USB-C `5 V` (`>= 500 mA`) et reliez le câble USB-C court à l'ESP32-C5-MINI-KIT (ou branchez directement une batterie externe USB-C `10,000 mAh`). La LED d'état `RGB` (à gauche au-dessus de `RESET`) s'allume en **vert fixe** sur un Hub prêt ou en **cyan fixe** sur un Spoke synchronisé.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Le modèle standard à antenne PCB `ESP32-C5-Pico` (boîtier `PCB-ANT`) et le modèle `-U` à antenne externe `ESP32-C5-Pico-U` (boîtier `FPC-ANT` ou `SMA-ANT`) utilisent exactement le même firmware SlapRF sans commutation logicielle d'antenne. Consultez [Choix de la carte et de l'antenne](../board-and-antenna-selection/) pour choisir la variante adaptée à votre circuit.

```mermaid
flowchart LR
    subgraph Power["Alimentation terrain"]
        LiPo["<b>LiPo 3S-6S</b><br/>Batterie de vol XT60"]
        BEC["<b>BEC USB-C 5V</b><br/>Adaptateur 500 mA+"]
    end

    subgraph Timer["Timer de porte SlapRF"]
        PICO["<b>ESP32-C5-Pico</b><br/>Timer de porte 5.8 GHz"]
        Ant["<b>PCB ou IPEX-4 (-U)</b><br/>Antenne 2.4 / 5 GHz"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"USB-C court"| PICO
    PICO ---|"Intégrée ou IPEX-4"| Ant
```

{{% steps %}}

### Préparer l'antenne

Sur la carte standard à antenne PCB, aucun câble n'est à brancher. Sur le modèle `-U` (`ESP32-C5-MINI-1U`), alignez bien à plat l'antenne bi-bande (`2.4 / 5 GHz`) `IPEX-4` (`MHF4`) ou la rallonge `SMA` sur la prise en haut à droite du module et appuyez droit jusqu'au déclic (`IPEX-4` mesure `1.5 mm` de diamètre, plus petit que `U.FL` / `IPEX-1`).

{{< themed-image light="/images/c5-pico-antenna.jpg" dark="/images/c5-pico-antenna-dark.jpg" alt="Connecteur d'antenne IPEX-4 du Waveshare ESP32-C5-Pico" >}}

### Flasher le firmware

Branchez un seul Waveshare ESP32-C5-Pico à la fois en USB-C, ouvrez **Flasheur** (ou la page [Flasher le firmware](../flashing/?board=waveshare_c5_pico)), laissez **Carte C5** sur **Détection auto** (ou cliquez sur **Détecter** / sélectionnez **Waveshare ESP32-C5-Pico**), puis flashez son rôle (`H1` ou `T1`-`T6`).

### Brancher l'alimentation

Branchez une batterie LiPo 3S-6S sur votre BEC XT60 vers USB-C `5 V` (`>= 500 mA`) et reliez le câble USB-C court à l'ESP32-C5-Pico (ou branchez directement une batterie externe USB-C `10,000 mAh`). La LED d'état `RGB` centrée (au-dessus du port USB-C) s'allume en **vert fixe** sur un Hub prêt ou en **cyan fixe** sur un Spoke synchronisé.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Le modèle standard à antenne PCB `ESP32-C5-WIFI6-KIT` (boîtier `PCB-ANT`) et le modèle `-U` à antenne externe `ESP32-C5-WIFI6-KIT-N32R8-U` (boîtier `FPC-ANT` ou `SMA-ANT`) utilisent exactement le même firmware SlapRF sans commutation logicielle d'antenne. Consultez [Choix de la carte et de l'antenne](../board-and-antenna-selection/) pour choisir la variante adaptée à votre circuit.

```mermaid
flowchart LR
    subgraph Power["Alimentation terrain"]
        LiPo["<b>LiPo 3S-6S</b><br/>Batterie de vol XT60"]
        BEC["<b>BEC USB-C 5V</b><br/>Adaptateur 500 mA+"]
    end

    subgraph Timer["Timer de porte SlapRF"]
        KIT["<b>ESP32-C5-WIFI6-KIT</b><br/>Timer de porte 5.8 GHz"]
        Ant["<b>PCB ou U.FL (-U)</b><br/>Antenne 2.4 / 5 GHz"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"USB-C court (port USB)"| KIT
    KIT ---|"Intégrée ou U.FL"| Ant
```

{{% steps %}}

### Préparer l'antenne et vérifier le port USB

Sur la carte standard `WROOM-1` à antenne PCB, aucun câble n'est à brancher. Sur le modèle `-U` (`ESP32-C5-WROOM-1U`), alignez bien à plat l'antenne bi-bande (`2.4 / 5 GHz`) `U.FL` ou la rallonge `SMA` sur la prise dorée `ANT1` et appuyez droit jusqu'au déclic. Branchez toujours vos câbles USB-C sur le port marqué **`USB`** (à côté de **`RST`**), et non sur `UART`.

{{< themed-image light="/images/c5-wifi6-kit-antenna.jpg" dark="/images/c5-wifi6-kit-antenna-dark.jpg" alt="Connecteur d'antenne U.FL du Waveshare ESP32-C5-WIFI6-KIT" >}}

### Flasher le firmware

Branchez un seul Waveshare ESP32-C5-WIFI6-KIT à la fois via son port **`USB`** (à côté de **`RST`**), ouvrez **Flasheur** (ou la page [Flasher le firmware](../flashing/?board=waveshare_c5_wifi6_kit)), vérifiez que **Waveshare ESP32-C5-WIFI6-KIT** est sélectionné à l'étape 3, puis flashez son rôle (`H1` ou `T1`-`T6`).

### Brancher l'alimentation

Branchez une batterie LiPo 3S-6S sur votre BEC XT60 vers USB-C `5 V` (`>= 500 mA`) et reliez le câble USB-C court au port **`USB`** (à côté de **`RST`**) de l'ESP32-C5-WIFI6-KIT (ou branchez une batterie externe USB-C `10,000 mAh` sur le port **`USB`**). La LED RGB centrale (entre les deux ports USB-C) s'allume en **vert fixe** sur un Hub prêt ou en **cyan fixe** sur un Spoke synchronisé.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Consultez [Ethernet PoE](../poe-ethernet/#installation) pour le montage de l'antenne et du module PoE, le flash du firmware et la connexion réseau.
{{< /board-only >}}

## Boîtiers recommandés

{{< board-only id="xiao_c5" >}}
Rendez-vous sur [Boîtiers imprimés en 3D](../3d-printed-cases/?board=xiao_c5) pour prévisualiser et télécharger les boîtiers adaptés à cette carte.
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Rendez-vous sur [Boîtiers imprimés en 3D](../3d-printed-cases/?board=waveshare_c5_zero) pour prévisualiser et télécharger les boîtiers adaptés à cette carte.
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Rendez-vous sur [Boîtiers imprimés en 3D](../3d-printed-cases/?board=waveshare_c5_mini_kit) pour prévisualiser et télécharger les boîtiers adaptés à cette carte.
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Rendez-vous sur [Boîtiers imprimés en 3D](../3d-printed-cases/?board=waveshare_c5_pico) pour prévisualiser et télécharger les boîtiers adaptés à cette carte.
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Rendez-vous sur [Boîtiers imprimés en 3D](../3d-printed-cases/?board=waveshare_c5_wifi6_kit) pour prévisualiser et télécharger les boîtiers adaptés à cette carte.
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Rendez-vous sur [Boîtiers imprimés en 3D](../3d-printed-cases/?board=waveshare_p4_nano_wifi6_db) pour prévisualiser et télécharger les boîtiers adaptés à cette carte.
{{< /board-only >}}

## Placement sur le circuit

Posez chaque timer au sol, centré à la base de sa porte, avec l'antenne orientée vers le haut en direction de la trajectoire de vol. Éloignez la zone stands et les drones sous tension d'au moins 5 à 10 mètres des portes actives pour éviter que les VTX posés ne maintiennent un niveau RSSI élevé sur les canaux.

Sur les circuits techniques serrés où un couloir voisin passe juste à côté d'une porte, placer un timer USB filaire dans une coupelle métallique peu profonde ouverte sur le dessus (ou utiliser un [Boîtier blindé FSS 5.8 GHz](../fss-shield-box/) pour les timers sans fil) coupe les lobes RF latéraux afin que seuls les passages à la verticale déclenchent un pic.
