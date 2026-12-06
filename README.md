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

### Plant Logs and sensor targets

Choose or change a crop from its device card in **Plant Logs**. Changing crops closes the previous cycle and keeps its records. **Add device** opens Manage Devices if there are no paired boards. Growth-stage labels are estimates based on the planting date and expected cycle length in the farm time zone.

Open **Settings → Sensor customization → Adjust thresholds** and choose a device. Select **Day** or **Night** and drag or enter the warning and optimal boundaries. **Use crop presets** loads both schedules for review before saving. Earlier cycles with one range retain it until you apply presets or save separate ranges. Reservoir level only warns for low water. The 0–3,500 lux channel checks for low daytime light and unexpected light at night. Use a PAR meter to assess plant-available light.

Crop nutrient ranges use crop-specific guidance where available. Day and night air targets follow the farm time zone. The default nutrient and reservoir targets stay consistent across the two periods. Warning and critical cutoffs are adjustable operating margins. Cultivar, nutrient meter scale, and the growing system affect the appropriate target. [Oklahoma State hydroponic EC and pH guide](https://extension.okstate.edu/fact-sheets/electrical-conductivity-and-ph-guide-for-hydroponics) · [Cornell hydroponic lettuce handbook](https://cea.cals.cornell.edu/crops/) · [UF/IFAS greenhouse production guidance](https://ask.ifas.ufl.edu/publication/HS1274) · [TNAU fenugreek cultivation](https://agritech.tnau.ac.in/horticulture/horti_spice%20crops_fenugreek.html)

### Ask HyGrow

Compare devices, find dated Plant Logs, check inventory, summarize orders, and get crop recommendations using your saved growing location and sensor readings. Ask HyGrow can preview changes to thresholds, preferences, and listings. Reply with the shown confirmation code to apply them. See [Ask HyGrow capabilities and limits](Backend/ASK_HYGROW.md).
| **Inventory and Market** | Manages stock, listings, and orders, with server-validated checkout. |
| **Plant tools** | Runs enabled disease, growth, and chat services through the API. |

## Growing and harvesting

Choose a catalog crop or enter a custom crop when starting a cycle. The catalog uses English names with Hinglish alternatives and provides a photo, a growth timeline, and starting sensor limits. Farmers can adjust device and crop thresholds. After recording a harvest, open the archived cycle to prefill an inventory batch with its crop name and category. Enter the measured stock and price before saving or publishing.

[Crop data, sensor limits, and photo credits](docs/CROP_PROFILES.md)

In a crop log, use **Export** to choose the dates and download CSV, JSON, or a ZIP with CSV and available photos. **Download day** exports the expanded entry. Files follow the sensor visibility settings for the crop workspace.

### Welcome and account pages

- The website opens **Home** at `/` on desktop, tablet, and phone browsers. The old `/home` address redirects there.
- The installed iOS and Android app opens **Welcome** at `/welcome` after confirming there is no active session. Returning users go straight to their account home.
- **Sign in** is `/login`, **Create account** is `/signup`, and **Forgot password** is `/forgot-password`. Old `/login?mode=signup` links continue to work. The `/recover-account` route handles the verification and password reset links sent by email.
- Mobile over-the-air updates use the Expo `production` channel. GitHub APKs and IPAs built without the channel header need a new installation to receive updates for their app runtime.

## Pair a borrowed board

Hold **BOOT** for three seconds and release it. In **Manage Devices → Add device**, select the board. Choose **Keep saved Wi-Fi** if the board can still reach its saved network, or **Connect to a new Wi-Fi network** to enter the new location’s 2.4 GHz Wi-Fi details. Enter the **Device access password** the owner gave you to finish. Keeping saved Wi-Fi during pairing requires firmware 3.2.11 or later. The original account stays first owner. The borrower is added as a shared owner once the board confirms pairing online.

After first pairing, set a unique device access password in the board’s **Connection settings**. Hold **BOOT** for three seconds to connect over Bluetooth from the mobile app or a supported desktop browser.

From firmware 3.2.14, **Connection settings** can show the board’s saved SSID over the local network. To reveal the password, open setup mode with BOOT and enter the device access password. The password hides again after 30 seconds. **Connect to another Wi-Fi network** scans for 2.4 GHz networks. **Open Web Doctor** is in the device’s main settings list.

The first owner can transfer that role to another listed account under **Device owners**. Both remain paired and keep their own crop records. The new first owner manages firmware and other owners.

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

## Development setup

Use PowerShell 5.1+ and Node.js 22.13+ from this repository. Install `age` to restore the team’s encrypted environment backups. Run these commands from a fresh checkout.

```powershell
.\dev.ps1 Setup
.\dev.ps1 Decrypt
.\dev.ps1 Hosted
```

`Setup` installs the frontend and backend packages from their lockfiles. `Decrypt` prompts for the `AGE-SECRET-KEY-1…` line and masks it as you paste. It checks all three backups before restoring `.env` in the software root, `Frontend`, and `Backend`. You can also pass `-IdentityFile` with the path to an existing age identity file. Without the team key, skip `Decrypt` and use `Hosted` to run the web app against the public HyGrow API.

`Hosted` starts the frontend and proxies API requests to Coolify over HTTPS. Coolify continues to run the backend and its databases. Expo prints the local web address. Use **Ctrl+C** to stop.

`Encrypt`, `Decrypt`, and `CheckEnv` accept `-Scope Root`, `-Scope Frontend`, or `-Scope Backend` to select one file. `Decrypt` keeps existing files when their contents differ unless you explicitly use `-Force`. Commit encrypted `.env.age` backups and their matching `.env.example` templates. Keep plaintext `.env` files and the private key out of Git. The root `.env` is optional and holds access details for pgAdmin, a database administration tool.

### Run against isolated development databases

Start or obtain access to development PostgreSQL and Redis instances. Include a development MongoDB database in the setup to exercise raw readings and the retry queue. Then run:

```powershell
.\dev.ps1 SetupLocal
.\dev.ps1 Local
```

`SetupLocal` asks for the development connections and generates a signing key for development boards. It writes `Backend/.env.local`. `Local` uses that file and points Expo to the local API. Open `/readyz` through the Expo web address to check the configured data stores. Use `-LocalBackendEnvFile` with both commands to choose a separate development profile.

Automation can provide `HYGROW_DEV_DATABASE_URL`, `HYGROW_DEV_REDIS_URL`, and, for raw telemetry, `HYGROW_DEV_MONGODB_URI` to `SetupLocal`. Use development credentials for optional providers you enable in the local profile.

| File | Purpose |
| --- | --- |
| `Backend/.env` | Restored Coolify production settings for authorized maintenance. `Encrypt` backs up this file. |
| `Backend/.env.local` | Isolated API development. `SetupLocal` creates this file, and `Local` reads it. |

| Number | Option |
| --- | --- |
| **1** | Set up the project |
| **2** | Decrypt environment backups |
| **3** | Encrypt environment backups |
| **4** | Check environment files against templates |
| **5** | Run the frontend with the Coolify backend |
| **6** | Run with separately configured development databases |
| **7** | Open HyGrow pgAdmin |
| **8** | Set up isolated development environment keys |
| **0** | Exit |

Run `.\dev.ps1` without arguments to open the menu.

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
