<p align="center">
  <img src="docs/media/hygrow-software-banner.jpg" width="100%" alt="Hydroponic foliage beside a tablet and phone with stylized sensor readings">
</p>

<h1 align="center">HyGrow Software</h1>

<p align="center"><strong>Monitor your grow system and manage crops from planting to sale.</strong></p>

<p align="center">
  <a href="https://github.com/Keys-3/HyGrow_Software/releases/latest"><img src="https://img.shields.io/github/v/release/Keys-3/HyGrow_Software?label=release&color=0E4F3B" alt="Latest release"></a>
  <a href="https://github.com/Keys-3/HyGrow_Software/actions/workflows/verify.yml"><img src="https://github.com/Keys-3/HyGrow_Software/actions/workflows/verify.yml/badge.svg?branch=main" alt="Software verification"></a>
  <a href="https://expo.dev/sdk/58"><img src="https://img.shields.io/badge/Expo-SDK%2058-292929" alt="Expo SDK 58"></a>
  <a href="https://reactnative.dev/releases/overview"><img src="https://img.shields.io/badge/React%20Native-0.88-292929" alt="React Native 0.88"></a>
</p>

<p align="center">
  <a href="https://hygrow-india.duckdns.org/">Open web app</a> ·
  <a href="https://github.com/Keys-3/HyGrow_Software/releases/latest">Android and iOS releases</a> ·
  <a href="https://github.com/Keys-3/HyGrow_Software/releases/latest/download/apps.json">LiveContainer source</a> ·
  <a href="#run-locally">Local setup</a>
</p>

This repository contains the Android, iOS, and web app for [HyGrow](https://github.com/Vaibhavsh0120/HyGrow) and its Express API.

| Feature | What it does |
| --- | --- |
| **Dashboard** | Shows the selected device’s readings, recent trends, and sensor alerts. |
| **Plant Logs** | Tracks a crop from planting to harvest with daily readings, photos, notes, and exports. |
| **Device setup** | Pairs boards over Bluetooth. Supported browsers and the mobile app find the selected device automatically for Direct readings. |
| **Firmware updates** | Installs a released firmware build from Manage Devices while the board is connected to the internet. |
| **Inventory and Market** | Manages stock, listings, and orders, with server-validated checkout. |
| **Plant tools** | Runs enabled disease, growth, and chat services through the API. |

## Pair a borrowed board

Hold **BOOT** for three seconds and release it. In **Manage Devices → Add device**, select the board. Choose **Keep saved Wi-Fi** if the board can still reach its saved network, or **Connect to a new Wi-Fi network** to enter the new location’s 2.4 GHz Wi-Fi details. Enter the **Device access password** the owner gave you to finish. Keeping saved Wi-Fi during pairing requires firmware 3.2.11 or later. The original account stays first owner. The borrower is added as a shared owner once the board confirms pairing online.

After first pairing, set a unique device access password in the board’s **Connection settings**. Hold **BOOT** for three seconds to connect over Bluetooth from the mobile app or a supported desktop browser.

## Sensor calibration

In **Calibrate sensor**, select TDS, water level, or pH. The web app opens the selected calibration in a separate Web Doctor tab. The mobile app opens Web Doctor in its in-app browser. Connect to the same Wi-Fi as the board for calibration.

## Firmware updates

In **Manage Devices**, open a paired board, select **Firmware update**, and choose **Update firmware** when an update is available. The board needs power and internet access. The phone or browser can be on a different network, and the board continues the update if the page closes. The update card shows transfer progress and waits for the board to confirm the new version after restarting. Direct readings and calibration still use the local network.

Boards on 3.2.6 or earlier need one USB installation of the enrolled 3.2.7 firmware. During this setup, verify the installed bootloader supports rollback using the procedure in the IoT repository. An update writes the inactive app slot and preserves Wi-Fi, pairing, calibration, and LittleFS. The ESP32 verifies the download before activating it and keeps the previous app if the trial boot fails.

The owner can open **Restore firmware** on a supported board to restore the previous version or choose an earlier compatible release. The app and maintenance CLI use official releases from the firmware repository.

```powershell
node scripts/firmware-update.mjs status --device esp32-0123456789ab
node scripts/firmware-update.mjs releases --device esp32-0123456789ab
node scripts/firmware-update.mjs install --device esp32-0123456789ab --version 3.2.13 --wait
node scripts/firmware-update.mjs restore --device esp32-0123456789ab --version 3.2.9 --wait
```

Use your paired device ID. Check `status` for the available update or `releases` for compatible restore versions. Supply the authorized owner's session in `HYGROW_OWNER_TOKEN` or use `HYGROW_OWNER_EMAIL` and `HYGROW_OWNER_PASSWORD` supplied through the environment. Keep credentials in the team's secret store. The script uses the same ownership checks and update queue as the app.

## System design

```mermaid
flowchart LR
    Web["Hosted web app"] -->|"Same-origin API proxy"| Primary["Express API on Coolify"]
    Mobile["Android and iOS app"] -->|"HTTPS account and device requests"| Primary
    Mobile <-->|"Bluetooth setup and encrypted LAN status"| Board["Enrolled ESP32"]
    Web -->|"Bluetooth setup on supported browsers"| Board
    Board -->|"Signed HTTPS telemetry"| Primary
    Primary <-->|"Accounts, devices, crop history, photos and market records"| Postgres[("PostgreSQL")]
    Primary -->|"Rate limits and temporary coordination"| Redis[("Redis")]
    Postgres -->|"Committed telemetry outbox"| Worker["Telemetry worker"]
    Worker -->|"Raw samples with seven-day retention"| Mongo[("MongoDB")]
```

The API checks the account session and device membership before serving device or crop data. The mobile app can also read Direct status over local Wi-Fi using its saved key for the current ownership period. The hosted web app uses the API. See the [device setup and telemetry flow](docs/TELEMETRY.md) and [research figures](https://github.com/Vaibhavsh0120/HyGrow/tree/main/HyGrow_Docs/research/architecture).

## Run locally

From this repository, open PowerShell 5.1+ with Node.js 22.13+ installed. Install `age` if you need the encrypted environment backups. Run `.\dev.ps1` and choose a number.

| Number | Option |
| --- | --- |
| **1** | Set up the project |
| **2** | Decrypt environment backups |
| **3** | Encrypt environment backups |
| **4** | Check environment files against templates |
| **5** | Run the frontend and backend locally |
| **6** | Run the frontend with the hosted backend |
| **0** | Exit |

For a fresh clone, choose **1**, then **2** if you have the team age identity. Otherwise copy both `.env.example` templates to `.env`. Run **4** to check the keys. Choose **5** after configuring local database connections, or **6** to use the hosted API. Expo prints the web address. Use **Ctrl+C** to stop.

## Where to work

| Path | Purpose |
| --- | --- |
| [`Frontend/`](Frontend/README.md) | Expo app, local Android/iOS bridge, and frontend checks |
| [`Backend/`](Backend/README.md) | Express API, permissions, and provider settings |
| [`docs/`](docs/TELEMETRY.md) | Device setup, telemetry, and crop cycle guide |
| [`deploy/`](docs/DOCKER.md) | Coolify Docker deployment |

## Production deployment

[HyGrow Cloud](https://hygrow-india.duckdns.org/) runs on Oracle through Coolify. PostgreSQL serves application records and dashboard and crop projections. Redis handles rate limits and temporary coordination. Private MongoDB stores normalized raw sensor readings. See the [Coolify guide](docs/COOLIFY.md).

For account setup, sensor visibility, and native builds, see the [frontend guide](Frontend/README.md). For Bluetooth provisioning, crop records, and offline behavior, see the [telemetry guide](docs/TELEMETRY.md).

If HyGrow helps with your project, [star the software repository](https://github.com/Keys-3/HyGrow_Software).
