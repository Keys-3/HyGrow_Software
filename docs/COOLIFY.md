# HyGrow on Oracle Coolify

The new stack starts with a clean database. The current Render application and Firebase project continue to serve their existing clients during the transition.

## Where data lives

- PostgreSQL owns accounts, devices, ownership periods, crop cycles, sensor history, and marketplace records. Keep the reported units and sensor validity alongside each observation. Use relational keys for ownership and crop attribution and JSONB for versioned payloads where needed.
- Redis holds transient rate limits and can coordinate jobs. PostgreSQL holds records required to reconstruct or retry a job.
- The backend checks ownership on every device and crop operation. The web and mobile apps read through the backend API. Device discovery and local readings are available through the mobile app.

## Device lifecycle

1. Derive the ID of a new board from the ESP32's permanent hardware identity. Provision a unique device credential. The ID identifies the board and the credential authenticates it. Enrollment links the two on the backend.
2. The signed-in mobile app discovers the board over Bluetooth, asks for its Web Doctor password, and sends Wi-Fi credentials over the encrypted pairing channel. The server completes ownership after validating proof from the board. The owner can rename the board.
3. Every paired board appears in Plant Logs immediately. Choose a crop on its board page to start a cycle. One device can have one active crop at a time. A completed cycle remains under its original owner and device even if the board changes hands.
4. The ESP32 sends signed, measured samples to the backend over HTTPS. Each sample has a device ID, ownership period, boot ID, sequence number, capture time, and validity per sensor. Deduplicate retries and assign delayed readings to the cycle active at capture time.
5. During a WAN outage, a phone with the cached owner key can read the board over a shared LAN. The board queues measured readings for upload after reconnecting. If neither transport is available, the app displays the last known reading with its timestamp. The existing first claim needs internet.
6. BOOT held for 3 seconds opens the setup window. BOOT held for 30 seconds resets saved pairing, Wi-Fi, and the Web Doctor password. The hardware identity stays fixed. The backend changes the ownership period once it verifies the board's newer reset state.

For each board, pipe its 64-character hexadecimal bootstrap key into `node scripts/enrollDevice.js DEVICE_ID HARDWARE_ID [NAME]` from the running backend container using its PostgreSQL environment. Match both identifiers to the board's pairing status. Enrollment preserves an existing registration for the same device ID.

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
