---
title: Activer l'authentification
weight: 10
audience: [race_directors, practice_directors]
---

Activez **Authentification** lorsque vous souhaitez protéger les commandes du directeur de course par un compte administrateur et restreindre la connexion des pilotes à la liste que vous gérez.

## Quand activer l'authentification

- **Laissez l'authentification désactivée** pour l'entraînement solo, les soirées d'entraînement libres et les rencontres de club où les pilotes appairent eux-mêmes leur radio ou leur téléphone et s'inscrivent en autonomie.
- **Activez l'authentification** pour les compétitions officielles, les réseaux Wi-Fi partagés sur site ou les configurations `-lan` où spectateurs et pilotes partagent le réseau avec votre ordinateur de chronométrage et ne doivent pas modifier les tableaux, changer les règles de piste ni revendiquer le pseudo d'un autre pilote.

## Ce que protège l'authentification

Activer l'authentification modifie l'accès sur deux interfaces :

- **Application principale SlapRF** : demande votre identifiant et votre mot de passe administrateur avant d'ouvrir les écrans directeur de course, ainsi que pour les requêtes API REST et MCP.
- **Radio Link et Mobile Link** : désactive automatiquement l'appairage et la création de profil en libre-service. Chaque pilote se connecte sur sa radio ou son téléphone à l'aide de la phrase d'appairage ExpressLRS que vous enregistrez sur son profil pilote.

## Activer l'authentification

1. Ouvrez **Réglages** dans l'application principale SlapRF et faites défiler jusqu'à **Authentification**.
2. Activez **Authentification basique**.
3. Saisissez un **Identifiant** et un **Mot de passe** administrateur.
4. Cliquez sur **Enregistrer**. SlapRF se recharge et vous invite à vous connecter avec vos nouveaux identifiants administrateur.

## Attribuer les phrases d'appairage des pilotes

Lorsque l'authentification est active, ajoutez la phrase d'appairage ExpressLRS de chaque pilote à son profil pour lui permettre de se connecter depuis la ligne de vol :

1. Ouvrez **Pilotes** dans l'application principale SlapRF (ou l'onglet **Pilotes** d'un entraînement ou d'une course).
2. Cliquez sur l'icône **SlapRF Link** sur la ligne du pilote.
3. Saisissez la phrase d'appairage ExpressLRS du pilote et cliquez sur **Enregistrer**.

Si un pilote a déjà saisi sa phrase d'appairage sur sa radio ou son téléphone et patiente sur l'écran **Profil pilote pas encore dans SlapRF**, son appareil détecte immédiatement la correspondance dès que vous cliquez sur **Enregistrer**. Pour la procédure de connexion côté pilote, consultez [Se connecter avec l'authentification](/docs/fr/slaprf-link/pilot-authentication/).

## Désactiver l'authentification ou réinitialiser un mot de passe oublié

- **Désactiver depuis l'interface** : ouvrez **Réglages -> Authentification** et désactivez **Authentification basique**.
- **Réinitialiser en cas de blocage sur ordinateur** : arrêtez SlapRF Portable et lancez-le une fois avec `-no-auth` (par exemple `./slaprf -no-auth` ou `.\slaprf.exe -no-auth`) pour effacer l'identifiant et le mot de passe administrateur enregistrés.
