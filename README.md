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

This repository contains the Android, iOS, and web app for [HyGrow](https://github.com/Vaibhavsh0120/HyGrow), its Express API, and Firebase configuration.

| Feature | What it does |
| --- | --- |
| **Dashboard** | Shows the selected device’s readings, recent trends, and sensor alerts. |
| **Plant Logs** | Tracks a crop from planting to harvest with daily readings, photos, notes, and exports. |
| **Device setup** | Uses Bluetooth for Wi-Fi setup and Direct readings on Android and iOS. The hosted web app uses Cloud. |
| **Inventory and Market** | Manages stock, listings, and orders, with server-validated checkout. |
| **Plant tools** | Runs enabled disease, growth, and chat services through the API. |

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

```mermaid
flowchart LR
    Board[ESP32-S3] -->|Paired cloud upload| API[Express API]
    Board -. Legacy cloud upload .-> Latest[(Firestore latest readings)]
    API -->|Updates device reading| Latest
    API <-->|Stores and reads summaries| History[(Firestore crop history)]
    Latest -->|Cloud dashboard readings| App[Android, iOS and web]
    API -->|Plant Logs summaries| App
    Board -->|Direct Wi-Fi, mobile only| App
```

The Cloud dashboard subscribes directly to Firestore's `devices/{deviceId}`
document. For a paired board, Express verifies the upload and writes that
document. An unenrolled legacy board can write its cloud reading directly.
For paired devices, Plant Logs requests historical sensor summaries through
Express. Android and iOS can also read from a paired board on the same Wi-Fi.

For account setup, sensor visibility, and native builds, see the [frontend guide](Frontend/README.md). For Bluetooth provisioning, crop records, and offline behavior, see the [telemetry guide](docs/TELEMETRY.md).

If HyGrow helps with your project, [star the software repository](https://github.com/Keys-3/HyGrow_Software).
