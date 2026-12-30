---
title: Organiser une course
weight: 4
audience: [race_directors]
---

SlapRF intègre un espace complet de direction de course pour les courses de club, les qualifications, les tableaux à élimination et les événements de chapitre MultiGP.

## Créer ou importer

Ouvrez **Courses** dans la navigation principale pour créer un événement :

| Option | Fonctionnement |
| :--- | :--- |
| Modèles intégrés | Démarrez à partir de Qualification + Finales, Double élimination, Simple élimination, Qualification ouverte, Finales aux points, Chase the Ace ou un format personnalisé vierge. |
| Import MultiGP | Ajoutez la clé API de votre chapitre dans **Réglages -> MultiGP** pour importer directement depuis MultiGP les pilotes inscrits, les canaux VTX et les séries de l'événement. |

## Piste et règles de chronométrage

Dans l'espace d'un événement, ouvrez **Piste** pour configurer le tracé de cette course :

- Glissez les timers actifs sur la ligne de piste dans l'ordre de vol et cliquez sur le drapeau à damier sous la porte Départ / Arrivée.
- Pour les timers SlapRF, sélectionnez **IA** ou **DSP** dans **Détecteur de passage**. Voir [Détection IA et entraînement](../ai-crossing-detection).
- Définissez les **Règles de chronométrage** globales de la piste, ou sélectionnez la pastille d'un timer pour surcharger les règles d'une porte précise.

Chaque course enregistre sa piste et ses règles indépendamment. Une fois une course terminée ou abandonnée, sa piste et ses règles passent en lecture seule.

## Format et manches

Dans l'espace d'un événement, ouvrez **Format** pour configurer les phases, les règles de progression et la composition des manches avec l'un des deux éditeurs :

- **Canevas de format** : déplacez visuellement les blocs de phases et reliez les flux de qualification, par exemple en envoyant le Top 8 des qualifications vers le tableau principal à double élimination et les places 9 à 16 en consolante.
- **Tableau de configuration** : modifiez le nombre de manches, les places pilotes, les canaux VTX, la durée des manches et le barème de points.

> [!TIP]
> Activez le mode **Simulateur** avant le jour de course pour tester de bout en bout vos progressions de phases, vos règles de qualification et vos départages sans matériel.

## Contrôle de course en direct

Basculez sur l'onglet **Course** lorsque les pilotes se présentent sur la ligne de vol :

1. Sélectionnez la prochaine manche et vérifiez l'attribution des canaux VTX. Si les pilotes utilisent des ExpressLRS Backpacks, cliquez sur **Envoyer les canaux** pour régler sans fil les canaux de leurs lunettes et du VTX de leur drone avant l'armement (voir [Contrôle VTX en course](../vtx-control/)).
2. Cliquez sur **Démarrer la manche**. SlapRF diffuse l'annonce de mise en place, exécute le délai de départ configuré, déclenche la sirène de départ et arme la détection de passage.
3. Pendant la manche, le classement en direct, les écarts de partiels et les annonces vocales de tête de course et de tours se mettent à jour en temps réel. À la fin du chronomètre, la sirène de fin retentit tandis que le chronométrage reste ouvert jusqu'à ce que les pilotes en vol terminent leur tour en cours.
4. Cliquez sur **Manche suivante** pour avancer ; lorsqu'une phase se termine, les tableaux suivants sont remplis automatiquement.

## Révision commissaire

Lorsqu'un pilote conteste un passage manqué ou un faux départ, ouvrez le panneau de révision de la manche terminée dans le **Contrôle de course** pour inspecter l'onde RSSI Départ / Arrivée enregistrée avec chaque marqueur de passage. Le directeur de course peut invalider un faux passage, insérer un passage manqué exactement sur son pic RSSI ou programmer une manche à recourir, avec mise à jour immédiate du classement (voir [Gestion des tours, passages et coupures](../managing-laps)).

## Résultats et MultiGP

Ouvrez la vue podium à tout moment pour consulter le classement général de l'événement. Pour les courses de chapitre MultiGP, cliquez sur **Publier sur MultiGP** afin d'envoyer les temps des séries terminées et le classement final sur la page MultiGP de votre événement.
