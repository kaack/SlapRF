---
title: Présentation de Mobile Link
weight: 13
audience: [pilots, race_directors, practice_directors]
---

**Mobile Link** permet à n'importe quel pilote sur Android ou iOS de s'inscrire, choisir un canal vidéo, rejoindre des manches et entendre ses temps au tour directement depuis le navigateur de son téléphone. Il n'y a rien à installer.

Sur la piste, les pilotes se connectent au Wi-Fi du terrain et scannent le code QR du directeur de course pour ouvrir Mobile Link. Vous pouvez aussi l'essayer dès maintenant dans votre navigateur sur [slaprf.link](https://slaprf.link) en sélectionnant un téléphone, ou sur la démo [slaprf.fly](https://slaprf.fly).

## Quand utiliser Mobile Link

- Un pilote utilise une radio sans ExpressLRS intégré ou un modèle pas encore pris en charge par Radio Link.
- Un pilote invité passe pour une soirée d'entraînement ou une course de club et veut rejoindre immédiatement en scannant un code QR.
- Un pilote utilise déjà **Radio Link** sur une radio EdgeTX et souhaite aussi un écran plus grand aux stands pour consulter son historique de tours et le classement. Les deux appareils restent connectés au même profil pilote en même temps.

## Pensé pour correspondre à l'application radio

Mobile Link reprend écran par écran l'application Lua EdgeTX, afin que passer de la radio au téléphone reste naturel :

- **Entraînement** : **My Practice**, **Canaux**, **Tours**, **Profil** et **Réglages**.
- **Course** : **My Race**, **File** (pendant les phases de qualification ouverte), **Programme**, **Classement**, **Profil** et **Réglages**.

Le parcours de connexion est également identique à celui de la radio : saisissez votre phrase d'appairage, confirmez votre profil pilote et rejoignez l'événement actif.

## Ce que les pilotes obtiennent sur le terrain

- **Suivi d'entraînement** : choisissez ou partagez un canal VTX `5.8 GHz`, envoyez-le à votre drone avec **Sync VTX**, visualisez votre dernier tour à côté d'une courbe d'allure, et suivez votre **Meilleur tour**, **Meill. 3-conséc** et **Moyenne**.
- **Nettoyage rapide des tours** : touchez un tour pour l'annuler ou le restaurer, puis touchez le bouton de suppression d'un tour annulé pour l'effacer définitivement.
- **Déroulement de course** : consultez votre prochaine manche, votre canal attribué et le décompte, touchez **Je suis prêt** sur la ligne de vol, prenez une place libre dans **File** en qualification ouverte et suivez le **Classement** en direct.
- **Annonces audio des tours** : entendez les bips de passage, les temps au tour annoncés et les alertes `En attente`, `À vous` et `Arrêt d'urgence` dans vos écouteurs ou sur le haut-parleur du téléphone, avec une voix neuronale intégrée ou toute voix installée sur votre téléphone.
- **Alertes directeur et écran actif** : recevez les alertes **Vibration** sous forme de son de vibration et les fenêtres **Message** du directeur de course. Mobile Link garde votre écran allumé tant qu'il est ouvert et s'adapte proprement au mode portrait comme paysage.

## Comment Sync VTX fonctionne depuis un téléphone

Votre téléphone n'émet pas directement vers votre drone. Lorsque vous touchez **Sync VTX**, SlapRF envoie le canal depuis le Hub SlapRF vers le Backpack ExpressLRS intégré à votre radio, puis votre radio règle le VTX sur votre drone.

Pour utiliser **Sync VTX** depuis Mobile Link :

- Connectez le Hub SlapRF à l'application SlapRF.
- Enregistrez votre vraie phrase d'appairage ExpressLRS sur votre profil pilote.
- Allumez votre radio à portée du Hub.

## Étapes suivantes

{{< cards cols="2" >}}
  {{< card link="../mobile-link-guide" title="Utiliser Mobile Link" icon="cursor-click" subtitle="Connectez-vous depuis un téléphone et parcourez chaque écran d'entraînement et de course." >}}
  {{< card link="../pilot-link-settings" title="Réglages et Pilot Link" icon="adjustments" subtitle="Activez Mobile Link et affichez le code QR depuis la page de configuration Pilot Link." >}}
  {{< card link="../authentication-and-pairing" title="Identité et appairage des pilotes" icon="lock-closed" subtitle="Comment fonctionnent l'appairage par phrase d'appairage, Connexion, Pas moi et Déconnexion." >}}
{{< /cards >}}
