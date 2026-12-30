---
title: Réglages et Lien pilote
linkTitle: Réglages et Lien pilote
weight: 2
---

Les directeurs de course activent chaque partie de SlapRF Link dans l'app SlapRF, puis utilisent la page **Lien pilote** pour voir chaque radio et chaque téléphone connectés et envoyer des alertes aux pilotes.

## Activer chaque liaison

Ouvrez **Réglages -> SlapRF Link** dans l'app SlapRF. Chaque liaison a son propre interrupteur :

| Réglage | Ce qu'il active |
| :--- | :--- |
| **Activer la liaison lunettes** | Envoie les signaux de compte à rebours, les temps au tour et les résultats d'arrivée vers l'OSD des HDZero Goggles via le Hub SlapRF. Nécessite un Hub SlapRF connecté. Consultez [Chronométrage des tours sur OSD](/docs/fr/journeys/osd-lap-timing/). |
| **Activer Lien radio** | Permet aux radios EdgeTX qui exécutent l'app Lua SlapRF Link de se connecter via le Wi-Fi local. |
| **Activer Mobile Link** | Permet aux téléphones sur le Wi-Fi local d'ouvrir Mobile Link en scannant un code QR. |

Quand **Radio Link** ou **Mobile Link** est activé, la barre latérale affiche **Lien pilote**.

### Options communes

| Réglage | Ce qu'il fait |
| :--- | :--- |
| **Adresse IP du serveur** | Affiche l'adresse que les radios et les téléphones utilisent pour joindre cette app SlapRF. Donnez cette adresse aux pilotes si la détection automatique ne fonctionne pas. |
| **Envoi du canal VTX** | Définit la puissance par défaut quand SlapRF envoie les canaux de manche aux radios et aux lunettes des pilotes : **Forcer 25 mW** ou **Garder la puissance VTX du pilote (canal seul)**. |
| **Sécurité des alertes en vol** | Retient les alertes, les messages et les déconnexions à distance jusqu'à ce que le pilote désarme. |
| **Autoriser l'auto-association des pilotes** | Permet aux radios et aux téléphones non appairés de s'associer eux-mêmes à un profil pilote pendant la connexion. Quand **Authentification** est activée, l'auto-association est toujours désactivée. |

### Définir la phrase d'appairage de chaque pilote

Chaque pilote a **une seule** phrase d'appairage ExpressLRS que SlapRF utilise pour les lunettes, la radio et le téléphone.

1. Ouvrez **Pilotes** et cliquez sur l'icône **SlapRF Link** sur la ligne du pilote.
2. Saisissez la phrase d'appairage ExpressLRS du pilote ou son UID de 6 octets.
3. Utilisez l'onglet **Lunettes** pour tester la bannière OSD, l'onglet **Radio** pour tester un envoi VTX et l'onglet **Rôles** pour attribuer le [rôle de directeur](../running-events-as-director/).
4. Cliquez sur **Enregistrer**.

> [!IMPORTANT]
> Les lunettes, la radio et le téléphone doivent tous utiliser la même phrase d'appairage. Si un pilote a défini une autre phrase sur ses lunettes, il doit la changer pour qu'elle corresponde à celle de sa radio.

## Page Lien pilote

Ouvrez **Lien pilote** dans la barre latérale pour voir chaque radio et chaque téléphone connectés à SlapRF.

- **Appareils connectés** : Chaque ligne de pilote affiche une icône de radio, une icône de téléphone ou les deux, avec le pseudo du pilote, son canal et l'état de sa connexion.
- **Vibrer** : Joue une courte alerte sur la radio ou le téléphone de ce pilote. Sur les téléphones, elle joue un son de vibration.
- **Message** : Envoie un texte court de 36 caractères maximum. Le pilote le voit dans une fenêtre et appuie sur **Bien reçu**.
- **Diffuser** : Envoie un même message à toutes les radios et tous les téléphones en ligne.
- **QR Mobile Link** : Ouvre un code QR que les pilotes scannent pour ouvrir Mobile Link. Le bouton se trouve en bas à gauche de la page.

> [!TIP]
> Si **Sécurité des alertes en vol** est activée, SlapRF délivre les alertes et les messages après que le pilote a désarmé, afin de ne pas distraire les pilotes en vol.

## Accès réseau réservé aux pilotes

Quand **Radio Link** ou **Mobile Link** est activé, SlapRF ouvre automatiquement un accès pilote sur le réseau local. Les appareils sur le Wi-Fi du terrain peuvent accéder uniquement à :

- Mobile Link sur `/fly/`.
- Le point d'accès radio pilote que les radios et les téléphones utilisent pour leurs données.

Si un pilote retire `/fly/` de l'adresse, le navigateur revient directement à Mobile Link. Les pages du directeur de course et les API d'administration restent limitées à l'ordinateur de chronométrage, sauf si vous activez le partage LAN complet.
