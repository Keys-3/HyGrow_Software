<p align="center">
  <picture>
    <source srcset="FrontEnd/assets/branding/hygrow-brand-dark.png" media="(prefers-color-scheme: dark)">
    <img src="FrontEnd/assets/branding/hygrow-brand-light.png" width="100" alt="HyGrow icon">
  </picture>
</p>

# HyGrow Software

**Your grow system, farm inventory, and plant tools in one app.**

The software component of [HyGrow](https://github.com/Vaibhavsh0120/HyGrow): an
Android/iOS/web app built with **Expo SDK 56 and React Native 0.85**, an
authenticated **Express API**, and Firebase-backed account and farm data.

[Mobile releases](https://github.com/Keys-3/HyGrow_Software/releases)
· [LiveContainer source](https://github.com/Keys-3/HyGrow_Software/releases/latest/download/apps.json)
· [Local setup](#run-locally)
· [Architecture](#system-architecture)

[![Software checks](https://github.com/Keys-3/HyGrow_Software/actions/workflows/verify.yml/badge.svg)](https://github.com/Keys-3/HyGrow_Software/actions/workflows/verify.yml)

## What is included

| Feature | Behavior |
| --- | --- |
| **Monitoring and analytics** | Selected-device readings, freshness and sensor-health indicators, and charts of measured observations. |
| **Farm management** | Inventory, marketplace listings, orders, and account settings. |
| **Plant insights** | Leaf disease classification, growth inference, and AI chat through configured backend providers. |
| **Checkout and contact** | Server-validated orders, configured Razorpay payments, and seller/support email. |

## System architecture

```mermaid
flowchart LR
    ESP["ESP32-S3"] -->|Direct Wi-Fi after Bluetooth setup| Mobile["Expo app: Android and iOS"]
    Mobile --- App["Shared app: Android, iOS and web"]
    ESP -->|Optional telemetry uploads| DB["Firestore"]
    Auth["Firebase Authentication"] -->|Sign-in and ID token| App
    App <-->|Scoped telemetry and farm data| DB
    App -->|Firebase ID token| API["Express API"]
    API <-->|Orders and stock transactions| DB
    API --> Models["Hugging Face / Gradio models"]
    API --> Services["Gemini, SMTP and Razorpay"]
```

On iOS and Android, fresh direct readings take priority when available, with
authenticated cloud readings as the fallback. Web reads cloud data. Sensitive
API routes validate Firebase ID tokens, and provider secrets stay on the server.
Missing readings remain unavailable.

## Run locally

Requires **Node.js 22.13+** and **PowerShell 5.1 or newer**. Install `age` if you use the
encrypted environment backups. Run these commands from the software root.

Run `.\dev.ps1` for the numbered menu, or pass an action directly:

```powershell
.\dev.ps1 Setup
.\dev.ps1 Decrypt
.\dev.ps1 Local
```

| Service | Where to open it |
| --- | --- |
| Web app | Address printed by Expo |
| API | `http://localhost:3000` |

Stop with **Ctrl+C**. Next time, run `.\dev.ps1 Local`. Use
`.\dev.ps1 Hosted` to run Expo against the deployed API. Both commands serve
the web app by default. Use its default `http://localhost:8081` origin for
the current hosted API, or include your custom Expo origin in that API's
`ALLOWED_ORIGINS`.

## First-time setup

The frontend and backend each own their package and lockfile. `Setup` installs
both from their lockfiles. `Decrypt` asks for your private age key inside the
terminal. It checks both environment templates before restoring anything and
keeps an existing file if it already matches. To replace different local
values intentionally, use `.\dev.ps1 Decrypt -Force`.

For a new environment, copy and fill in the examples instead.

```powershell
if (!(Test-Path FrontEnd/.env)) { Copy-Item FrontEnd/.env.example FrontEnd/.env }
if (!(Test-Path BackEnd/.env)) { Copy-Item BackEnd/.env.example BackEnd/.env }
```

| File | Configure |
| --- | --- |
| `FrontEnd/.env` | `EXPO_PUBLIC_BACKEND_URL` and `EXPO_PUBLIC_DEVICE_ID` |
| `BackEnd/.env` | Firebase service credentials and the AI/email/payment keys you use |

Check the keys with `.\dev.ps1 CheckEnv`. Run `.\dev.ps1 Encrypt` after changing
the values to update both `.env.age` files with the project’s public recipient.
Commit the encrypted files and keep plaintext and private keys local.

Firebase CLI login alone does not provide backend Application Default Credentials.
See [backend setup](BackEnd/README.md) for service settings.

### Use a phone or another computer

For a native development build and local API, use
`.\dev.ps1 Local -Native -LanAddress 192.168.1.10`, replacing the example
IP with your computer's LAN address. Both devices need reachable Wi-Fi, and
the computer firewall must allow ports 3000 and 8081. For the hosted API, use
`.\dev.ps1 Hosted -Native`. Add `-Tunnel` to the hosted command if your network
needs an Expo tunnel.

Release builds require an explicitly configured **HTTPS** API URL. Native modules
require a **development build**; Expo Go does not contain the complete app.

## Useful commands

| Command | Purpose |
| --- | --- |
| `.\dev.ps1 Setup` | Install both packages from their lockfiles |
| `.\dev.ps1 Local` | Start the web app and local API with reload |
| `.\dev.ps1 Hosted` | Start the web app against the deployed API |
| `npm --prefix FrontEnd start -- --clear` | Restart Expo with its cache cleared |
| `npm --prefix FrontEnd run build:web` | Export the web app |
| `npm --prefix FrontEnd run typecheck` | Check TypeScript |
| `npm --prefix FrontEnd test` | Run app regression tests |
| `npm --prefix BackEnd test` | Run API regression tests |

The separate [optional Firebase Function](BackEnd/README.md#firebase-configuration-and-cloud-functions)
uses **Node 24**. Firebase CLI configuration and rules are under
`BackEnd/firebase`.

## More information

- [Telemetry and crop history](docs/TELEMETRY.md): pairing, Direct and Cloud readings, and plant logs.
- [Docker deployment](docs/DOCKER.md): optional containers for the web app and API.
- [Firebase access controls](FrontEnd/SECURITY.md): ownership, trusted admin claims and rule migration.
- [Backend guide](BackEnd/README.md): API endpoints and provider configuration.

## Mobile releases and LiveContainer

The manual mobile release workflow always produces an Android APK, an unsigned
iOS IPA and an `apps.json` source feed. Configure repository variables `EXPO_PUBLIC_BACKEND_URL` and
`EXPO_PUBLIC_DEVICE_ID` first. iOS builds require macOS/Xcode, and the IPA needs
signing before installation. Native builds and live Firebase rules remain
separate from local startup.

Mobile builds cache Gradle task outputs, CocoaPods and Xcode compilation. The
Android APK supports ARM64 and ARMv7 phones automatically. The first run populates
caches; later runs can reuse compiled dependencies.

In LiveContainer, open **Sources**, tap **+**, and add:
[HyGrow iOS source](https://github.com/Keys-3/HyGrow_Software/releases/latest/download/apps.json).

```text
https://github.com/Keys-3/HyGrow_Software/releases/latest/download/apps.json
```

This permanent URL becomes available when the first release completes and updates
with each release. Its version, bundle ID, minimum iOS version, file size and hash
come from the built IPA. LiveContainer installation and launch need an iPhone check.

Each manual release automatically reserves the next patch version and a higher
Android/iOS build number, builds both artifacts with those values, and publishes
the updated source at the same URL. No release inputs are required. Failed runs
keep their reserved tag so a later run never reuses that version. Release runs
are serialized to keep the latest source from being replaced by an older build.

```mermaid
flowchart LR
    Manual["Run release workflow"] --> Version["Reserve next version and build number"]
    Version --> Android["Build Android APK"]
    Version --> iOS["Build unsigned iOS IPA"]
    Android --> Publish["Publish versioned GitHub release"]
    iOS --> Feed["Generate apps.json from IPA"]
    Feed --> Publish
    Publish --> Source["Update permanent LiveContainer source URL"]
```

Start [Build Mobile Releases (Unsigned)](https://github.com/Keys-3/HyGrow_Software/actions/workflows/build-release-unsigned.yml)
on `main`; no version or architecture inputs are required.
