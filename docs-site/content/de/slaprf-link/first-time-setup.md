---
title: Ersteinrichtung
weight: 7
audience: [pilots]
---

Verbinde deine EdgeTX-Fernsteuerung oder dein Handy bzw. Tablet mit dem Strecken-WLAN, verknüpfe deine ExpressLRS-Bindephrase und tritt dem aktiven Training oder Rennen bei.

{{< link-device-selector >}}

## Schritt 1: Mit dem Strecken-WLAN verbinden

{{< link-device-only id="radio" >}}
Verbinde deine EdgeTX-Fernsteuerung mit demselben `2.4 GHz`-WLAN wie das Smartphone, Tablet oder den Laptop, auf dem die SlapRF App läuft, etwa einem Smartphone-Hotspot, Laptop-Hotspot, Heim-WLAN oder Event-WLAN. Sobald du [deine Fernsteuerung geflasht](../flashing-and-installation/) und die Lua-App auf deine SD-Karte kopiert hast, öffne **SlapRF Link** auf deiner Fernsteuerung:

{{< tabs >}}

{{< tab name="An der Fernsteuerung" >}}
1. Öffne die Lua-App **SlapRF Link** auf deiner Fernsteuerung.
2. Falls der Backpack-Hotspot eingeschaltet ist, wähle **Turn Off Hotspot**.
3. Wähle dein `2.4 GHz`-WLAN aus der Suchliste oder wähle **More -> Hidden SSID** für ein verstecktes Netzwerk. Um mit dem Scrollrad durch die Liste zu blättern, drücke zuerst **ENTER** auf dem markierten Listenfeld. Siehe [Steuerung & Navigation](../controls-and-navigation/).
4. Gib das WLAN-Passwort ein und bestätige.
{{< /tab >}}

{{< tab name="Per Smartphone oder Laptop" >}}
1. Öffne die Lua-App **SlapRF Link** auf deiner Fernsteuerung und wähle auf dem WLAN-Bildschirm **More -> Web Portal -> Start Hotspot**.
2. Verbinde dein Smartphone oder deinen Laptop mit dem auf der Fernsteuerung angezeigten WLAN-Hotspot **`SlapRF Link XXXX`** und dem Passwort **`slaprflink`**.
3. Warte, bis sich das Portal automatisch öffnet, oder rufe **`http://10.0.0.1`** (`http://slaprf-link-xxxx.local`) im Browser auf.
4. Wähle dein `2.4 GHz`-WLAN, gib das Passwort ein und klicke auf **Save & connect**.
5. Verbinde dein Smartphone oder deinen Laptop wieder mit deinem gewohnten WLAN.
{{< /tab >}}

{{< /tabs >}}

Deine Fernsteuerung merkt sich bis zu 5 WLAN-Netzwerke und verbindet sich beim nächsten Einschalten automatisch erneut.
{{< /link-device-only >}}

{{< link-device-only id="mobile" >}}
1. Verbinde dein Handy oder Tablet mit demselben WLAN oder Hotspot wie den SlapRF Zeitnahme-Rechner.
2. Bitte den Rennleiter, **Mobile Link** einzuschalten und auf der Konfigurationsseite **Pilot Link** in der SlapRF Haupt-App den **Mobile Link QR**-Code anzuzeigen.
3. Scanne den QR-Code mit deiner Kamera, um Mobile Link im Browser zu öffnen.

Kann deine Kamera den Code nicht scannen, tippe die unter dem QR-Code angezeigte Adresse direkt in deinen Browser ein (zum Beispiel `http://192.168.1.26:8090/fly/`).
{{< /link-device-only >}}

## Schritt 2: Bindephrase eingeben

{{< link-device-only id="radio" >}}
SlapRF nutzt deine ExpressLRS-Bindephrase, um deine Fernsteuerung zu erkennen und deinem Pilotenprofil zuzuordnen:

| Wie du geflasht hast | Was zu tun ist |
| :--- | :--- |
| Per USB mit dem Radio-Flasher geflasht | Kein weiterer Schritt nötig. Der Flasher behält deine bestehende ExpressLRS-Bindephrase bei und verknüpft dein Backpack bereits beim Flashen. |
| Kabellos aktualisiert (`.bin`) oder Bindephrase später geändert | ExpressLRS `4.1+` synchronisiert sich beim Öffnen der Lua-App automatisch. Unter ExpressLRS `3.x` wähle bei Aufforderung **Sync from Radio**. |
{{< /link-device-only >}}

{{< link-device-only id="mobile" >}}
1. Gib deine ExpressLRS-Bindephrase in das Anmeldefeld ein.
2. Tippe auf **Fortfahren**, oder tippe auf **Anmelden**, falls der Rennleiter für das Event die [Authentifizierung](../pilot-authentication/) aktiviert hat.

Mobile Link speichert deine Bindephrase im Browser auf diesem Gerät, sodass du bei künftigen Besuchen direkt auf **Weiter** tippen kannst.
{{< /link-device-only >}}

## Schritt 3: Pilotenprofil bestätigen & beitreten

{{< link-device-only id="radio" >}}
1. Stelle sicher, dass die SlapRF App auf dem Zeitnahme-Laptop, Tablet oder Smartphone geöffnet ist.
2. Die Lua-App findet die SlapRF App im WLAN automatisch.
3. Passt deine Bindephrase bereits zu einem Pilotenprofil, tippe auf **Sign in as `<Callsign>`** und tritt dem aktiven Training oder Rennen bei.
4. Bist du zum ersten Mal bei einer offenen Session dabei, wähle dein Callsign aus der Pilotenliste (oder lege ein neues Profil an), um deine Fernsteuerung zu koppeln. Siehe [Pilotenidentität & Kopplung](../authentication-and-pairing/).
5. Falls ein Router die automatische Erkennung blockiert, wähle auf dem WLAN-Bildschirm der Fernsteuerung **More -> Server IP** (oder öffne das [Backpack-Webportal](../backpack-web-portal/) unter **Server -> SlapRF server**) und gib die IP-Adresse des SlapRF-Rechners ein.
{{< /link-device-only >}}

{{< link-device-only id="mobile" >}}
1. Passt deine Bindephrase bereits zu einem Pilotenprofil, tippe auf **Anmelden als `<Callsign>`**.
2. Bist du zum ersten Mal bei einer offenen Session dabei, tippe auf **Vorhandenes**, um dein Callsign aus der Teilnehmerliste zu wählen, oder auf **Profil erstellen**, um dich selbst anzulegen, und bestätige mit **Anmelden als `<Callsign>`**. Siehe [Pilotenidentität & Kopplung](../authentication-and-pairing/).
3. Tippe auf **Training beitreten** oder **Rennen beitreten**, sobald eine Session läuft. Ist noch keine Session gestartet, lass den Bildschirm **Kein aktives Event** geöffnet; er aktualisiert sich automatisch, sobald der Rennleiter eine Session startet.

Einen vollständigen Rundgang durch die Trainings- und Rennbildschirme auf Smartphone oder Tablet findest du unter [Mobile Link verwenden](../mobile-link-guide/).
{{< /link-device-only >}}
