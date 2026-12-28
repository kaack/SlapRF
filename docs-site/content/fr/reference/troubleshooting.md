---
title: Dépannage
description: "Diagnostics rapides et correctifs pour le flash USB du firmware, les liaisons sans fil Spoke 2.4 GHz, les batteries externes et la détection de passage 5.8 GHz."
weight: 3
---

Diagnostics rapides et correctifs pour le flash USB, la connectivité sans fil, l'alimentation électrique et la détection de porte.

{{< board-selector >}}

## USB et flash

### Port USB introuvable

Si votre carte `ESP32-C5` n'apparaît pas dans le sélecteur de port série du navigateur :

1. Essayez un câble USB-C de données vérifié (beaucoup de câbles fournis ne servent qu'à la charge sans lignes de données).
2. Branchez la carte directement sur votre téléphone Android (avec l'application SlapRF) ou sur un port USB d'ordinateur plutôt que sur un hub ou une station non alimentée (utilisez Chrome, Edge ou Opera sur ordinateur pour flasher depuis un navigateur).
3. Sous Linux, vérifiez que votre utilisateur appartient au groupe `dialout` ou `uucp` afin de pouvoir ouvrir `/dev/ttyACM0`.
4. Si une carte ne répond pas, maintenez le petit bouton `BOOT` (`B`) enfoncé tout en branchant le câble USB-C, relâchez `BOOT`, puis cliquez sur **Flasher via USB** :

{{< board-only id="xiao_c5" >}}
{{< themed-image light="/images/xiao-c5-boot.jpg" dark="/images/xiao-c5-boot-dark.jpg" alt="Emplacement du bouton BOOT sur Seeed Studio XIAO ESP32-C5" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{< themed-image light="/images/c5-zero-boot.jpg" dark="/images/c5-zero-boot-dark.jpg" alt="Emplacement du bouton BOOT sur Waveshare ESP32-C5-Zero" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
{{< themed-image light="/images/c5-mini-kit-boot.jpg" dark="/images/c5-mini-kit-boot-dark.jpg" alt="Emplacement du bouton BOOT sur Waveshare ESP32-C5-MINI-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
{{< themed-image light="/images/c5-pico-boot.jpg" dark="/images/c5-pico-boot-dark.jpg" alt="Emplacement du bouton BOOT sur Waveshare ESP32-C5-Pico" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
> [!IMPORTANT]
> Sur la Waveshare ESP32-C5-WIFI6-KIT, branchez le câble USB-C sur le port marqué **`USB`** (à côté de **`RST`**), et non sur le port `UART` situé près de `BOOT`. SlapRF flashe et transmet les données sur le port `USB` natif (`303A:1001`).

{{< themed-image light="/images/c5-wifi6-kit-boot.jpg" dark="/images/c5-wifi6-kit-boot-dark.jpg" alt="Emplacement du bouton BOOT sur Waveshare ESP32-C5-WIFI6-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
> [!IMPORTANT]
> Branchez votre câble USB-C de données sur le port **USB-C** supérieur (`USB & Power`, `USB Single Serial`), et non sur le port hôte USB-A inférieur. Une fois le flash terminé, laissez le câble USB-C branché pendant `10 à 15 secondes` afin que la carte termine la mise à jour de son coprocesseur `ESP32-C5` intégré.

{{< themed-image light="/images/p4-nano-wifi6-db-boot.jpg" dark="/images/p4-nano-wifi6-db-boot-dark.jpg" alt="Emplacement du bouton BOOT sur Waveshare ESP32-P4-NANO-WIFI6-DB" >}}
{{< /board-only >}}

### Flash interrompu

Si le flash s'arrête en cours de route ou si les cartes redémarrent de façon aléatoire en USB, débranchez toute autre carte XIAO afin de n'en connecter qu'une seule à la fois. Le calibrage simultané en `2.4 GHz` de plusieurs radios ESP32-C5 peut faire chuter le rail `5 V` partagé d'un ordinateur portable.

## Hubs et Spokes sans fil

### Hub Bluetooth introuvable

Si votre téléphone ou ordinateur ne détecte pas le Hub Bluetooth dans **Réseau** :

1. Vérifiez que la carte a bien été flashée en **Hub Bluetooth** et qu'elle affiche le mode appairage (double clignotement jaune rapide ou clignotement bleu `2 Hz`) ou l'attente de liaison (clignotement lent `1 Hz`).
2. Ouvrez **Réseau** et vérifiez que le menu **Système de chronométrage** est réglé sur **SlapRF (Bluetooth)** (si un autre timer est actif, cliquez d'abord sur **Déconnecter** pour déverrouiller le menu).
3. Déconnectez tout autre téléphone ou onglet de navigateur déjà relié au Hub (la diffusion BLE s'interrompt tant qu'un hôte actif est connecté). Pour associer le Hub à un nouveau téléphone, ordinateur ou Raspberry Pi, cliquez sur **Oublier l'appareil** dans **Réseau** depuis l'ancien appareil connecté, ou maintenez `BOOT` sur le Hub pendant `3.0 s` jusqu'à la rafale rapide de la LED qui efface la liaison précédente.
4. Sous Linux, SlapRF active automatiquement l'adaptateur BlueZ par défaut. Si votre machine possède plusieurs contrôleurs Bluetooth, exécutez `bluetoothctl list` et définissez `SLAPRF_BLE_ADAPTER=hci1` (ou le nom de l'adaptateur actif) si nécessaire.

### Hub Wi-Fi introuvable

Si **Connecter** ou **Découvrir** dans **Réseau** ne trouve pas votre Hub Wi-Fi :

1. Vérifiez que le Hub a été flashé en mode **Créer un point d'accès** ou **Rejoindre un réseau Wi-Fi** dans le **Flasheur**, et que **Système de chronométrage** dans **Réseau** est réglé sur **`SlapRF (Wi-Fi)`**.
2. En mode **Créer un point d'accès**, ouvrez les réglages Wi-Fi de votre appareil, connectez-vous au point d'accès `2.4 GHz` du Hub (`SlapRF-H1-xxxx` ou votre nom personnalisé), puis cliquez sur **Connecter**.
3. En mode **Rejoindre un réseau Wi-Fi**, vérifiez que le routeur diffuse un réseau Wi-Fi `2.4 GHz` sans isolation des clients, connectez votre appareil à ce même réseau et cliquez sur **Découvrir**.
4. Déconnectez tout autre téléphone, tablette ou ordinateur déjà relié au Hub. Un Hub Wi-Fi n'accepte qu'une seule connexion hôte active à la fois.

### Connexion Bluetooth impossible ou instable sur Raspberry Pi

Sur Raspberry Pi 4, le Wi-Fi `2.4 GHz` et le Bluetooth LE partagent la même puce radio et la même antenne PCB. Le trafic Wi-Fi `2.4 GHz` ainsi que la saturation RF à très courte distance peuvent bloquer la liaison au Hub Bluetooth :

1. **N'utilisez pas le Wi-Fi `2.4 GHz` sur le Raspberry Pi.** Connectez le Pi en **Wi-Fi `5 GHz` ou Ethernet filaire** et désactivez la reconnexion automatique au Wi-Fi `2.4 GHz` afin que le trafic réseau n'interrompe pas le Bluetooth :
   ```bash
   # Vérifier la fréquence Wi-Fi active (~5xxx MHz = 5 GHz, ~24xx MHz = 2.4 GHz)
   nmcli -f IN-USE,SSID,CHAN,FREQ dev wifi
   # Désactiver la connexion auto sur un profil Wi-Fi 2.4 GHz
   sudo nmcli connection modify "<2.4GHz-SSID>" connection.autoconnect no
   ```
   Si seul un réseau Wi-Fi `2.4 GHz` est disponible sur votre terrain, reflashez le Hub en mode **Câble USB** et reliez-le au Raspberry Pi avec un câble USB-C de données.
2. **Gardez `30 cm` à `1 m` d'écart entre le Hub et le Raspberry Pi.** Poser l'antenne du timer contre le Raspberry Pi sature son récepteur `2.4 GHz` et fait échouer la connexion Bluetooth.
3. **Utilisez une alimentation USB-C dédiée de `5 V / 3 A`.** N'alimentez pas simultanément un Raspberry Pi et des timers de porte sur le même hub USB.

### Spoke bloqué hors ligne

Si un Spoke clignote lentement à `1 Hz` et reste hors ligne dans **Réseau** :

1. Allumez d'abord le Hub et vérifiez qu'il est bien en ligne.
2. Reflashez le Hub et tous les Spokes à partir de la même version de SlapRF afin que leur protocole sans fil corresponde.
3. Vérifiez le branchement d'antenne sur chaque carte et assurez-vous qu'aucun doublon d'identifiant Spoke (`T1` à `T6`) n'est présent :

{{< board-only id="xiao_c5" >}}
{{< themed-image light="/images/xiao-c5-antenna.jpg" dark="/images/xiao-c5-antenna-dark.jpg" alt="Connecteur d'antenne U.FL sur XIAO ESP32-C5" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
> [!IMPORTANT]
> Sur la Waveshare ESP32-C5-Zero, vérifiez que le réglage **Antenne 5.8 GHz** dans le **Flasheur** correspond à votre montage : choisissez **Céramique intégrée** lorsque le connecteur `IPEX-1` est libre, ou **Externe U.FL / IPEX** uniquement lorsqu'une antenne externe est clipsée sur `IPEX-1`.

{{< themed-image light="/images/c5-zero-antenna.jpg" dark="/images/c5-zero-antenna-dark.jpg" alt="Double chemin d'antenne sur Waveshare ESP32-C5-Zero" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
> [!IMPORTANT]
> Si vous utilisez la variante `-U` à antenne externe de la Waveshare ESP32-C5-MINI-KIT (`ESP32-C5-MINI-KIT-U`), vérifiez que l'antenne bibande `IPEX-4` (`MHF4`) est bien clipsée sur le connecteur du module.

{{< themed-image light="/images/c5-mini-kit-antenna.jpg" dark="/images/c5-mini-kit-antenna-dark.jpg" alt="Connecteur d'antenne IPEX-4 sur Waveshare ESP32-C5-MINI-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
> [!IMPORTANT]
> Si vous utilisez la variante `-U` à antenne externe de la Waveshare ESP32-C5-Pico (`ESP32-C5-Pico-U`), vérifiez que l'antenne bibande `IPEX-4` (`MHF4`) est bien clipsée sur le connecteur du module.

{{< themed-image light="/images/c5-pico-antenna.jpg" dark="/images/c5-pico-antenna-dark.jpg" alt="Connecteur d'antenne IPEX-4 sur Waveshare ESP32-C5-Pico" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
> [!IMPORTANT]
> Si vous utilisez la variante `-U` ou `-UM` à antenne externe de la Waveshare ESP32-C5-WIFI6-KIT (`ESP32-C5-WROOM-1U`), vérifiez que l'antenne bibande `U.FL` est clipsée sur le module. Les cartes `WROOM-1` standard utilisent l'antenne PCB intégrée sans câble externe.
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
> [!IMPORTANT]
> Vérifiez que l'antenne bibande `2.4 / 5 GHz` `IPEX-4` (`MHF4`) fournie est fermement clipsée sur le connecteur du module `ESP32-C5-MINI-1U` intégré. Sans cette antenne, la sensibilité VTX `5.8 GHz` et la portée `2.4 GHz` des Spokes chutent fortement.

{{< themed-image light="/images/p4-nano-wifi6-db-antenna.jpg" dark="/images/p4-nano-wifi6-db-antenna-dark.jpg" alt="Connecteur d'antenne IPEX-4 sur Waveshare ESP32-P4-NANO-WIFI6-DB" >}}
{{< /board-only >}}

### Coupure automatique des batteries externes

Comme une XIAO ESP32-C5 consomme moins de `100 mA`, certaines batteries externes pour smartphone estiment qu'aucun appareil n'est branché et se coupent au bout de 30 à 60 secondes. Alimentez vos timers de porte avec une batterie LiPo 3S-6S reliée à un BEC XT60 vers USB-C `5 V` (qui ne se met jamais en veille), ou activez le mode faible courant sur votre batterie externe.

### Hub Ethernet PoE non détecté

Si **Découvrir** dans **Réseau** (`SlapRF (Network)` ou `FPVGate (Network)`) n'affiche pas votre Hub PoE `Waveshare ESP32-P4-NANO-WIFI6-DB` :

1. Si vous avez branché le câble Ethernet directement sur votre ordinateur ou sur un switch PoE non administrable sans routeur DHCP, patientez 5 à 15 secondes après l'allumage du lien afin que les deux côtés s'attribuent une adresse Auto-IP Link-Local **`169.254.x.x`**, puis relancez **Découvrir**. Vérifiez que la carte Ethernet de votre ordinateur est réglée en **Automatique (DHCP)** plutôt que sur un sous-réseau statique incompatible.
2. Vérifiez que la LED rouge d'alimentation `USER` et les LED d'activité RJ45 sont allumées. Confirmez que le module PoE enfichable est bien engagé sur le connecteur 4 broches `PoE` et le connecteur 2 broches `5V/GND`, et que la carte a été flashée avec **Hub -> Carte P4 + C5 -> Ethernet**.
3. Une fois connecté, ouvrez l'onglet matériel Ethernet (`#/poe`) si vous souhaitez attribuer une adresse IPv4 statique (par exemple `192.168.10.50`) ou inspecter l'état du coprocesseur `ESP32-C5` intégré. Consultez [Ethernet PoE](../../hardware/poe-ethernet/).

## Détection de porte

### Faux tours depuis un couloir voisin

Si le passage d'un drone sur une trajectoire proche déclenche une porte adjacente :

1. Effectuez 2 à 3 passages francs dans la porte et cliquez sur **Calibrer**, ou ouvrez **Ajustement fin** et remontez le seuil d'entrée plus près de `0 dBm` (par exemple de `-58 dBm` à `-50 dBm`).
2. Réglez le **Temps min. au tour** juste en dessous de votre meilleur tour réaliste sur ce tracé.
3. Sur les circuits serrés, placez le timer au fond d'une coupelle métallique ouverte ou d'un support tapissé d'aluminium sous la porte pour atténuer les lobes RF latéraux des couloirs voisins.

### Passages rapides manqués

Si des passages à grande vitesse dans une porte ne sont pas détectés :

1. Vérifiez dans **Pilotes** que le canal attribué correspond exactement à la bande et à la fréquence du VTX (et que le Pit Mode est désactivé).
2. Retirez de la session les places pilotes inactives afin que les timers balaient moins de fréquences et échantillonnent plus vite chaque pilote en vol.
3. Ouvrez **Ajustement fin** sur le timer de cette porte et abaissez légèrement le seuil d'entrée (par exemple de `-48 dBm` à `-55 dBm`).

## Journaux de diagnostic

### Journaux opérationnels dans l'application

SlapRF enregistre les actions utilisateur, les événements de course et d'entraînement, les tours validés et les transitions matérielles dans un fichier tournant `slaprf.log` sur ordinateur, Android et iOS (ainsi que dans un tampon mémoire de `1,000` lignes en mode démo navigateur), en marquant l'activité simulée avec `[SIM]` :

1. Ouvrez **Réglages** et descendez jusqu'à la section **Diagnostics** en bas de page.
2. Passez le niveau de journalisation de `INFO (default)` à `DEBUG` ou `TRACE` avant de reproduire le problème.
3. Cliquez sur **Télécharger** pour enregistrer `slaprf-YYYY-MM-DD.log` en vue d'une analyse ou d'un rapport de bug, puis remettez le niveau sur `INFO (default)`.

### L'application Android ne s'ouvre pas

Si l'application Android se ferme immédiatement ou refuse de démarrer :

1. Si l'écran **SlapRF Startup Diagnostic** s'affiche, appuyez sur **Share Log** ou **Save File...** pour enregistrer `slaprf-startup-log.txt`.
2. Si aucun écran n'apparaît, appuyez une nouvelle fois sur l'icône **SlapRF** afin que SlapRF exporte la trace du lancement précédent échoué dans **`Downloads/slaprf-startup-log.txt`**.
3. Ouvrez l'application **Fichiers** d'Android, sélectionnez **Téléchargements** (`Downloads`) et récupérez `slaprf-startup-log.txt` (ce fichier contient uniquement la version Android, les étapes de démarrage, le motif d'arrêt natif et la fin de `slaprf.log`, sans données personnelles de course).
4. Ouvrez un ticket sur [GitHub Issues](https://github.com/kaack/SlapRF/issues/new) et joignez `slaprf-startup-log.txt`.
