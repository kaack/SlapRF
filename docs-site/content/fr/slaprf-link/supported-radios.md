---
title: Radios compatibles
linkTitle: Radios compatibles
description: Vérifiez quelles radios EdgeTX tactiles couleur et monochromes fonctionnent avec SlapRF Link.
weight: 6
audience: [pilots, race_directors, practice_directors]
---

SlapRF Link fonctionne sur les radios EdgeTX dotées d'un module ExpressLRS intégré et d'une puce ELRS Backpack. Il propose une interface tactile pour les radios récentes à grand écran couleur, ainsi qu'une interface compacte à la molette pour les radios monochromes dotées d'un écran suffisant, comme la RadioMaster Boxer.

## Radios tactiles couleur

| Radio | Statut | Puce Backpack | Affichage | Taille d'écran | Résolution |
| :--- | :---: | :--- | :--- | :--- | :--- |
| RadioMaster TX16S MKII | {{< yes >}} | `ESP8285` | IPS tactile | `4.3"` | `480 × 272` |
| RadioMaster TX16S MK3 | {{< unverified >}} | `ESP32-C3` | IPS tactile | `5.0"` | `800 × 480` |
| RadioMaster TX15 | {{< unverified >}} | `ESP32-C3` | IPS tactile | `3.5"` | `480 × 320` |
| RadioMaster GX15 | {{< unverified >}} | `ESP32-C3` | IPS tactile | `3.5"` | `480 × 320` |
| Jumper T15 | {{< unverified >}} | `ESP8285` | IPS tactile | `3.5"` | `480 × 320` |
| Jumper T15 DUO | {{< unverified >}} | `ESP32-C3` | IPS tactile | `3.5"` | `480 × 320` |
| Jumper T18 DUO | {{< unverified >}} | `ESP32-C3` | IPS tactile | `4.3"` | `480 × 272` |
| Jumper T22 DUO | {{< unverified >}} | `ESP32-C3` | IPS tactile | `3.5"` | `480 × 320` |
| HelloRadio V16 / V16R | {{< unverified >}} | `ESP8285` | IPS tactile | `4.3"` | `480 × 272` |
| HelloRadio V15 | {{< unverified >}} | `ESP32-C3` | IPS tactile | `4.3"` | `480 × 272` |

## Radios monochromes

| Radio | Statut | Puce Backpack | Affichage | Taille d'écran | Résolution |
| :--- | :---: | :--- | :--- | :--- | :--- |
| RadioMaster Boxer | {{< yes >}} | `ESP8285` | LCD | `2.0"` | `128 × 64` |
| RadioMaster GX12 | {{< unverified >}} | `ESP32-C3` | OLED | `2.4"` | `128 × 64` |
| RadioMaster Zorro | {{< unverified >}} | `ESP8285` | LCD | `1.8"` | `128 × 64` |
| RadioMaster Pocket | {{< unverified >}} | `ESP8285` | LCD | `1.7"` | `128 × 64` |
| RadioMaster TX12 MKII | {{< unverified >}} | `ESP8285` | LCD | `1.7"` | `128 × 64` |
| Jumper T14 | {{< unverified >}} | `ESP8285` | OLED | `2.4"` | `128 × 64` |
| Jumper T12 MAX | {{< unverified >}} | `ESP8285` | OLED | `1.7"` | `128 × 64` |
| HelloRadio V14 | {{< unverified >}} | `ESP8285` | OLED | `2.4"` | `128 × 64` |

<div class="doc-status-legend not-prose" aria-label="Légende de compatibilité des radios">
  <span class="doc-status-legend-item">{{< yes >}} <span>Vérifié sur matériel physique</span></span>
  <span class="doc-status-legend-item">{{< unverified >}} <span>Compilé, en attente de vérification sur matériel physique</span></span>
</div>

## Prérequis matériels

- **ExpressLRS intégré** : La radio doit disposer d'un module ExpressLRS intégré accompagné d'une puce ELRS Backpack. Les modules ExpressLRS externes et les versions multi-protocoles 4-en-1 ne sont pas pris en charge.
- **Écran** : Compatible avec les radios EdgeTX récentes à grand écran tactile couleur ainsi qu'avec les radios monochromes LCD ou OLED dotées d'un écran de la taille de la RadioMaster Pocket, de la Boxer ou plus grand. Les radios sans écran ou équipées d'un simple bandeau d'état miniature ne sont pas prises en charge.
- **EdgeTX `2.10` ou version ultérieure** installé sur la radio.
