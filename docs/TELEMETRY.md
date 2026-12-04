# Device telemetry and crop history

HyGrow reads ESP32 measurements through **Direct** on iOS, Android and supported
HTTPS browsers, or through **Cloud** on all three platforms. The dashboard
shows the source of the current reading. Sensor health, sample age and
connection status are tracked separately.

## Pair and select an enrolled device

1. Have an operator enroll and flash the board. Follow the
   [backend enrollment instructions](../Backend/README.md#device-pairing-and-crop-history).
2. Sign in and open **Settings → Manage devices**. In the mobile app, Bluetooth
   search continues until you select a board, cancel, or leave. On a supported
   HTTPS browser, select **Add device** and choose the board in the browser’s
   Bluetooth picker. Safari and browsers without Web Bluetooth show instructions
   for pairing from the mobile app.
3. Select the board and enter its **Device access password**. Choose a 2.4 GHz
   Wi-Fi network, or choose **Keep saved Wi-Fi** for a previously paired board
   on firmware 3.2.11 or later. First pairing with an account requires internet.
4. Select the device from the Dashboard or Plant Logs. The display name can
   change. The Device ID, derived from the ESP32 hardware UID on current
   firmware, stays with the board across reboots and ownership transfers.

Open a paired board in **Manage devices** to choose **Assign crop** or
**Change crop**. Changing crops ends the previous cycle and starts the new one
in a single operation. Earlier observations and readings remain in Plant Logs.

For a first claim, the app reads a signed challenge over Bluetooth and sends
it to the backend. The backend returns a sealed claim. The mobile app or
supported browser sends the claim and encrypted setup details to the board.
The board checks the device access password, connects to Wi-Fi, and completes
the claim with the backend.

To change Wi-Fi or the device access password, open the paired board's
**Connection settings** in the mobile app or a browser with Web Bluetooth.
Hold the running board's BOOT button for at least 3 seconds and release it
before 30 seconds, then follow the Bluetooth prompts. The app verifies the
current owner key and device access password. A mobile app with the saved
owner key can change Wi-Fi while offline. Hold BOOT for 30 seconds and release
it to clear the board's Wi-Fi and pairing and restore the setup password to
`hygrowadmin`. The next attested online claim updates cloud ownership.

## How data reaches the dashboard

| Source | Behavior |
| --- | --- |
| Direct | The mobile app discovers the board on the same Wi-Fi using `_hygrow._tcp`. On a supported HTTPS browser, grant **Local Network Access** and the app discovers the selected board by its `.local` hostname. Both paths verify and decrypt the status using the paired account's LAN key. No fixed IP is required. |
| Cloud | The app reads through the device API, which checks device membership and ownership epoch. PostgreSQL serves the latest reading and crop summaries. The telemetry worker writes raw samples to MongoDB for seven days. |

The dashboard and sensor detail charts load recent MongoDB readings when a
Cloud stream opens or resumes, then add fresh readings as they arrive. The
charts show up to 50 samples from the last 30 minutes of the current device
boot, measured against its latest sample. They preserve gaps and keep working
from live readings and the local cache if the archive is unavailable.

```mermaid
flowchart TD
    Select["Select an enrolled board"] --> Direct{"Direct supported and allowed?"}
    Direct -->|Yes| LAN["Discover the board and request encrypted LAN status"]
    Direct -->|No| Cloud{"Cloud allowed by the selected mode?"}
    LAN --> LocalFresh{"Fresh matching sample?"}
    LocalFresh -->|Yes| ShowLocal["Show Direct readings"]
    LocalFresh -->|No| Cloud
    Cloud -->|Yes| API["Request the selected board's cloud sample"]
    Cloud -->|No| Saved["Show a timestamped last-known reading when available"]
    API --> CloudFresh{"Fresh matching sample?"}
    CloudFresh -->|Yes| ShowCloud["Show Cloud readings"]
    CloudFresh -->|No| Saved
```

Tap the reading source symbol to choose **Auto**, **Direct**, or **Cloud**.
Auto highlights the live source and falls back to Cloud when Direct is
unavailable. Browsers without Local Network Access use Cloud. On a current
desktop Chrome or Edge release, select **Auto** or **Direct** to grant the
site permission when prompted. Foreground entry restarts local polling.
Failed local requests retry with a capped backoff. Account or device changes reset the current reading and
observation window. After an initial successful login and key sync, the mobile
app can read from an enrolled board on the same Wi-Fi with the router's
internet connection offline. Denied LAN permissions or a network that isolates
clients can prevent discovery.

In **Manage devices → Calibrate sensor**, choose TDS, water level, or pH.
The web app opens the selected calibration in a separate Web Doctor tab. The
mobile app opens it in its in-app browser. Calibration still runs on the board
over the local network.

Measurements use °C for temperature, percent for humidity and water level,
ppm for TDS, lux for light, and kPa for VPD. A missing, disabled, failing or
simulated channel is omitted from current readings. Zero is a valid
measurement. Sensor visibility preferences also apply to alerts and exports.
Dashboard charts retain up to 100 observed samples in memory, deduplicated by
hardware ID, boot ID and sample sequence.

## Crop history

Open **Plant Logs** for a device's daily measured summaries, notes and photos.
Choose the device, then start a crop with a preset or a custom name, planting
date, and editable sensor ranges. A device has one active crop cycle. The
record shows an estimated stage based on the planting date unless the grower
has recorded a stage. **Add log** opens a separate screen for today's photo.
Measurements are recorded automatically. Choose a date under **Recent entries**
to review the day's measurements, observations, and saved photos. Crop reference
images stay out of exported logs.
Inventory uses the same preset names and reference photos. Sellers can enter a
custom crop name or provide a public product photo. A crop cycle and its private
log photos stay with the grower when they list produce.

The seven-day chart uses averages from up to six measured four-hour windows
per farm day. Older records still use their saved daily averages. Longer views
keep daily averages, and gaps remain visible when samples are missing.

Starting and harvesting a crop requires cloud access. Offline notes and photos
queue against their original device cycle and sync after reconnection. Releasing
a device ends the active crop and removes access to that device's cloud
readings. The account keeps its saved crop history, including completed cycles.
To revoke a previously issued LAN key, reset ownership with BOOT and pair the
board again.

## Known-address LAN configuration

The native app accepts a configured LAN endpoint for a matching device where platform policy permits it.
Set the URL before starting Expo or building the native app:

```dotenv
EXPO_PUBLIC_DEVICE_ID=grow-01
EXPO_PUBLIC_LOCAL_STATUS_URL=http://192.168.0.42/status
EXPO_PUBLIC_HARDWARE_ID=esp32-aabbccddeeff
```

The app validates device identity before accepting a LAN response. Android
HTTP is limited to the configured host. Supported browsers use automatic LAN
discovery without this native configuration. Expo public variables are
embedded in client builds and must only contain public configuration.

## Verification

Run the frontend checks from the software root:

```powershell
npm --prefix Frontend run typecheck
npm --prefix Frontend test
npm --prefix Frontend run build:web
```

On signed iOS and Android builds, verify first pairing, Wi-Fi recovery after
an IP change, Direct after disconnecting the router's internet, and Cloud
fallback. On supported desktop browsers, verify Direct permission and the
separate Web Doctor tab. Use real hardware to validate permissions, readings
and reboot behavior. See the [firmware telemetry layout](https://github.com/Vaibhavsh0120/HyGrow_IoT/blob/main/README.md#telemetry-layout).
