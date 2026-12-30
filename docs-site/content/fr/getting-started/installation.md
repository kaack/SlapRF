---
title: Installation de l'application
linkTitle: Installer l'app
weight: 2
---

Téléchargez la dernière version native de SlapRF correspondant à votre système d'exploitation sur la page [Téléchargements](../../downloads/). Chaque binaire est autonome et ne nécessite aucun environnement d'exécution externe ni serveur de base de données.

> [!NOTE]
> L'aperçu en ligne sur `https://slaprf.app` exécute une piste simulée pour explorer l'interface. Comme les navigateurs web brident l'audio et les onglets en arrière-plan, installez l'application native Android, l'application iOS/iPadOS ou le binaire de bureau ci-dessous pour chronométrer de vrais vols.

## Plateformes vérifiées

| Plateforme | BLE | Wi-Fi | USB | Flasheur | LAN | Téléchargement et notes |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| Android (`ARM64`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | [slaprf-android-arm64.apk](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-android-arm64.apk)<br/>Utilisez un câble de données USB-C OTG pour le Hub USB et le Flasheur intégré. |
| iOS / iPadOS (`ARM64`) | {{< yes >}} | {{< yes >}} | {{< no >}} | {{< no >}} | {{< yes >}} | [slaprf-ios-arm64.ipa](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-ios-arm64.ipa)<br/>iOS et iPadOS `16.0+` (installation gratuite via Sideloadly, SideStore ou Xcode). |
| Windows 11 (`x86_64`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | [slaprf-windows-amd64.exe](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-windows-amd64.exe)<br/>Exécutable portable en un seul fichier, sans installateur. |
| macOS | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | [slaprf-macos-arm64](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-macos-arm64) · [slaprf-macos-amd64](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-macos-amd64)<br/>Binaires natifs pour Apple Silicon (`arm64`) et Intel (`amd64`). |
| Linux (`x86_64`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | [slaprf-linux-amd64](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-linux-amd64)<br/>Binaire unique pour Ubuntu, Debian, Fedora et Arch. |
| Raspberry Pi 4 (`ARM64`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | [slaprf-linux-arm64](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-linux-arm64)<br/>Raspberry Pi OS `64-bit` ; utilisez le Wi-Fi `5 GHz` ou Ethernet avec un Hub Bluetooth. |

<div class="doc-status-legend not-prose" aria-label="Légende de compatibilité des plateformes">
  <span class="doc-status-legend-item">{{< yes >}} <span>Vérifié sur matériel physique</span></span>
  <span class="doc-status-legend-item">{{< no >}} <span>Non pris en charge</span></span>
</div>

## Configuration par plateforme

{{< tabs >}}
  {{< tab name="Android" >}}
  ### Android

  1. Ouvrez [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest) sur votre téléphone ou tablette et téléchargez `slaprf-android-arm64.apk`.
  2. Appuyez sur le fichier `.apk` téléchargé pour l'installer et autorisez l'installation depuis votre navigateur ou gestionnaire de fichiers si demandé.
  3. Ouvrez **SlapRF**. L'application exécute localement le moteur de chronométrage Go avec stockage hors ligne, annonces vocales, Bluetooth LE et liaison série USB OTG.

  > [!TIP]
  > Vous pouvez flasher les timers de porte `ESP32-C5` directement depuis votre téléphone ou tablette Android grâce à l'écran **Flasheur** intégré à l'application SlapRF via un câble de données USB-C.
  {{< /tab >}}
  {{< tab name="iOS / iPadOS" >}}
  ### iOS et iPadOS (Sideload gratuit)

  SlapRF fournit `slaprf-ios-arm64.ipa` pour les iPhone et iPad sous iOS ou iPadOS `16.0` et versions ultérieures. Vous pouvez l'installer avec un identifiant Apple gratuit (aucun compte développeur payant requis).

  #### Option A : Sideloadly (Recommandé sous Windows et macOS)
  1. Installez [Sideloadly](https://sideloadly.io/) sur votre PC Windows ou Mac, branchez votre iPhone ou iPad en USB une première fois et appuyez sur **Se fier à cet ordinateur**.
  2. Téléchargez `slaprf-ios-arm64.ipa` depuis [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest) (ou cliquez sur **Installer via Sideloadly** dans **Réglages -> Source de données** sur `https://slaprf.app`), saisissez votre identifiant Apple dans Sideloadly et cliquez sur **Start**.
  3. Sur votre iPhone ou iPad, activez **Réglages -> Confidentialité et sécurité -> Mode développeur** (affiché tout en bas sous **Sécurité** après la première installation), redémarrez l'appareil, puis ouvrez **Réglages -> Général -> Gestion des VPN et de l'appareil**, sélectionnez le profil de votre identifiant Apple et appuyez sur **Se fier**.
  4. Laissez Sideloadly ouvert en arrière-plan sur votre ordinateur avec le rafraîchissement automatique en Wi-Fi activé pour renouveler automatiquement la signature gratuite de 7 jours sur votre réseau Wi-Fi domestique sans rebrancher de câble.

  #### Option B : SideStore ou AltStore (Mises à jour sur l'appareil)
  Ajoutez l'URL de source SlapRF dans SideStore ou AltStore pour installer et mettre à jour l'application en un geste :
  ```text
  https://slaprf.app/altstore-source.json
  ```

  #### Matériel pris en charge sur iPhone et iPad
  - **Hub Bluetooth SlapRF** : ouvrez **Réseau**, sélectionnez **SlapRF (Bluetooth)**, appuyez sur **Connecter** et autorisez l'accès Bluetooth lorsque le système le demande.
  - **Hub Wi-Fi SlapRF** : rejoignez le point d'accès Wi-Fi du Hub ou connectez-vous au même routeur `2.4 GHz`, puis ouvrez **Réseau**, sélectionnez **SlapRF (Wi-Fi)** et appuyez sur **Connecter** ou **Découvrir**.
  - **Hub Ethernet PoE SlapRF** : connectez votre iPhone ou iPad au même réseau local, sélectionnez **SlapRF (Network)** et appuyez sur **Connecter**.
  - **Série USB-C direct** : iOS n'expose pas de pilotes série USB génériques ; les connexions Hub USB et le flash USB sont donc masqués sur iOS. Flashez vos cartes une première fois depuis Chrome, Edge, Opera ou Android avant de les connecter sur iOS.
  {{< /tab >}}
  {{< tab name="Windows" >}}
  ### Windows

  1. Téléchargez `slaprf-windows-amd64.exe` depuis [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest).
  2. Placez l'exécutable dans un dossier dédié, débloquez le marqueur de téléchargement et lancez-le dans PowerShell (ou déplacez-le et double-cliquez dessus dans l'Explorateur de fichiers) :
     ```powershell
     New-Item -ItemType Directory -Force -Path "$HOME\SlapRF" | Out-Null
     Move-Item -Force "$HOME\Downloads\slaprf-windows-amd64.exe" "$HOME\SlapRF\slaprf.exe"
     Unblock-File "$HOME\SlapRF\slaprf.exe"
     Set-Location "$HOME\SlapRF"
     .\slaprf.exe
     ```
  3. SlapRF crée `slaprf.db` dans ce dossier, démarre sur `http://127.0.0.1:8090` et ouvre automatiquement votre navigateur par défaut.
  {{< /tab >}}
  {{< tab name="macOS" >}}
  ### macOS

  1. Téléchargez `slaprf-macos-arm64` (Apple Silicon) ou `slaprf-macos-amd64` (Intel) depuis [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest).
  2. Déplacez le binaire dans un dossier dédié, supprimez l'attribut de mise en quarantaine macOS et lancez-le :
     ```bash
     mkdir -p ~/SlapRF && mv ~/Downloads/slaprf-macos-* ~/SlapRF/slaprf
     cd ~/SlapRF
     xattr -d com.apple.quarantine ./slaprf 2>/dev/null || true
     chmod +x ./slaprf
     ./slaprf
     ```
  3. SlapRF démarre sur `http://127.0.0.1:8090` et ouvre votre navigateur. Lors de la première connexion à un Hub Bluetooth SlapRF, autorisez l'accès Bluetooth pour votre application de terminal si macOS vous le demande. Utilisez Chrome, Edge ou Opera pour flasher le firmware en USB dans **Flasheur**.
  {{< /tab >}}
  {{< tab name="Linux" >}}
  ### Linux (Bureau `x86_64`)

  1. Téléchargez `slaprf-linux-amd64` depuis [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest).
  2. Déplacez le binaire dans un dossier dédié, rendez-le exécutable et lancez-le :
     ```bash
     mkdir -p ~/SlapRF && mv ~/Downloads/slaprf-linux-amd64 ~/SlapRF/slaprf
     cd ~/SlapRF
     chmod +x ./slaprf
     ./slaprf
     ```
     SlapRF démarre sur `http://127.0.0.1:8090` et ouvre votre navigateur par défaut.
  3. Pour les timers USB série (`/dev/ttyACM*`), ajoutez votre utilisateur au groupe `dialout` (Ubuntu/Debian) ou `uucp` (Arch), puis reconnectez votre session une fois :
     ```bash
     sudo usermod -aG dialout $USER
     ```
     Pour accorder un accès immédiat aux cartes `ESP32-C5` (`303a:1001`) sans fermer votre session, ajoutez une règle `udev` placée avant `73-seat-late.rules` :
     ```bash
     echo 'SUBSYSTEM=="tty", ENV{ID_VENDOR_ID}=="303a", ENV{ID_MODEL_ID}=="1001", MODE="0660", GROUP="dialout", TAG+="uaccess"' | sudo tee /etc/udev/rules.d/70-slaprf-esp32c5.rules
     sudo udevadm control --reload-rules && sudo udevadm trigger --subsystem-match=tty
     ```
  4. En mode Hub Bluetooth, SlapRF active automatiquement BlueZ et sélectionne le premier adaptateur actif. Si votre PC possède plusieurs contrôleurs Bluetooth, définissez `SLAPRF_BLE_ADAPTER=hci1` pour cibler un adaptateur précis.
  {{< /tab >}}
  {{< tab name="Raspberry Pi" >}}
  ### Raspberry Pi (`ARM64`)

  > [!NOTE]
  > Testé sur **Raspberry Pi 4 Model B** sous **Raspberry Pi OS 64-bit**. La version 32-bit de Raspberry Pi OS n'est pas prise en charge.

  1. Connectez le Raspberry Pi en **Wi-Fi `5 GHz` ou Ethernet filaire**, puis téléchargez `slaprf-linux-arm64` depuis [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest) sur le Pi :
     ```bash
     mkdir -p ~/SlapRF && cd ~/SlapRF
     curl -fLO https://github.com/kaack/SlapRF/releases/latest/download/slaprf-linux-arm64
     chmod +x ./slaprf-linux-arm64
     ./slaprf-linux-arm64
     ```
  2. Lorsqu'il tourne sans écran via SSH ou `systemd`, SlapRF active automatiquement le mode LAN et affiche son URL d'accès, par exemple `http://raspberrypi.local:8090`.
  3. En mode Hub USB, Raspberry Pi OS inclut déjà votre utilisateur dans le groupe `dialout` par défaut : `/dev/ttyACM0` fonctionne donc immédiatement sans règle supplémentaire.

  > [!IMPORTANT]
  > **Prérequis Raspberry Pi 4 + Hub Bluetooth :**
  > - **Utilisez le Wi-Fi `5 GHz` ou Ethernet sur le Pi.** Le Raspberry Pi 4 partage une seule radio et une antenne PCB entre le Wi-Fi `2.4 GHz` et le Bluetooth ; le Wi-Fi `2.4 GHz` perturbe donc les Hubs Bluetooth.
  > - **Conservez `30 cm` à `1 m` entre le Pi et le Hub.** Placer l'antenne du Hub contre la carte du Raspberry Pi sature son récepteur et bloque les connexions Bluetooth.
  > - **Utilisez une alimentation dédiée USB-C `5 V / 3 A` pour le Pi.** N'alimentez pas le Pi et les timers de porte sur le même hub USB.
  {{< /tab >}}
{{< /tabs >}}

## Partage sur réseau local Wi-Fi (LAN)

Par défaut, le binaire de bureau écoute sur `127.0.0.1:8090` pour un usage local sur cette machine. Pour héberger SlapRF sur un ordinateur portable en bord de piste ou sur un Raspberry Pi sans écran afin que les pilotes et les spectateurs consultent le classement en direct en Wi-Fi, passez l'option `-lan` :

{{< tabs >}}
  {{< tab name="Windows" >}}
  ```powershell
  .\slaprf.exe -lan
  ```
  {{< /tab >}}
  {{< tab name="macOS / Linux" >}}
  ```bash
  ./slaprf -lan
  ```
  {{< /tab >}}
{{< /tabs >}}

SlapRF écoute alors sur `0.0.0.0:8090` et affiche son URL sur le réseau local (par exemple `http://192.168.1.42:8090`). Ouvrez **Réglages -> Authentification** dans l'interface pour définir un nom d'utilisateur et un mot de passe HTTP Basic Auth afin d'empêcher les spectateurs de modifier la course (voir [Activer l'authentification](/docs/fr/journeys/authentication/)). En cas de perte d'accès, relancez une fois le binaire avec `-no-auth` pour réinitialiser les identifiants enregistrés.

## Options en ligne de commande (CLI)

| Option | Défaut | Description |
| :--- | :--- | :--- |
| `-addr` | `127.0.0.1:8090` | Adresse et port d'écoute HTTP. |
| `-lan` | `false` | Écouter sur `0.0.0.0:8090` pour l'accès réseau local Wi-Fi (implique `-no-browser`). |
| `-db` | `slaprf.db` | Chemin du fichier de base de données stockant les pilotes, sessions et courses. |
| `-no-browser` | `false` | Ne pas ouvrir automatiquement de fenêtre de navigateur au démarrage. |
| `-no-auth` | `false` | Effacer les identifiants HTTP Basic Auth au démarrage. |
| `-version` | `false` | Afficher la version du binaire et quitter. |
