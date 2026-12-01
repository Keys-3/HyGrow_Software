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

This repository contains the Android, iOS, and web app for [HyGrow](https://github.com/Vaibhavsh0120/HyGrow), its Express API, and Firebase configuration for the standby deployment.

| Feature | What it does |
| --- | --- |
| **Dashboard** | Shows the selected device’s readings, recent trends, and sensor alerts. |
| **Plant Logs** | Tracks a crop from planting to harvest with daily readings, photos, notes, and exports. |
| **Device setup** | Uses Bluetooth for Wi-Fi setup and Direct readings on Android and iOS. The hosted web app uses Cloud. |
| **Inventory and Market** | Manages stock, listings, and orders, with server-validated checkout. |
| **Plant tools** | Runs enabled disease, growth, and chat services through the API. |

## System design

```mermaid
flowchart LR
    Web["Hosted web app"] -->|"Same-origin API proxy"| Primary["Express API on Coolify"]
    Mobile["Android and iOS app"] -->|"HTTPS account and device requests"| Primary
    Mobile <-->|"Bluetooth setup and encrypted LAN status"| Board["Enrolled ESP32"]
    Board -->|"Signed HTTPS telemetry"| Primary
    Primary -->|"Accounts, devices, crop history, photos and market records"| Postgres[("PostgreSQL")]
    Primary -->|"Rate limits and temporary coordination"| Redis[("Redis")]

    Standby["Standby web app"] --> Legacy["Express API on Render"]
    Standby --> Firebase["Firebase Auth and Firestore"]
    Legacy --> Firebase
```

The Coolify and standby stacks use separate accounts and data. In the primary
stack, the API verifies the account session and device membership before
serving device or crop data. The mobile app can also read Direct status over
local Wi-Fi using its saved key for the current ownership period.
See the [device setup and telemetry flow](docs/TELEMETRY.md).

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

For a fresh clone, choose **1**, then **2** if you have the private age key, then **5**. Without a backup key, create the local `.env` files from the package templates. Expo prints the web address. Use **Ctrl+C** to stop.

## Where to work

| Path | Purpose |
| --- | --- |
| [`Frontend/`](Frontend/README.md) | Expo app, local Android/iOS bridge, and frontend checks |
| [`Backend/`](Backend/README.md) | Express API, permissions, and provider settings |
| [`Backend/firebase/`](Backend/README.md#firebase-configuration-and-cloud-functions) | Firestore rules, indexes, and optional Cloud Function |
| [`docs/`](docs/TELEMETRY.md) | Device setup, telemetry, and crop cycle guide |
| [`deploy/`](docs/DOCKER.md) | Optional Docker deployment |

## Active deployments

| Stack | Website | API and data |
| --- | --- | --- |
| Primary | [HyGrow Cloud](https://hygrow-india.duckdns.org/) | Oracle Coolify frontend, Express, PostgreSQL, and Redis. Current mobile releases use this stack. |
| Standby | [HyGrow on Vercel](https://hygrow-virid.vercel.app/) | [Render API](https://hygrow.onrender.com/) and Firebase Authentication and Firestore. |

The stacks have independent accounts and data. A Coolify account, device claim, crop cycle, or order is available in the stack where it was created. The standby site opens separately.

Android and iOS can read live sensor measurements directly from a paired ESP32 on the same local Wi-Fi network while the internet is down. The primary website reads measurements and crop history through the Coolify API.

For account setup, sensor visibility, and native builds, see the [frontend guide](Frontend/README.md). For Bluetooth provisioning, crop records, and offline behavior, see the [telemetry guide](docs/TELEMETRY.md).

If HyGrow helps with your project, [star the software repository](https://github.com/Keys-3/HyGrow_Software).
