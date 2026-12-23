# HyGrow on Oracle Coolify

Oracle Coolify hosts the Expo web app, Express API, and the private PostgreSQL, Redis, and MongoDB databases.

## Local development

Run `./dev.ps1 Hosted` to start Expo against the Coolify API. Metro proxies web API requests through the Expo origin, so web sign-in stays same-origin. The Hosted launcher uses production records through the deployed API. For isolated development run `./dev.ps1 SetupLocal` with development service URLs, then run `./dev.ps1 Local`. Set `EXPO_PUBLIC_BACKEND_URL` in `Frontend/.env` to the Coolify HTTPS origin for native development. Native sign-in requires an HTTPS origin.

Open `http://localhost:8081/readyz` to check the proxy. It should return JSON with `ready`, `postgres`, and `redis` set to `true`. Check `mongo: true` for Hosted or any local profile configured with `MONGODB_URI`. If the request returns the Expo page, restart the development server. Signup checks email format and requires an 8–128 character password. The API creates the account and session in one PostgreSQL statement, then the app signs the user in.

## Deploy from GitHub

To release software, open `dev.ps1`, choose **9. Change software version**, and enter a version higher than the current version and existing release tags. The menu updates `Frontend/app.json` with the chosen version and the next Android and iOS build number. Web, native builds, and GitHub Actions read version information from that manifest. Commit the manifest with the release changes and push to `main`.

GitHub Actions runs checks on every push. A push that increases the software version starts the Android and iOS release builds, publishes an Expo update, and triggers deployment after verification. The Coolify job signs the push payload and sends it to the manual GitHub endpoint for HyGrow Backend and Frontend. Keep `HYGROW_COOLIFY_WEBHOOK_SECRET` in sync with both Coolify apps.

Check GitHub Actions and Coolify Deployment Logs for the matching commit. Keep that commit at the tip of `main` until the deployment and Expo update have been queued. To retry a failed release, rerun its GitHub Actions jobs.

Coolify is the source of truth for production secrets. Back up the HyGrow runtime environment to the ignored `Backend/.env`, update the public `Frontend/.env` and optional root pgAdmin `.env` from their owning services, then run `dev.ps1 CheckEnv` and `dev.ps1 Encrypt` from the software root. Commit the `.env.age` outputs and templates. The executable backend reads injected settings or a separate `.env.local` for isolated development.

## Where data lives

- PostgreSQL stores accounts and sessions, device ownership, crop cycles and summaries, crop log photos, inventory, listings, and orders including cash-on-delivery records. The API reads the latest dashboard snapshot and crop summaries here so existing queries and alerts stay available.
- Redis handles rate limits, short-lived sign-in challenges, and notification coordination.
- MongoDB stores one normalized raw document per accepted ESP32 sample in `hygrow_telemetry.sensor_samples`. It indexes device, ownership period, and capture time. The expiry index retains samples for seven days from server receipt.
- The backend checks ownership on every device and crop operation. The web and mobile apps read Cloud data through the backend API. The mobile app and supported HTTPS browsers can also discover paired boards and read encrypted Direct data on the local network.

### Raw telemetry delivery

Production requires `MONGODB_URI`. Run MongoDB on the backend's private Coolify network, include the database in the URI, and use a user scoped to `hygrow_telemetry`. An isolated development API can omit MongoDB when a test does not need raw telemetry.

The backend commits the deduplication record, dashboard and crop updates, and a temporary outbox entry together. A background worker upserts queued readings by stable sample ID and clears the entries after MongoDB acknowledges them. During an outage or delivery failure, uploads keep queuing and `/readyz` reports `mongo: false` independently of PostgreSQL and Redis. The worker discards entries past the seven-day retention window. Startup also queues each eligible pre-existing latest snapshot using the same sample ID. Earlier PostgreSQL deduplication rows only contain expiry metadata, so individual older readings cannot be reconstructed from them. The Coolify database has a daily local backup schedule with seven retained backups.

## Ask HyGrow

Keep `GEMINI_API_KEY` and `GEMINI_MODEL` on the backend. The configured model
handles general hydroponics questions. A fallback model handles temporary provider
errors, and common questions about saved readings, targets, crops, and recent
trends can be answered directly from the records.

The API authorizes each request as a Farmer account. It can compare that
account's paired devices and retrieve relevant current or archived crop logs.
The backend chooses measurements, timestamps, crop details, and configured targets
that fit the question. Conversation turns are
saved in PostgreSQL under the authenticated account. The first question appears
in history while the reply is pending and supplies the conversation title.
Replies can include Markdown tables and simple flowcharts. Earlier chats saved
by the app are available in **Saved on this device** on the original installation.
Use the delete button or hold a conversation to open its deletion confirmation.
On wide layouts, drag the Conversations divider or use its arrow-key controls
to resize the sidebar. The app remembers the width on that device.

Choose **Log an observation** in a new chat or type a request to log a plant
observation. The grower reviews the draft before it is saved through the existing
Plant Logs API, which checks the crop and the account’s device membership
again at save time.

## Device lifecycle

1. Derive the ID of a new board from the ESP32's permanent hardware identity. Provision a unique device credential. The ID identifies the board and the credential authenticates it. Enrollment links the two on the backend.
2. A signed-in Farmer uses the mobile app or a supported Web Bluetooth browser to select the board and enter its device access password. The owner can provide new Wi-Fi credentials or keep the saved network on firmware 3.2.11 or later. Pairing messages are encrypted. Each owner pairs through the board. The first owner can remove other owners' cloud access. Reset ownership with BOOT and pair again to revoke the old LAN key.
3. Every paired board appears in Plant Logs. Each account can track one active crop per paired board. Completed cycles stay with the account that recorded them.
4. The ESP32 sends signed, measured samples to the backend over HTTPS. Each sample has a device ID, ownership period, boot ID, sequence number, capture time, and validity per sensor. Deduplicate retries and assign delayed readings to the cycle active at capture time.
5. During a WAN outage, a phone with the cached owner key can read the board over a shared LAN. The board queues measured readings for upload after reconnecting. If neither transport is available, the app displays the last known reading with its timestamp. The existing first claim needs internet.
6. Hold BOOT for 3 seconds and release on steady blue to toggle pairing on firmware 3.2.17. Verified Bluetooth activity keeps the five-minute window open. Owners on the same Wi-Fi can also use **Connection settings → Pairing mode**. See [moving a board](TELEMETRY.md#move-a-board-to-another-wi-fi-network). Holding BOOT for 30 seconds and releasing resets pairing, Wi-Fi, and device access. The hardware identity stays fixed. The backend changes the ownership period once it verifies the board's newer reset state.

For each board, pipe its 64-character hexadecimal bootstrap key into `node scripts/enrollDevice.js DEVICE_ID HARDWARE_ID [NAME]` from the running backend container using its PostgreSQL environment. Match both identifiers to the board's pairing status. Enrollment preserves an existing registration for the same device ID.

## Crop log photo storage

Open **Plant Logs**, choose an active crop, then use **Add log** to attach a photo. Images are stored as binary data in `hygrow_crop_photos.image_bytes`. Each row is linked to the account, board, crop cycle, and observation. Photo reads require that account's session.

From a PostgreSQL console, use this read-only query to see recent uploads, their sizes, and expiry without opening the image contents.

```sql
SELECT device_id, cycle_id, observation_id, mime_type,
       octet_length(image_bytes) AS bytes, created_at, expires_at
FROM hygrow_crop_photos
ORDER BY created_at DESC
LIMIT 20;
```

New photos saved in Plant Logs and replacements for older photos stay with the observation until it is deleted. Photos uploaded under the previous three-month policy retain their original expiry. The backend prunes expired photo bytes at startup and every 15 minutes. Deleting an observation removes its notes and photo. Independently recorded sensor readings remain in the crop history.

## Research measurements

Study how local access and store-and-forward affect measurement loss and timeliness during network failures. Compare cloud-only operation with local access and buffered replay using the same boards, sensors, sample interval, and outage schedule.

| Measure | Evidence to record |
| --- | --- |
| Local availability | Valid live readings divided by expected observations during each outage |
| Recovery | Unique backfilled samples divided by expected buffered samples, with the queue limit reported |
| Latency | Capture-to-ingest and capture-to-display p50 and p95, divided by transport |
| Data integrity | Duplicate samples, stale data displayed as live, and samples attributed to the wrong crop or owner |
| Robustness | Results by outage length, board restart, clock synchronization, sensor disconnect, and ownership reset |

Run multiple trials per condition. Log the firmware revision, time source, fault start and end times, radio conditions, and raw counts. Separate bench results from live deployment and field results.
## Vercel web deployment

Vercel mirrors the live HyGrow Cloud web deployment. Use the repository root or `Frontend/` as the Vercel project root. Both Vercel configurations forward Expo pages, assets, and API requests to Oracle Coolify while keeping the Vercel URL in the browser. Both sites use the same accounts and records. Sign-in sessions are stored separately in each browser origin.

Authorize the exact production Vercel origin in the Google OAuth web client's **Authorized JavaScript origins** if Google sign-in is enabled. Verify `/readyz` and a direct app route on both sites after deployment.
