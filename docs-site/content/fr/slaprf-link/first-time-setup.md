---
title: Première configuration
weight: 7
audience: [pilots]
---

Connectez votre radio EdgeTX, votre téléphone ou votre tablette au Wi-Fi de la piste, associez votre phrase d'appairage ExpressLRS et rejoignez l'entraînement ou la course active.

{{< link-device-selector >}}

## Étape 1 : Se connecter au Wi-Fi de la piste

{{< link-device-only id="radio" >}}
Connectez votre radio EdgeTX au même réseau Wi-Fi `2.4 GHz` que le téléphone, la tablette ou l'ordinateur portable qui exécute l'application SlapRF, comme un partage de connexion mobile, un point d'accès PC, un Wi-Fi domestique ou le Wi-Fi de l'événement. Une fois votre [radio flashée](../flashing-and-installation/) et l'application Lua copiée sur votre carte SD, ouvrez **SlapRF Link** sur votre radio :

{{< tabs >}}

{{< tab name="Sur la radio" >}}
1. Ouvrez l'application Lua **SlapRF Link** sur votre radio.
2. Si le point d'accès du Backpack est actif, sélectionnez **Turn Off Hotspot**.
3. Choisissez votre réseau Wi-Fi `2.4 GHz` dans la liste détectée, ou sélectionnez **More -> Hidden SSID** pour un réseau masqué. Pour faire défiler la liste à la molette, appuyez d'abord sur **ENTER** sur le cadre de liste sélectionné. Consultez [Commandes et navigation](../controls-and-navigation/).
4. Saisissez le mot de passe Wi-Fi et validez.
{{< /tab >}}

{{< tab name="Depuis un téléphone ou un ordinateur" >}}
1. Ouvrez l'application Lua **SlapRF Link** sur votre radio et sélectionnez **More -> Web Portal -> Start Hotspot** sur l'écran Wi-Fi.
2. Sur votre téléphone ou votre ordinateur, connectez-vous au point d'accès Wi-Fi **`SlapRF Link XXXX`** affiché sur votre radio avec le mot de passe **`slaprflink`**.
3. Attendez l'ouverture automatique du portail, ou ouvrez **`http://10.0.0.1`** (`http://slaprf-link-xxxx.local`) dans votre navigateur.
4. Choisissez votre réseau Wi-Fi `2.4 GHz`, saisissez son mot de passe et cliquez sur **Save & connect**.
5. Reconnectez votre téléphone ou votre ordinateur à votre réseau Wi-Fi habituel.
{{< /tab >}}

{{< /tabs >}}

Votre radio mémorise jusqu'à 5 réseaux Wi-Fi et se reconnecte automatiquement au prochain allumage.
{{< /link-device-only >}}

{{< link-device-only id="mobile" >}}
1. Connectez votre téléphone ou votre tablette au même réseau Wi-Fi ou partage de connexion que l'ordinateur de chronométrage SlapRF.
2. Demandez au directeur de course d'activer **Mobile Link** et d'afficher le code **QR Mobile Link** depuis la page de configuration **Pilot Link** dans l'application principale SlapRF.
3. Scannez le code QR avec votre appareil photo pour ouvrir Mobile Link dans votre navigateur.

Si votre appareil photo ne parvient pas à scanner le code, saisissez dans votre navigateur l'adresse affichée sous le code QR (par exemple `http://192.168.1.26:8090/fly/`).
{{< /link-device-only >}}

## Étape 2 : Saisir votre phrase d'appairage

{{< link-device-only id="radio" >}}
SlapRF utilise votre phrase d'appairage ExpressLRS pour reconnaître votre radio et l'associer à votre profil pilote :

| Méthode de flash utilisée | Marche à suivre |
| :--- | :--- |
| Flash en USB avec le flasheur radio | Aucune action supplémentaire requise. Le flasheur conserve votre phrase d'appairage ExpressLRS existante et lie votre Backpack pendant le flash. |
| Mise à jour sans fil (`.bin`) ou changement ultérieur de phrase d'appairage | ExpressLRS `4.1+` se synchronise automatiquement à l'ouverture de l'application Lua. Sous ExpressLRS `3.x`, sélectionnez **Sync from Radio** si l'écran le demande. |
{{< /link-device-only >}}

{{< link-device-only id="mobile" >}}
1. Saisissez votre phrase d'appairage ExpressLRS dans le champ de connexion.
2. Touchez **Continuer**, ou touchez **Connexion** si le directeur de course a activé l'[Authentification](../pilot-authentication/) pour l'événement.

Mobile Link enregistre votre phrase d'appairage dans le navigateur de cet appareil pour vous permettre de toucher **Reprendre** lors de vos prochaines visites.
{{< /link-device-only >}}

## Étape 3 : Confirmer votre profil pilote et rejoindre

{{< link-device-only id="radio" >}}
1. Vérifiez que l'application SlapRF est ouverte sur l'ordinateur portable, la tablette ou le téléphone de chronométrage.
2. L'application Lua détecte automatiquement l'application SlapRF sur le réseau Wi-Fi.
3. Si votre phrase d'appairage correspond déjà à un profil pilote, touchez **Continue as `<Callsign>`**, puis rejoignez l'entraînement ou la course active.
4. S'il s'agit de votre première visite lors d'une session ouverte, choisissez votre pseudo dans la liste des pilotes (ou créez un nouveau profil) pour appairer votre radio. Consultez [Identité et appairage des pilotes](../authentication-and-pairing/).
5. Si un routeur bloque la découverte automatique, sélectionnez **More -> Server IP** sur l'écran Wi-Fi de la radio (ou ouvrez le [Portail Web du Backpack](../backpack-web-portal/) sous **Server -> SlapRF server**) et saisissez l'adresse IP de l'ordinateur SlapRF.
{{< /link-device-only >}}

{{< link-device-only id="mobile" >}}
1. Si votre phrase d'appairage correspond déjà à un profil pilote, touchez **Continuer en tant que `<Pseudo>`**.
2. S'il s'agit de votre première visite lors d'une session ouverte, touchez **Existant** pour choisir votre pseudo dans la liste, ou **Créer un profil** pour vous ajouter, puis confirmez avec **Continuer en tant que `<Pseudo>`**. Consultez [Identité et appairage des pilotes](../authentication-and-pairing/).
3. Touchez **Rejoindre l'entraînement** ou **Rejoindre la course** dès qu'une session est en cours. Si aucune session n'a encore démarré, laissez l'écran **Aucune épreuve active** ouvert : il se met à jour dès que le directeur de course en lance une.

Pour découvrir l'ensemble des écrans d'entraînement et de course sur téléphone ou tablette, consultez [Utiliser Mobile Link](../mobile-link-guide/).
{{< /link-device-only >}}
