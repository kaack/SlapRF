---
title: Détection de passage par IA et entraînement
linkTitle: Détection IA et entraînement
weight: 3
audience: [practice_directors, race_directors]
---

SlapRF propose deux modes de détection de passage de porte : un détecteur **IA** et un détecteur **DSP** classique à seuils. Les timers de porte diffusent les mesures brutes du signal `5.8 GHz`, tandis que le détecteur s'exécute dans SlapRF App sur votre téléphone, tablette ou ordinateur. Vous pouvez basculer entre IA et DSP à tout moment depuis l'onglet **Piste**.

## Détection IA vs DSP

| Mode | Fonctionnement | Idéal pour |
| :--- | :--- | :--- |
| **IA** | Reconnaît la forme d'un passage de porte en `5.8 GHz` grâce à un réseau de neurones (`1D-TCN`), sans réglage de seuil en dBm. | Voler immédiatement avec différentes puissances VTX, des pistes multi-portes et des salles intérieures bruyantes. |
| **DSP** | Ouvre un passage quand le signal dépasse le `Seuil d'entrée` en dBm, suit le pic et le referme sous le `Seuil de sortie`. | Contrôle manuel des seuils en dBm, tests à pied au stand et configurations nécessitant des lignes de seuil explicites. |

## Voler immédiatement avec `SlapRF Base`

SlapRF intègre un modèle nommé **`SlapRF Base (1P)`**, pré-entraîné sur de vraies télémétries de vol multi-portes. Aucun calibrage de seuils n'est requis avant de décoller.

1. Ouvrez l'onglet **Piste** de votre session dans **Entraînement** ou **Courses**.
2. Dans la carte **Détecteur de passage**, sélectionnez **`IA`**.
3. Vérifiez que **`SlapRF Base (1P)`** est sélectionné dans le menu du modèle.
4. Sous **Règles de chronométrage**, activez ou désactivez **Bip au passage**.

> [!TIP]
> Laissez **`2L Tune`** désactivé pour les vols habituels avec `SlapRF Base` ou un modèle personnalisé. Activez-le uniquement si vous voulez que le modèle s'adapte à la volée après vos deux premiers tours sur une implantation de portes inhabituelle.

## Passer aux seuils DSP classiques

Si vous préférez régler manuellement les lignes de seuil d'entrée et de sortie, basculez le détecteur sur **DSP**. Consultez [Filtrage du signal et annonces](../../timing-accuracy/signal-filtering) pour visualiser de manière interactive le nettoyage des signaux VTX bruités par le DSP.

1. Ouvrez l'onglet **Piste** dans **Entraînement** ou **Courses** et sélectionnez **`DSP`** dans la carte **Détecteur de passage**.
2. Lancez votre session et effectuez 2 à 3 passages dans la porte. Les portes démarrent à `-58 dBm` en entrée et `-68 dBm` en sortie, et conservent ces valeurs tant que vous ne les modifiez pas.
3. Ouvrez **Signaux**, sélectionnez la pastille d'un timer, puis faites glisser les curseurs **Entrée** et **Sortie**, appuyez sur **Calibrer** ou ouvrez **Réglage fin** :
   - **Seuil d'entrée (`dBm`)** : remontez-le vers `0 dBm` si des couloirs voisins créent de faux déclenchements. Abaissez-le si des passages rapides ou larges sont manqués.
   - **Seuil de sortie (`dBm`)** : gardez-le `6 dB` à `12 dB` sous le **Seuil d'entrée** afin que de brèves baisses de signal ne découpent pas un passage unique en deux.
   - **Bip au passage** : choisissez **`Désactivé`**, **`Entrée`**, **`Pic`** ou **`Sortie`**.

## Entraîner ou affiner un modèle IA personnalisé

Bien que `SlapRF Base` fonctionne dès le premier vol, vous pouvez affiner `SlapRF Base` ou entraîner un modèle dédié sur vos propres sessions pour l'adapter à une puissance VTX précise, une polarisation d'antenne, un gymnase ou des portes très rapprochées.

SlapRF enregistre automatiquement les ondes RSSI brutes `.rfbin` pendant chaque session d'**Entraînement**.

{{% steps %}}

### Enregistrer une session d'entraînement

Connectez vos timers, démarrez une session d'**Entraînement** et volez un ou plusieurs packs à votre rythme habituel. Mettez la session en pause une fois terminé.

### Vérifier et corriger les passages

Ouvrez l'onglet **Révision** de votre session d'**Entraînement** et cliquez sur **RSSI** sur le Tour 1 pour ouvrir l'éditeur d'onde par tour :
- Utilisez **Préc.** et **Suiv.** dans la barre d'outils du graphique pour parcourir chaque tour.
- Si vous avez changé de batterie en cours de session sans mettre en pause, cliquez sur **Coupure** dans l'en-tête de la fenêtre pendant le temps mort afin d'exclure l'arrêt des tours et des données d'entraînement.
- Pour corriger un passage manqué ou parasite, déverrouillez le graphique (icône `Cadenas`), cliquez sur **`+`** pour placer un passage manquant au sommet du pic RSSI, déplacez les marqueurs existants sur le vrai pic ou cliquez sur **`×`** sur les faux déclenchements.
- Sur ordinateur, vous pouvez également cliquer sur **Auto-Label** pour étiqueter automatiquement les passages dans l'ordre de la piste.

### Affiner ou entraîner dans Entraînement IA

Ouvrez l'onglet **Entraînement IA** de votre session d'**Entraînement** :
- **Affiner un modèle existant (recommandé)** : sélectionnez **`SlapRF Base`** (ou tout modèle entraîné) dans la liste. Cochez **Inclure d'autres entraînements** pour combiner plusieurs sessions, puis cliquez sur **Affiner**. SlapRF conserve le modèle d'origine intact, enregistre une nouvelle copie nommée **`SlapRF Base FT`** (puis **`SlapRF Base FT (1)`**, **`SlapRF Base FT (2)`**, etc.) et la sélectionne automatiquement.
- **Ajouter un modèle nommé (entraîner de zéro ou affiner)** : saisissez un nom dans **Rechercher ou ajouter un modèle...** et cliquez sur **`+ Ajouter`**. Réglez **Modèle de base** sur **`Vide (entraîner de zéro)`** et cliquez sur **Entraîner**, ou choisissez un modèle existant dans **Modèle de base** et cliquez sur **Affiner** pour l'adapter dans votre nouveau modèle nommé.

### Comparer la précision et activer

Une fois l'entraînement terminé (généralement en moins de 90 secondes sur ordinateur portable ou téléphone), consultez le tableau comparatif **DSP vs IA** (`Passages trouvés`, `Faux déclenchements` et `Précision`). Sélectionnez votre nouveau modèle dans **Piste -> Détecteur de passage** pour voler avec en **Entraînement** ou en **Courses**.

{{% /steps %}}

## Partager des modèles et jeux de données entre appareils

En bas de l'onglet **Entraînement IA**, utilisez **Exporter le lot** et **Importer un lot** pour transférer une archive portable `.tar.gz` contenant vos sessions d'entraînement étiquetées, vos ondes `.rfbin` et vos modèles personnalisés entre votre téléphone et votre ordinateur.
