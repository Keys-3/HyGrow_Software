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
  <a href="#development-setup">Local setup</a> ·
  <a href="#documentation">Documentation</a>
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

### Plant Logs and sensor targets

Choose a crop, follow its growth stages, and export its records. See [crop profiles and threshold settings](docs/CROP_PROFILES.md) and the [crop history guide](docs/TELEMETRY.md#crop-history).

### Ask HyGrow

Ask questions about your devices, crops, inventory, and orders. See [Ask HyGrow capabilities and limits](docs/ASK_HYGROW.md).

## Firmware updates

Use **Manage Devices → Firmware update**. See the [wireless update and recovery guide](docs/TELEMETRY.md#firmware-updates) for board support and maintenance commands.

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

## Development setup

Install Node.js 22.13 or newer and open PowerShell 5.1 or newer in the software repository. Open the setup menu.

```powershell
.\dev.ps1
```

Choose **1** to install dependencies. Open the menu again and choose **5** to run the frontend with the Coolify backend. Open the address printed by Expo. Use **Ctrl+C** to stop.

### Run against isolated development databases

With development PostgreSQL and Redis running, choose **8** to create `Backend/.env.local`. Add a development MongoDB connection if you need to test raw telemetry. Open the menu again and choose **6** to start the local API and frontend. [Development and backup guide](docs/DEVELOPMENT.md)

## Documentation

[Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Report a vulnerability](SECURITY.md) · [Reuse requires written permission](LICENSE)

| Area | Guides |
| --- | --- |
| Contributing | [Repository working guide](AGENTS.md) · [Development and backup guide](docs/DEVELOPMENT.md) |
| App | [Frontend structure and setup](Frontend/README.md) · [App security](Frontend/SECURITY.md) · [Native device module](Frontend/native/modules/hygrow-device/README.md) |
| API | [Backend setup and API reference](Backend/README.md) · [Ask HyGrow capabilities and evaluation](docs/ASK_HYGROW.md) |
| Phone verification | [Set up incoming WhatsApp verification with Meta and Coolify](docs/WHATSAPP.md) |
| Marketplace | [Prepare harvests, set up grower payouts and reconcile orders](docs/MARKETPLACE.md) |
| Growing and devices | [Pairing, telemetry, and crop records](docs/TELEMETRY.md) · [Crop profiles and photo credits](docs/CROP_PROFILES.md) · [Firmware updates](docs/TELEMETRY.md#firmware-updates) |
| Deployment | [Coolify operations and storage](docs/COOLIFY.md) · [Docker services and environment](docs/DOCKER.md) |

## Production deployment

[HyGrow Cloud](https://hygrow-india.duckdns.org/) runs on Oracle through Coolify. PostgreSQL serves application records and dashboard and crop projections. Redis handles rate limits and temporary coordination. Private MongoDB stores normalized raw sensor readings. See the [Coolify guide](docs/COOLIFY.md).

---

### 🌱 Growing or building with HyGrow? [Give this repository a star ⭐](https://github.com/Keys-3/HyGrow_Software) to help more growers and makers find it.
