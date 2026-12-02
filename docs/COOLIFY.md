# HyGrow on Oracle Coolify

Oracle Coolify is the primary HyGrow deployment. The current Expo app and Express server use PostgreSQL exclusively. Existing legacy deployments have separate accounts and data in Firebase.

## Local development

Run `./dev.ps1 Hosted` to start Expo against the Coolify API. Metro proxies web API requests through the Expo origin, so web sign-in stays same-origin. The Hosted launcher uses production records. For isolated development use `./dev.ps1 Local` with a development PostgreSQL database, Redis, and a development device-token key in `Backend/.env`. Set `EXPO_PUBLIC_BACKEND_URL` in `Frontend/.env` to the Coolify HTTPS origin for native development. Native sign-in requires an HTTPS origin.

Open `http://localhost:8081/readyz` to check the proxy. It should return JSON with `ready`, `postgres`, and `redis` set to `true`. If it returns the Expo page, restart the development server. Signup checks email format and requires an 8–128 character password. The API creates the account and session in one PostgreSQL statement, then the app signs the user in.

## Legacy data transfer

Changing the runtime does not import legacy records. Before retiring the legacy stack, obtain a read-only Firebase Authentication, Firestore, and Storage export and a backup of the target PostgreSQL database. Rehearse the import on a separate database and reconcile account identities before importing linked records. Validate counts and ownership for grower inventory and orders, device registrations and readings, and crop logs and photo bytes. Verify sign-in and device pairing with test accounts and test boards. Keep legacy credentials and records available until the transfer is reconciled.

## Deploy from GitHub

The **Deploy HyGrow to Coolify** workflow forwards pushes to `main` to the HyGrow Backend and Frontend in Coolify. Both apps track `Keys-3/HyGrow_Software` on `main` with **Deploy on push (webhooks)** selected. The workflow signs the GitHub push payload using the `HYGROW_COOLIFY_WEBHOOK_SECRET` repository secret. Keep its value in sync with the GitHub manual webhook secret in both Coolify apps.

Check GitHub Actions for delivery and Coolify Deployment Logs for the matching commit and build result.

## Where data lives

- PostgreSQL stores accounts, device registrations, crop cycles, sensor history, crop log photos, and marketplace records. Device photos use separate binary rows so readings and notes can be queried without loading images.
- Redis holds transient rate limits and can coordinate jobs. PostgreSQL holds records required to reconstruct or retry a job.
- The backend checks ownership on every device and crop operation. The web and mobile apps read through the backend API. Device discovery and local readings are available through the mobile app.

## Device lifecycle

1. Derive the ID of a new board from the ESP32's permanent hardware identity. Provision a unique device credential. The ID identifies the board and the credential authenticates it. Enrollment links the two on the backend.
2. The signed-in mobile app discovers the board over Bluetooth, asks for its Web Doctor password, and sends Wi-Fi credentials over the encrypted pairing channel. Each owner pairs through the board. The first owner can remove other owners from the device.
3. Every paired board appears in Plant Logs. Each account can track one active crop per paired board. Completed cycles stay with the account that recorded them.
4. The ESP32 sends signed, measured samples to the backend over HTTPS. Each sample has a device ID, ownership period, boot ID, sequence number, capture time, and validity per sensor. Deduplicate retries and assign delayed readings to the cycle active at capture time.
5. During a WAN outage, a phone with the cached owner key can read the board over a shared LAN. The board queues measured readings for upload after reconnecting. If neither transport is available, the app displays the last known reading with its timestamp. The existing first claim needs internet.
6. Hold BOOT for 3 seconds and release it to toggle the five-minute setup window. Hold it for 30 seconds and release it to reset saved pairing, Wi-Fi, and the Web Doctor password. The hardware identity stays fixed. The backend changes the ownership period once it verifies the board's newer reset state.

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

Photos expire three calendar months after upload. The API stops serving them at expiry, and the backend deletes expired bytes in batches at startup and every 15 minutes. Log notes, stages, and readings stay available. Database backups follow their own retention schedule.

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
