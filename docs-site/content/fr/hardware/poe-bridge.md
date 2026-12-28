---
title: Pont Ethernet PoE
sidebar:
  exclude: true
excludeSearch: true
build:
  list: never
prev: false
next: false
---

Associe un Hub USB `ESP32-C5` autonome (`H1`) à un pont Waveshare `ESP32-P4-WIFI6-POE-ETH` (`SKU 32832`) au pied de la porte départ / arrivée jusqu'à `100 m` (`328 ft`) via Ethernet PoE `802.3af`.

{{< themed-image light="/images/slaprf-setup-poe-bridge.jpg" dark="/images/slaprf-setup-poe-bridge-dark.jpg" alt="Installation du Pont Ethernet PoE SlapRF" >}}

## Liste du matériel

| Composant | Rôle | Exemple de source | Coût est. |
| :--- | :--- | :--- | ---: |
| ESP32-P4-WIFI6-POE-ETH | Relie le Hub `H1` en USB-A au réseau Ethernet `100 Mbps` avec alimentation PoE `802.3af` intégrée sur la carte (`SKU 32832` Basic Kit). | [Waveshare](https://www.waveshare.com/esp32-p4-wifi6-poe-eth.htm?sku=32832)<br/>[Amazon](https://www.amazon.com/ESP32-P4-WIFI6-POE-ETH-ESP32-P4-ESP32-C6-Supports-Integrated/dp/B0GFJQSN9B/?tag=oneeyefpv-20) | \$25 - \$30 |
| Timer de porte ESP32-C5 | Timer Hub `H1` placé à la porte départ / arrivée et flashé avec le firmware Hub `USB cable`. | [Composants et montage](../parts-and-assembly/) | \$6.90 - \$11.99 |
| Câble court USB-A vers USB-C | Câble de données reliant le port USB-A du pont au Hub `H1`. | [USB-A vers USB-C](https://www.amazon.com/s?k=short+usb-a+to+usb-c+data+cable&tag=oneeyefpv-20) | \$5 - \$8 |

## Installation

{{% steps %}}

### Flasher le Pont PoE

Branchez le port **USB-C** de votre Waveshare `ESP32-P4-WIFI6-POE-ETH` à votre ordinateur avec un câble de données USB-C et flashez le firmware du pont ci-dessous :

{{< web-flasher role="poe_bridge" label="Ouvrir le Flasheur Pont PoE" >}}

### Brancher au pied de la porte

Débranchez le câble USB-C de programmation. Branchez votre Hub USB `ESP32-C5` (`H1`) sur le port **USB-A** de l'`ESP32-P4-WIFI6-POE-ETH`, puis connectez votre câble Ethernet PoE `802.3af` au port **RJ45**.

### Connecter dans SlapRF

Ouvrez **Réseau**, réglez **Système de chronométrage** sur **`SlapRF (Network)`**, cliquez sur **Découvrir**, puis cliquez sur **Connecter**.

{{% /steps %}}

## Boîtier

| Boîtier | Points clés de conception | Lien du modèle |
| :--- | :--- | :--- |
| Boîtier Pont PoE ESP32-P4 | Boîtier ajusté pour `ESP32-P4-WIFI6-POE-ETH` avec découpes pour RJ45, USB-A, USB-C et voyants LED d'état. | [MakerWorld #3645555](https://makerworld.com/en/models/3645555-waveshare-esp32-p4-wifi6-poe-eth-case) |
