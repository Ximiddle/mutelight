# Mutelight

Lights a Razer keyboard based on what Discord is doing: muted, deafened, in a call, talking, notifications, connecting and disconnecting. Every key can be set separately for every event.

![Mutelight](docs/screenshot.png)

## Install

1. Open **Releases** on the right side of this page and download **Mutelight-Setup.exe**.
2. Run it. Windows may say it doesn't recognize the app, because the installer isn't signed. Click **More info**, then **Run anyway**.
3. Click **Connect**, then **Authorize** in the Discord window that pops up.

You need Windows, the Discord desktop app (not the browser version), and Razer Synapse with its Chroma app. If the lights don't change, open Razer's Chroma app and turn on **Chroma Apps**.

Turning **Lighting** off, or quitting from the tray icon, gives the keyboard back to Razer.

## Using it

- Pick an event on the left, then pick an effect. Changes save by themselves and show on the keyboard for a few seconds.
- Click a key, or drag across several, to give them their own effect. Shift or Ctrl adds to the selection.
- **Keep current lights** leaves the rest of the keyboard alone. Set it for Muted and make only M red, for example.

## One-time setup for whoever publishes this

Discord only shares mute and notification status with approved apps, or with people on an app's tester list (up to 50). So the publisher makes a free Discord application and invites each user:

1. Go to <https://discord.com/developers/applications> and create an application.
2. In **OAuth2**, turn on **Public Client** and add the redirect `http://localhost`. Save.
3. In **App Testers**, invite each person by Discord username. They must accept the invite.
4. Copy the **Application ID** from **General Information** into `discord.json`:
   ```json
   { "clientId": "1234567890123456789" }
   ```
5. Push to `main`. GitHub builds the installer and puts it on the Releases page in a few minutes.

The application ID is public and safe to commit. Never put the client secret here; the app doesn't use it.

## Privacy

Mutelight talks only to Discord and to Razer's software on the same PC. Discord sends the text of a message along with its notification; Mutelight ignores it and stores nothing. The Discord sign-in is encrypted with the Windows account.

## Build it yourself

Node 22: `npm install`, `npm test`, `npm start`, `npm run dist`.

Not affiliated with Discord or Razer. MIT license. The Barlow font is under the SIL Open Font License.
