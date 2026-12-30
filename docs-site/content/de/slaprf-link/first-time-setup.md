---
title: "Ersteinrichtung"
linkTitle: "Ersteinrichtung"
description: "Verbinde deine EdgeTX-Fernsteuerung mit dem lokalen 2.4-GHz-WLAN und verknüpfe deine ExpressLRS-Bindephrase mit deinem Pilotenprofil."
weight: 6
---

Sobald du die Firmware auf deine Fernsteuerung geflasht und die Lua-App auf die SD-Karte geladen hast, öffne die Lua-App **SlapRF Link** auf deiner Fernsteuerung, um dich mit dem lokalen WLAN zu verbinden und dein Pilotenprofil zu verknüpfen.

> [!NOTE]
> Du nutzt ein Handy statt einer Fernsteuerung? Siehe [Mobile Link verwenden](../mobile-link-guide/).

## Schritt 1: Mit lokalem WLAN verbinden

Verbinde deine Fernsteuerung mit demselben `2.4 GHz`-WLAN wie das Smartphone, Tablet oder den Laptop, auf dem die SlapRF App läuft, etwa einem Smartphone-Hotspot, Laptop-Hotspot, Heim-WLAN oder Event-WLAN.

{{< tabs >}}

{{< tab name="An der Fernsteuerung" >}}
1. Öffne die Lua-App **SlapRF Link** auf deiner Fernsteuerung.
2. Falls der Backpack-Hotspot aktiv ist, wähle `Turn Off Hotspot`.
3. Wähle dein `2.4 GHz`-WLAN aus der Suchliste oder wähle `More -> Hidden SSID` für ein verstecktes Netzwerk. Um mit dem Scrollrad durch die Liste zu blättern, drücke zuerst `ENTER` auf dem markierten Listenfeld. Siehe [Steuerung & Navigation](../controls-and-navigation/).
4. Gib das WLAN-Passwort ein und bestätige.
{{< /tab >}}

{{< tab name="Per Smartphone oder Laptop" >}}
1. Öffne die Lua-App **SlapRF Link** auf deiner Fernsteuerung und wähle auf dem WLAN-Bildschirm `More -> Web Portal -> Start Hotspot`.
2. Verbinde dein Smartphone oder deinen Laptop mit dem auf der Fernsteuerung angezeigten WLAN-Hotspot **`SlapRF Link XXXX`** und dem Passwort **`slaprflink`**.
3. Warte, bis sich das Portal automatisch öffnet, oder rufe **`http://10.0.0.1`** (`http://slaprf-link-xxxx.local`) im Browser auf.
4. Wähle dein `2.4 GHz`-WLAN, gib das Passwort ein und klicke auf `Save & connect`.
5. Verbinde dein Smartphone oder deinen Laptop wieder mit deinem regulären WLAN.
{{< /tab >}}

{{< /tabs >}}

Deine Fernsteuerung speichert bis zu 5 WLAN-Netzwerke und verbindet sich beim nächsten Einschalten automatisch erneut.

## Schritt 2: Bindephrase verknüpfen

SlapRF erkennt deine Fernsteuerung anhand deiner ExpressLRS-Bindephrase und meldet dich automatisch in deinem Pilotenprofil an.

| Wie du geflasht hast | Was zu tun ist |
| :--- | :--- |
| Per USB mit dem Radio-Flasher geflasht | Kein weiterer Schritt nötig. Der Flasher übernimmt deine bestehende ExpressLRS-Bindephrase automatisch und verknüpft dein Backpack bereits beim Flashen. |
| Kabellos aktualisiert (`.bin`) oder Bindephrase später geändert | ExpressLRS `4.1+` synchronisiert sich beim Öffnen der Lua-App automatisch; unter ExpressLRS `3.x` tippe bei Aufforderung auf `Sync from Radio`. |

## Schritt 3: Pilotenprofil auswählen

1. Stelle sicher, dass die SlapRF App auf dem Zeitnahme-Laptop, Tablet oder Smartphone geöffnet ist.
2. Die Lua-App findet die SlapRF App im WLAN automatisch.
3. Ist deine Bindephrase bereits in deinem SlapRF-Pilotenprofil hinterlegt, meldet dich die Lua-App sofort an. Tippe auf `Continue`, um direkt in das aktive Training oder Rennen zu springen.
4. Bist du zum ersten Mal an der Strecke, wähle dein Callsign aus der Pilotenliste oder erstelle ein neues Profil, um diese Fernsteuerung zu verknüpfen.
5. Falls ein Router die automatische Erkennung blockiert, wähle auf dem WLAN-Bildschirm der Fernsteuerung `More -> Server IP` oder öffne das [Backpack-Webportal](../backpack-web-portal/) unter `Server -> SlapRF server` und trage die IP-Adresse des SlapRF-Computers ein.
