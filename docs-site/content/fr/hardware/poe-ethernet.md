---
title: Ethernet PoE
weight: 6
---

L'alimentation par Ethernet (PoE) achemine à la fois l'alimentation électrique et la liaison réseau filaire jusqu'à votre porte départ / arrivée via un seul câble réseau pouvant atteindre 100 mètres. Vous n'avez plus aucune batterie à recharger ni à remplacer sur la porte.

SlapRF utilise le pack [**Waveshare ESP32-P4-NANO-WIFI6-DB-KIT-B**](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556) pour les installations PoE filaires. Il réunit un port Ethernet, une radio ESP32-C5 5.8 GHz et un module PoE enfichable. Il se synchronise également sans fil avec des timers Spoke sur batterie placés sur les autres portes pour chronométrer les partiels.

{{< themed-image light="/images/slaprf-setup-poe.jpg" dark="/images/slaprf-setup-poe-dark.jpg" alt="Installation Ethernet PoE SlapRF" >}}

## Liste du matériel

La carte consomme moins de `2 W` : n'importe quel switch ou injecteur PoE standard `802.3af` suffit à alimenter la porte toute la journée.

| Composant | Rôle | Exemple de source | Coût est. |
| :--- | :--- | :--- | ---: |
| ESP32-P4-NANO-WIFI6-DB-KIT-B | Pack comprenant l'`ESP32-P4-NANO-WIFI6-DB`, le module enfichable `802.3af` `PoE Module (C)`, les entretoises M2 et l'antenne bi-bande `IPEX-4`. Un seul câble PoE se branche directement sur la prise `RJ45`. | [Waveshare (`KIT-B`)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB+PoE&tag=oneeyefpv-20)<br/>[Wiki de la carte](https://www.waveshare.com/wiki/ESP32-P4-NANO-WIFI6-DB) | \$25 - \$29 |
| Switch ou injecteur PoE 802.3af | Fournit l'alimentation et le réseau `100 Mbps` depuis la table des pilotes via un seul câble Ethernet. | [Switch PoE](https://www.amazon.com/s?k=5+port+802.3af+poe+switch&tag=oneeyefpv-20)<br/>[Injecteur PoE](https://www.amazon.com/s?k=802.3af+poe+injector&tag=oneeyefpv-20) | \$15 - \$28 |
| Câble Cat5e ou Cat6 | Relie en alimentation et Ethernet `100 Mbps` la table des pilotes à la porte départ / arrivée (jusqu'à `100 m`). | [Cat6 extérieur](https://www.amazon.com/s?k=outdoor+cat6+ethernet+cable&tag=oneeyefpv-20) | \$10 - \$25 |

<p class="doc-table-note">Les liens Amazon sont des liens affiliés qui soutiennent le développement de l'application SlapRF.</p>

## Installation

{{% steps %}}

### Monter l'antenne et le module PoE enfichable

Clipsez l'antenne autocollante `2.4 / 5 GHz` `IPEX-4` (`MHF4`) fournie sur le connecteur du module `ESP32-C5-MINI-1U` intégré. Enfoncez le **`PoE Module (C)`** sur le connecteur jaune `PoE` à 4 broches et le connecteur `5V/GND` à 2 broches, puis fixez-le avec les entretoises en laiton M2 fournies (voir [Composants et montage](../parts-and-assembly/?board=waveshare_p4_nano_wifi6_db) pour le repérage des connecteurs).

{{< themed-image light="/images/p4-nano-wifi6-db-antenna.jpg" dark="/images/p4-nano-wifi6-db-antenna-dark.jpg" alt="Connecteur d'antenne IPEX-4 du Waveshare ESP32-P4-NANO-WIFI6-DB" >}}

### Flasher le firmware Hub Ethernet

Branchez le port **USB-C** supérieur (`USB & Power`) de l'`ESP32-P4-NANO-WIFI6-DB` à votre ordinateur avec un câble de données USB-C. Cliquez sur **Ouvrir le Flasheur de Firmware** ci-dessous (qui présélectionne **Hub -> Carte P4 + C5 -> Ethernet**), puis cliquez sur **Flasher H1 en USB** :

{{< web-flasher role="poe_timer" >}}

Une fois l'écriture sur l'`ESP32-P4` terminée, laissez le câble USB-C branché pendant environ `10 à 15 secondes` afin que la carte mette automatiquement à jour son coprocesseur radio `ESP32-C5` intégré.

### Brancher le câble PoE à la porte

Débranchez le câble USB-C de programmation et branchez le câble Cat5e ou Cat6 issu de votre switch ou injecteur PoE `802.3af` directement sur la prise **RJ45** de la carte au pied de la porte départ / arrivée. Vérifiez que la LED rouge d'alimentation `USER` et les voyants de liaison RJ45 s'allument, puis ouvrez **Réseau** dans l'application SlapRF connectée au même réseau :

1. Réglez **Système de chronométrage** sur **`SlapRF (Network)`**.
2. Cliquez sur **Découvrir**, sélectionnez le Hub PoE détecté et cliquez sur **Connecter**.
3. Vérifiez que le Hub `H1` apparaît comme **Actif** avec les barres RSSI en direct.

{{% /steps %}}

## Adresses IP et Ethernet direct (`169.254.x.x`)

L'`ESP32-P4-NANO-WIFI6-DB` utilise DHCP par défaut et bascule automatiquement sur une adresse IP locale RFC 3927 (`169.254.x.x/16`) lorsqu'aucun routeur DHCP n'est présent sur le câble Ethernet :

| Configuration | IPv4 attribuée | Comment se connecter |
| :--- | :--- | :--- |
| **Routeur DHCP** | Sous-réseau du routeur (par exemple `192.168.1.x` ou `10.0.0.x`) | Cliquez sur **Découvrir** dans **Réseau** (`UDP :5480`), ou saisissez `<ip>:5480` manuellement. |
| **Câble direct** | **`169.254.x.x`** (`255.255.0.0` Auto-IP lien-local sans routeur ou via un switch PoE non administrable) | Cliquez sur **Découvrir** dans **Réseau**. Votre ordinateur ou adaptateur Ethernet USB-C s'attribue automatiquement une adresse `169.254.x.x` compatible après 5 à 15 secondes. |
| **IP statique** | IPv4 personnalisée (par exemple `192.168.10.50`) | Connectez-vous une première fois via **Découvrir**, ouvrez l'onglet de gestion Ethernet dans SlapRF, passez **Mode IPv4** sur **Statique**, puis cliquez sur **Enregistrer et appliquer**. |

> [!TIP]
> Une connexion via **`SlapRF (Network)`** ajoute un onglet matériel Ethernet (`#/poe`) dans la barre de navigation. Vous pouvez y consulter l'adresse IPv4 active et l'état de la liaison `100 Mbps`, attribuer une IPv4 statique permanente, redémarrer le coprocesseur radio `ESP32-C5` intégré ou redémarrer le Hub PoE à distance.
