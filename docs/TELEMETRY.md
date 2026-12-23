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
3. Select the board and enter its **Device access password**. With app 1.8.0
   and firmware 3.2.17, choose **Verify device** first. The board scans for
   2.4 GHz networks and lists the strongest signals first. Select a name and
   enter the router password if required. Use **Keep saved Wi-Fi** when adding
   a teammate to a board already on the right network. Older builds use the
   earlier setup form. First pairing requires internet on the phone to start
   and on the board to finish.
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

## Move a board to another Wi-Fi network

1. Open **Manage devices → your board → Connection settings → Change Wi-Fi network**.
   Keep your signed-in phone nearby with Bluetooth enabled. A phone with the
   current owner key can do this offline. The existing crop and owners stay
   with the board.
2. If the light blinks green, pairing is already on. An owned board opens
   pairing after 15 seconds without Wi-Fi. If needed, hold BOOT while powered
   on and release when the light turns steady blue at 3 seconds. On older
   firmware, release at 3 seconds even without the blue signal. Holding for
   30 seconds and releasing erases Wi-Fi and ownership and resets device access.
3. If you can reach the board on its current Wi-Fi, use **Pairing mode**
   and enter the device access password to turn pairing on or off. This
   control needs a local connection. Revealing saved Wi-Fi credentials
   requires opening pairing with the physical button.
4. Select **Find device**, verify access and choose the router. Cyan means
   Bluetooth is verified. Keep this screen open to see live readings and
   identify the board by its light. Use **Scan again** if your network is
   missing. Check the router's 2.4 GHz setting and move closer. Use
   **Use hidden network** only for a name the router does not broadcast.
5. Blue flashes indicate a connection attempt. Two amber flashes mean
   you can retry over Bluetooth. A successful join lights green briefly,
   saves the network and ends pairing. For a board already on your account,
   local Wi-Fi can work even when the router has no internet. The app checks
   for readings again using your selected connection mode.

**Turn off pairing** closes the session. Leaving the screen disconnects
the phone. The board stops advertising after five minutes without verified
activity. A new account has ten minutes to finish interactive setup. If
that expires, select the board again. A failed password or a missing network
does not overwrite the saved credentials.

To lend the board, have the other grower pair it from their own account.
**Device owners → Transfer ownership** makes an existing co-owner responsible
for firmware and owner management. You stay paired. Removing an account
ends its cloud access. To invalidate previously issued Direct keys, reset
ownership and pair again. The next attested online claim updates the server.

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

Tap the connection label to choose **Auto**, **Direct**, or **Cloud**.
Auto prefers Direct and uses Cloud when the board is unreachable on Wi-Fi.
After a failure it checks for two successful Direct reads before leaving a
healthy Cloud connection. A manual choice stays selected even during outages.
**No connection** means any readings still visible are saved. On a current
desktop Chrome or Edge release, select **Auto** or **Direct** to grant the
site permission when prompted. Foreground entry restarts local polling.
Failed local requests retry with a capped backoff. Account or device changes reset the current reading and
observation window. After an initial successful login and key sync, the mobile
app can read from an enrolled board on the same Wi-Fi with the router's
internet connection offline. Denied LAN permissions or a network that isolates
clients can prevent discovery.

**Pairing mode** is separate from Auto. On the same Wi-Fi, open **Device
settings → Pairing mode** and confirm the change. Away from the old network,
hold BOOT until steady blue, then release. A blinking green light means the
board is already ready. Open the connection panel, start pairing and verify
the device access password. Bluetooth keeps working during a failed Wi-Fi
attempt. Joining the new network or ending pairing closes the Bluetooth link.
Firmware 3.2.18 and later provides sample timing and measured sensor flags.
Readings from 3.2.17 are previews and do not contribute to alerts or history.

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
date, and editable sensor ranges. Each paired account can track one active crop
cycle per device. HyGrow estimates the stage from its planting date unless the
grower records a stage. **Add log** opens a separate screen for today's photo.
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

## Direct Wi-Fi discovery

Pair a board in Manage Devices and select it. The app discovers paired boards on the local network and verifies both board identity and ownership before accepting a response. Supported browsers use local network access when granted. Use Cloud when the board is on a different network or browser permissions block Direct Wi-Fi.

### Crop logs and exports

Choose a catalog crop or enter a custom crop when starting a cycle. The catalog uses English names with Hinglish alternatives and provides a photo, a growth timeline, and starting sensor limits. Farmers can adjust device and crop thresholds. After recording a harvest, open the archived cycle to prefill an inventory batch with its crop name and category. Enter the measured stock and price before saving or publishing.

In a crop log, use **Export** to choose the dates and download CSV, JSON, or a ZIP with CSV and available photos. **Download day** exports the expanded entry. Files follow the sensor visibility settings for the crop workspace.

## Firmware updates

In **Manage Devices**, open a paired board, select **Firmware update**, and choose **Update firmware** when an update is available. The board needs power and internet access. The phone or browser can be on a different network, and the board continues the update if the page closes. The update card shows transfer progress and waits for the board to confirm the new version after restarting. Direct readings and calibration still use the local network.

Boards on 3.2.6 or earlier need one USB installation of the enrolled 3.2.7 firmware. During this setup, verify the installed bootloader supports rollback using the procedure in the IoT repository. An update writes the inactive app slot and preserves Wi-Fi, pairing, calibration, and LittleFS. The ESP32 verifies the download before activating it and keeps the previous app if the trial boot fails.

The owner can open **Restore firmware** on a supported board to restore the previous version or choose an earlier compatible release. The app and maintenance CLI use official releases from the firmware repository.

```powershell
$boardId = Read-Host 'Paired development board ID'
node scripts/firmware-update.mjs status --device $boardId
node scripts/firmware-update.mjs releases --device $boardId
```

Use `install --device $boardId --version $version --wait` with the CLI after setting `$version` to the update reported by `status`. To restore, use `restore` with an explicit version from `releases`. Supply the authorized owner's session in `HYGROW_OWNER_TOKEN` or use `HYGROW_OWNER_EMAIL` and `HYGROW_OWNER_PASSWORD` supplied through the environment. Keep credentials in the team's secret store. The script uses the same ownership checks and update queue as the app.

## Verification

Run the frontend checks from the software root:

```powershell
npm --prefix Frontend run typecheck
npm --prefix Frontend test
npm --prefix Frontend run build:web
```

On signed iOS and Android builds, try a wrong router password and confirm
that fresh Bluetooth readings, Identify and retry still work. Check an empty
scan, an open network, hidden Wi-Fi, loss of Bluetooth, manual stop, a router
without internet and an owner changing Wi-Fi without mobile data. Confirm
that a failed join retains the old credentials after restart. Verify first pairing, Wi-Fi recovery after
an IP change, Direct after disconnecting the router's internet, and Cloud
fallback. On supported desktop browsers, verify Direct permission and the
separate Web Doctor tab. Use real hardware to validate permissions, readings
and reboot behavior. See the [firmware telemetry layout](https://github.com/Vaibhavsh0120/HyGrow_IoT/blob/main/README.md#telemetry-layout).
