---
title: Référence de l'application et de l'interface
weight: 1
---

Guide de référence des écrans, des contrôles de l'oscilloscope de signaux en direct et des paramètres de détection de passage de l'application de chronométrage SlapRF.

## Écrans de l'application

| Écran | Rôle |
| :--- | :--- |
| Entraînement | Sessions d'entraînement, canaux des pilotes, tracé de piste par session, tours en direct, tendances, signaux, révision d'onde et entraînement de modèles IA. |
| Courses | Création d'événements, import MultiGP, piste et règles de chronométrage par course, éditeur visuel de tableaux, envoi des canaux VTX aux manches préparées, contrôle de course en direct et révision des manches. |
| Pilotes | Répertoire des pilotes avec pseudos, prononciation phonétique optionnelle pour les annonces vocales, canaux `5.8 GHz` par défaut et UID ExpressLRS Backpack pour lunettes et radio. |
| Réseau | Sélecteur de système de chronométrage, gestionnaire de connexions, graphe de topologie Hub/Spoke et barres de signal en direct. |
| Pont PoE | Affiché lorsqu'un Hub PoE est connecté en `SlapRF (Network)`. Indique la vitesse de liaison, l'adresse IPv4, la configuration DHCP ou IP statique et le redémarrage à distance. |
| Flasheur | Assistant intégré sur Android et ordinateur pour flasher le firmware Hub et Spoke, inspecter la configuration d'une carte ou effacer une carte en USB-C. |
| Débogage | Analyseur de spectre et cascade `5.8 GHz` en direct, console brute des timers et diagnostics de santé RF. |
| Simulateur | Simulateur de piste `5.8 GHz` multi-pilotes permettant de tester les tracés, les seuils et les tableaux de course sans matériel. |
| Réglages | Bascules Source de données et Simulateur, Assistant IA, serveur MCP sur ordinateur, clé API MultiGP, voix et haut-parleur de l'annonceur, options OSD et synchronisation VTX ExpressLRS Backpack, émulateur LapRF 8-Way, authentification, sauvegardes et journaux de diagnostic. |

Sur ordinateur, la connexion à un environnement local d'IA détecté active le bouton flottant **Assistant IA** (`Ctrl+K` / `Cmd+K` pour parler, `Ctrl+Shift+K` / `Cmd+Shift+K` pour discuter). Sur mobile, la saisie d'une clé API Gemini, Claude ou ChatGPT active ce même assistant vocal et textuel. Consultez [Assistant IA et serveur MCP](../../journeys/ai-and-mcp/).

Sur mobile, balayez l'écran vers la gauche ou la droite pour passer entre **Courses**, **Entraînement**, **Pilotes**, **Réseau** et les écrans secondaires, ou appuyez sur **Plus** à droite de la barre inférieure.

## Contrôles des signaux

Disponibles dans **Entraînement -> Signaux** et **Course -> Signaux** :

| Contrôle | Fonctionnement |
| :--- | :--- |
| `Prev \| Live \| Next` | Met en pause et parcourt l'historique RSSI enregistré vers l'arrière ou l'avant, ou revient au flux en direct. |
| `Auto X` | Ajuste la plage horizontale entre `1 s`, `15 s`, `60 s`, `5 min`, `10 min` ou cadrage automatique. |
| `Auto Y` | Bascule entre le cadrage vertical automatique en `dBm` et l'échelle complète en `dBm`. |
| Pastilles / lignes de timers | Filtre par `All`, `H1` ou `T1`-`T6` pour inspecter les seuils d'entrée et de sortie. Sélectionnez un timer individuel (ou les actions de sa ligne sur mobile) pour calibrer ou ouvrir **Ajustement fin**. |
| `Calibrer` | S'affiche pour un timer sélectionné dès que des passages de vol sont enregistrés. Calcule les seuils d'entrée et de sortie en `dBm` à partir des passages récents, avec `Effacer le calibrage` pour rétablir les valeurs par défaut. |

## Détection des passages et règles

L'onglet **Piste** de chaque session d'entraînement et de chaque course comprend une carte **Détecteur de passage** qui bascule entre le mode **IA** et le mode **DSP** classique (consultez [Détection de passage par IA et entraînement](../../journeys/ai-crossing-detection)) :
- **Mode IA** : Évalue les ondes RSSI `5.8 GHz` avec le modèle neuronal intégré **`SlapRF Base (1P)`** ou un modèle personnalisé entraîné dans **Entraînement -> Entraînement IA**, avec option d'adaptation **`2L Tune`** et bips de passage `Off | On`.
- **Mode DSP** : Exécute un détecteur à hystérésis classique (`Seuil d'entrée dBm` -> suivi du pic -> `Seuil de sortie dBm`) avec surcharges par piste, par timer et par pilote sur un timer dans **Piste** et **Signaux -> Ajustement fin**.

| Paramètre | Rôle |
| :--- | :--- |
| Mode de détection (`AI` / `DSP`) | Choisit la détection neuronale sur l'onde (`SlapRF Base` ou modèle personnalisé) ou l'hystérésis classique par seuils `Enter` / `Exit` en `dBm`. |
| Sensibilité RF 5.8 GHz (`Indoor Whoop` `0%` ↔ `Open Field` `100%`) | Gain matériel de réception VTX `5.8 GHz` (`±20 dB`, `50%` par défaut ; sans effet sur la liaison Hub/Spoke `2.4 GHz`). Réduisez vers **`Indoor Whoop`** dans les salles réverbérantes pour éviter la saturation par trajets multiples, ou montez vers **`Open Field`** sur les grandes pistes extérieures. |
| Seuil d'entrée (`dBm`, DSP) | Niveau RSSI requis pour ouvrir une fenêtre de passage en mode **DSP**. |
| Seuil de sortie (`dBm`, DSP) | Niveau RSSI requis pour fermer la fenêtre de passage et valider l'horodatage du pic en mode **DSP** (`6` à `12 dBm` sous l'entrée évite les doubles comptages). |
| Durée min. de passage (`s`, DSP) | Durée minimale pendant laquelle le RSSI doit rester dans la fenêtre de passage **DSP**, rejetant les pics RF isolés d'un seul échantillon (`SHORT`). |
| Temps min. au tour (`s`) | Temps au tour minimal valide entre deux passages départ / arrivée consécutifs d'un même pilote (`SHORT`). |
| Temps max. au tour (`s`) | Durée maximale avant qu'une longue pause (comme un atterrissage pour changer de batterie) n'ouvre un nouveau tour de lancement au lieu d'enregistrer un tour lent (`LONG`). |
| Bip au passage | Émet un son de confirmation immédiat dès qu'un passage de porte est validé (`Off \| On` en mode **AI** ; `Off \| Enter \| Peak \| Exit` en mode **DSP**). |
