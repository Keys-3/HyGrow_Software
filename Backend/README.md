# HyGrow backend

Express APIs for accounts, device pairing, telemetry, crop history, plant tools, and marketplace checkout. The [Coolify deployment guide](../docs/COOLIFY.md) covers PostgreSQL, Redis, and MongoDB.

See [Ask HyGrow](../docs/ASK_HYGROW.md) for retrieval sources, supported actions, and confirmation behavior.

## Run and verify

Use Node 22.13 or newer. Run `./dev.ps1 SetupLocal` from the software root to create `.env.local` for isolated development databases, then run `./dev.ps1 Local`. Supply a development MongoDB URI with the database name to test the full raw telemetry flow. See the [development setup](../README.md#development-setup) for hosted mode and separate development profiles.

The signing key stays on the server and signs the short-lived credentials used by paired boards for cloud uploads. The app's Direct connection uses a separate credential for the paired board.

Firmware updates use the latest stable release published by HyGrow IoT. The board downloads through the API over the internet. The API tracks transfer progress, and the board reports the final boot result. The app or browser can be on a different network. A device's first owner can restore an older published stable release from 3.2.8 onward when the board runs firmware that reports restore support. The device uses the same verified transfer and boot checks for updates and restores.

Run `npm test`. CI starts PostgreSQL and MongoDB for the integration tests. For local integration tests, set `HYGROW_TEST_POSTGRES_URL` and `HYGROW_TEST_MONGODB_URI` to isolated databases. These tests cover ownership, telemetry retries, account sessions, and order consistency. `/readyz` reports PostgreSQL and Redis readiness and, when configured, MongoDB connectivity and delivery status.

The production entry point is `server.js` and starts the Coolify API. Coolify records crop measurements through paired-device telemetry and uses cash on delivery for marketplace orders.

## Production APIs

| Area | Access and behavior |
| --- | --- |
| `/api/account` | Registration, email and password sign-in, Google sign-in, profile, preferences, and sign-out. PostgreSQL stores session token digests. |
| `/api/account/admin` | Human admin sessions only. Provides searchable management directories and scoped account, profile, delivery address, session and access controls. |
| `/api/device-setup` | Proof-based enrollment, signed telemetry, device ownership, and crop data. Farmer device and crop requests require a valid account session. |
| `/api/marketplace` | Public listings. Farmers manage inventory and seller orders. Customers place cash-on-delivery orders and track or cancel their pending orders. |
| `/api/disease-detect`, `/growth`, `/api/chat` | Signed-in Farmer requests go through the configured model services and Redis rate limits. |
| `/api/contact` | Public support form with a fixed server-side recipient and a Redis rate limit of five submissions per hour per network key. |

### Administrator operations

`GET /api/account/admin/management/:section` accepts `accounts`, `devices`, `crops`, `inventory`, `orders` or `activity` with optional `search`, `filter` and one-based `page`. Pages contain up to 20 records. Device rows represent paired account memberships. Inventory and orders open in the grower's workspace when available.

Access changes use the current revision from the account's settings and one of `suspend`, `restore` or `revoke`. Concurrent changes return 409. The server records access, profile, delivery address and deletion actions in the same transaction as the change. The activity feed also records successful workspace writes after the response finishes, so these entries are best effort. It stores actor and target IDs, action, time and an optional reason category. Pairing, ownership transfers and firmware actions remain owner-only.

### Plant models

`HYGROW_DISEASE_DETECTION_SPACE` selects the Hugging Face Space for leaf photo diagnosis. `HYGROW_GROWTH_PREDICTION_SPACE` selects the Space for growth predictions from sensor readings. Both settings accept an `owner/name` value and default to the project's Spaces. If a self-hosted installation overrides either model, update the setting names in its environment and redeploy to keep using those Spaces.

### Marketplace checkout

`GET /api/marketplace/postal-codes/:pin` looks up an Indian PIN without sign-in. It returns the state, an editable city or district suggestion, and matching post office areas. Unknown codes return 404. The lookup uses the bundled directory and sends no address data to another provider.

Adapted from the Department of Posts, Ministry of Communications, Government of India, 2020, [All India Pincode Directory till last month](https://www.data.gov.in/resource/all-india-pincode-directory-till-last-month), Open Government Data (OGD) Platform India, updated 03/10/2025. Released under NDSAP and licensed under the [Government Open Data License – India](https://www.data.gov.in/Godl).

`POST /api/marketplace/orders` accepts a listing ID, quantity, shipping address, city, state, postal code, optional notes, and an idempotency key. Current clients also send `expected_unit_price`, which the API checks against the listing price before creating a new order. A changed price returns HTTP 409 and leaves stock intact. A retry with the same order request returns the existing order. The marketplace records cash on delivery.

### Account email and contact

With SMTP configured, the API sends a welcome email after password or Google signup. Use port 465 for implicit TLS. Other ports require STARTTLS, including the default port 587. Set `HYGROW_ACCOUNT_EMAIL_WEB_ORIGIN` to the public HTTPS web origin to include a link to the app. Notification verification and sensor alerts use the same email transport.

Account recovery uses the same SMTP configuration. Manage or verify contact details under **Settings → Account**. A sign-in email change requires approval from both inboxes. **Forgot password** on the sign-in page sends a reset link valid for 20 minutes. Inside **Sign-in and security**, it sends a six-digit code to a verified email address. Codes expire in 10 minutes and are tied to the signed-in session. A successful reset revokes all sessions.

[Incoming WhatsApp verification](../docs/WHATSAPP.md) verifies the saved phone number only. An authenticated `POST /api/account/phone/verify` with `{"channel":"whatsapp"}` prepares a one-time message. The user sends it to the business number. Meta delivers it to `/api/whatsapp/webhook`. The app reads the status with `GET /api/account/phone/verify`. This flow sends no outbound messages and grants no password recovery or notification permissions.

`POST /api/contact` accepts `subject`, `text`, `replyTo`, and an optional inline image attachment. `SUPPORT_EMAIL` selects the destination. The form uses SMTP settings on the server. Keep SMTP, database, and provider credentials in backend configuration.

## Device pairing and crop history

Enroll the board in the running Coolify backend. Current firmware uses its eFuse-based ID as both Device ID and hardware ID. The enrollment tool takes the board's unique bootstrap key on standard input.

```powershell
Get-Content -LiteralPath .\board-key.txt | node scripts/enrollDevice.js esp32-aabbccddeeff esp32-aabbccddeeff "Grow rack"
```

Set `HYGROW_SETUP_API_URL` and `HYGROW_SETUP_BOOTSTRAP_KEY_HEX` in the board's ignored `secrets.h`. A signed-in Farmer starts the claim from the mobile app or a supported Web Bluetooth browser. The board completes it over HTTPS and renews its short-lived device token using its bootstrap key. See the [device lifecycle](../docs/COOLIFY.md#device-lifecycle).

| Path under `/api/device-setup` | Result |
| --- | --- |
| `POST /claim` | The farmer sends a signed board challenge. Interactive Bluetooth setup (`bleSession: 1`) has ten minutes to finish, including Wi-Fi scanning and retries. Legacy reservations last two minutes. |
| `POST /claim/cancel` | The same account can cancel its unfinished reservation using `deviceId` and `claimId`. A late request leaves a new attempt or completed pairing intact. |
| `POST /complete`, `POST /token` | A board proof completes pairing or renews the device token. |
| `POST /telemetry` | A device token and signed proof submit the latest reading and up to 16 delayed samples from the preceding seven days. |
| `GET /devices`, `GET /devices/:deviceId/latest` | Returns the account's device list or its selected device's cloud reading. |
| `GET /devices/:deviceId/firmware`, `GET /devices/:deviceId/firmware/releases`, `POST /devices/:deviceId/firmware` | Reads firmware status and progress, lists compatible stable releases, or starts an update or restore. Starting a transfer requires the device's first owner. |
| `GET /cycles`, `GET /devices/:deviceId/cycles` | Returns the account's crop cycles, including completed cycles for released boards. |
| `POST /devices/:deviceId/cycles` | Starts a crop for the account and board. |
| `POST /devices/:deviceId/cycles/:cycleId/harvest` | Marks the account's active crop as harvested. |
| `GET /devices/:deviceId/cycles/:cycleId/logs` | Returns daily measured averages, minimums, maximums, sample counts, and up to six intraday trend points per day. |

Each trend contains `timestamp`, the latest actual sample in that four-hour farm-local window, and `readings`, the average per measured channel. MongoDB retains normalized raw readings for seven days from server receipt. The dashboard and crop logs use PostgreSQL projections.
