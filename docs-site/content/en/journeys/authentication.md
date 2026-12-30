---
title: Enabling Authentication
weight: 10
audience: [race_directors, practice_directors]
---

Enable **Authentication** when you want to protect Race Director controls with an admin login and lock pilot sign-in to the roster you manage.

## When to Enable Authentication

- **Leave Authentication off** for solo practice, casual practice nights, and club meets where pilots pair their own radios or phones and check themselves in.
- **Turn Authentication on** for sanctioned tournaments, shared venue Wi-Fi, or `-lan` setups where spectators and pilots share the network with your timing computer and should not edit brackets, change track rules, or claim other pilots' callsigns.

## What Authentication Protects

Turning on Authentication changes access across two surfaces:

- **Main SlapRF App**: Requires your admin username and password before opening Race Director screens, and requires those credentials on REST API and MCP requests.
- **Radio Link and Mobile Link**: Turns off self-service profile pairing and profile creation automatically. Each pilot signs in on their radio or phone using the ExpressLRS binding phrase you save on their pilot profile.

## Turn On Authentication

1. Open **Settings** in the main SlapRF app and scroll to **Authentication**.
2. Switch **Basic authentication** on.
3. Enter an admin **Username** and **Password**.
4. Click **Save**. SlapRF reloads and prompts you to sign in with your new admin credentials.

## Assign Pilot Binding Phrases

When Authentication is on, add each pilot's ExpressLRS binding phrase to their profile so they can sign in from the flight line:

1. Open **Pilots** in the main SlapRF app (or the **Pilots** tab inside a practice or race).
2. Click the **SlapRF Link** icon on the pilot's row.
3. Enter the pilot's ExpressLRS binding phrase and click **Save**.

If a pilot already entered their binding phrase on their radio or phone and is waiting at the **Pilot profile not in SlapRF yet** screen, their device picks up the match right away once you click **Save**. For the pilot-side sign-in steps, see [Signing In with Authentication](/docs/slaprf-link/pilot-authentication/).

## Turn Off Authentication or Reset a Forgotten Password

- **Turn off from the UI**: Open **Settings -> Authentication** and switch **Basic authentication** off.
- **Reset if locked out on desktop**: Stop SlapRF Portable and start it once with `-no-auth` (for example `./slaprf -no-auth` or `.\slaprf.exe -no-auth`) to clear the saved admin username and password.
