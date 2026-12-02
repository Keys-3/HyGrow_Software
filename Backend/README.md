# HyGrow backend

Express APIs for device pairing, telemetry, crop history, accounts, plant
tools, and marketplace checkout. The [Coolify deployment guide](../docs/COOLIFY.md)
covers the primary PostgreSQL and Redis stack. Firebase backs the standby deployment.

## Run and verify

Use Node 22.13 or newer. From this directory run `npm ci`, copy `.env.example` to `.env`, and configure `DATABASE_URL`, `REDIS_URL`, and `HYGROW_DEVICE_TOKEN_KEY` before running `npm start`. Use a separate database for local development. Development uses `npm run dev`, and regression tests use `npm test`.

The legacy backend requires `HYGROW_DATA_BACKEND=firebase`. Firebase Admin uses Application Default Credentials and `FIREBASE_PROJECT_ID` (default `farm-help-383f1`). Configure your host's service identity or an ignored service-account file through `GOOGLE_APPLICATION_CREDENTIALS`. Firebase CLI login alone does not configure Admin SDK credentials. Never place service credentials or Gemini/SMTP/Razorpay secrets in Expo public configuration.

Standby account routes verify Firebase ID tokens. Standby administrative authorization requires the trusted custom claim `admin: true`. Coolify account routes verify session tokens stored in PostgreSQL. Web origins must appear in `ALLOWED_ORIGINS`. Native clients can omit Origin.

## Firebase configuration and Cloud Functions

The Firebase CLI configuration, rule files, indexes and separately deployed
disease inference function are in [`firebase/`](firebase). Start the Firebase
CLI from that directory. Run the Cloud Functions tests with Node 24:

```powershell
npm --prefix firebase/functions ci
npm --prefix firebase/functions test
```

See the [security guide](../Frontend/SECURITY.md#local-verification) for the
Firestore emulator and rules tests.

## Standby APIs

| Route | Body / behavior |
| --- | --- |
| GET / | Public health JSON |
| POST /api/disease-detect | `{imageBase64,fileName?}`; raw base64 or image data URL; returns `{success,result}` |
| POST /growth | Numeric `temperature` (-20..80), `humidity` (0..100), `tds` (0..10000), `ph` (0..14); returns `{success,prediction}` |
| POST /api/chat | `{message,history?}`; returns `{success,reply}`. /chat is an alias. |
| POST /api/email/send | `{listingId,subject,text,attachments?}` contacts that listing's seller; omit listingId to contact configured support only. |
| POST /api/payment/create-order | `{listingId,quantity}`; returns Razorpay `order` and public `keyId`. Price and INR total are derived from Firestore. |
| POST /api/payment/verify | Razorpay `razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature`; verifies HMAC, buyer, captured amount, currency and refund state with Razorpay. |
| POST /api/orders | Authoritative checkout described below |
| PATCH /api/orders/:id/status | `{status,notes?,location?}`; checks actor and transition and writes tracking atomically |
| POST /api/payment/refund | Administrator only; responds 409 directing the operator to manual gateway reconciliation. |

Chat requires `GEMINI_API_KEY` and an available `GEMINI_MODEL` for crop-care replies. History contains at most 20 alternating `{role:'user'|'model',text}` messages, starting with user and ending with model. Send complete pairs and keep the new user message separate. Individual messages are limited to 4000 characters. The backend gives scope classification up to 6.5 seconds and allowed answer generation up to 30 seconds. Both stages call the fixed Google Generative Language host.

Images accept PNG, JPEG and WebP signatures, at most 5 MiB decoded, inside a 7 MiB JSON request. Original filenames never choose server paths. Temporary images use random names under the OS temporary directory and are removed in a finally block; inference times out after 45 seconds. Signature checks identify supported image types; the model still validates image contents.

Email requires explicit SMTP configuration; no fallback test accounts or credentials exist. Seller addresses are resolved through the listing and Firebase Authentication. The reply address comes from the authenticated account. Only one image attachment is accepted, shaped as `{filename,content:<base64>,encoding:'base64'}`; arbitrary Nodemailer options, local paths and URLs are rejected and file/URL access is disabled. The support destination defaults to the project contact address and can be changed through `SUPPORT_EMAIL`.

## Account email templates

With SMTP configured, Coolify sends a branded welcome email after a new password or Google signup. Set `HYGROW_PUBLIC_ORIGIN` to the public HTTPS web origin to include an **Open HyGrow** button. Notification verification and sensor alerts use the same design. Each SMTP message includes HTML and plain-text content.

The standby Firebase deployment sends password resets directly through Firebase Authentication. Generate the matching HTML with `node scripts/renderFirebasePasswordResetEmail.js` from `Backend/`. Configure it as the Password reset template body, with **Reset your HyGrow password** as the subject. Keep `%LINK%` so Firebase supplies the action link. The Firebase project must support editing the HTML body for this template. [Identity Platform template reference](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v2/Config#emailtemplate)

## Authoritative orders

POST /api/orders accepts:

```json
{
  "items": [{"listing_id": "listing-id", "quantity": 2}],
  "payment_method": "COD",
  "shipping_address": "1 Main Street",
  "shipping_city": "Delhi",
  "shipping_state": "Delhi",
  "shipping_pincode": "110001",
  "notes": ""
}
```

ONLINE additionally requires `transaction_id` containing a captured Razorpay payment ID and currently supports one listing per checkout. COD permits up to 20 distinct listings. Server transactions read active listings (`is_active: true`), validate stock, derive seller/price/total, decrement stock, and write `orders`, `order_items` and `order_tracking`. Client prices, totals, seller IDs and order status are ignored. The order stores `seller_ids` and an immutable item snapshot for authorization and cancellation. Listing prices must be positive numbers with at most two decimal places; quantities are integers from 1 to 10000.

ONLINE payments must match the authenticated buyer, listing, quantity and current total. A private `payment_consumptions` document binds each payment to one order atomically; retries return that order without decrementing stock again. A price/stock change after payment may require administrator reconciliation instead of creating an invalid order.

Statuses progress pending → confirmed → processing → out_for_delivery → delivered. A single seller or administrator can advance fulfilment; multi-seller orders require administrator updates. Customers can cancel their pending COD orders; sellers can cancel pending COD orders; administrators can cancel COD orders before dispatch. Cancellation restores stock once and records tracking. Only administrators can mark delivered COD orders returned. Older orders without the immutable item snapshot require manual stock reconciliation.

Automatic refunds, paid-order cancellation/returns and order deletion are disabled. An administrator must reconcile payment and fulfilment in the Razorpay dashboard and trusted administrative tooling. Failed verification does not imply an automatic refund. Payments captured while stock/prices changed also require this reconciliation. Deploy the accompanying Firestore rules to deny client writes to orders/items/tracking and payment consumption records.

## Device pairing and crop history

### Current Coolify firmware

Enroll the board in the running Coolify backend. Current firmware uses its
eFuse-based ID as both Device ID and hardware ID. The enrollment tool takes
the board's unique bootstrap key from standard input:

```powershell
Get-Content -LiteralPath .\board-key.txt | node scripts/enrollDevice.js esp32-aabbccddeeff esp32-aabbccddeeff "Grow rack"
```

Set `HYGROW_SETUP_API_URL` and `HYGROW_SETUP_BOOTSTRAP_KEY_HEX` in the
board's ignored `secrets.h`. The signed-in mobile app starts the claim.
The board completes it over HTTPS and renews its short-lived device token
using the bootstrap key. See [device lifecycle and storage](../docs/COOLIFY.md#device-lifecycle).

### Standby Firebase devices

Enroll each board with its stable Device ID, hardware ID and a unique random 32-byte bootstrap key. Supply the key as lowercase hex to firmware in the ignored `HYGROW_SETUP_BOOTSTRAP_KEY_HEX` secret and through standard input to the enrollment script. The operator must be connected to the intended Firebase project with Application Default Credentials. The script preserves an existing enrollment.

```powershell
Get-Content -LiteralPath .\board-key.txt | node scripts/enrollDevice.js grow-01 esp32-aabbccddeeff "Grow rack"
```

Older Firebase firmware uses its configured device ID and Firebase API key
to exchange the custom token. Set `HYGROW_SETUP_API_URL` to the standby HTTPS
origin. The backend service identity needs Firebase Auth user management and
permission to sign custom tokens. Keep board keys and LAN credentials out of
logs, source control, and Expo configuration.

| Path under `/api/device-setup` | Access and result |
| --- | --- |
| POST `/claim` | App account sends board challenge and proof. Returns the two-minute reservation and encrypted setup envelope. |
| POST `/complete` | Board proof completes the current reservation. Returns a custom token for the board’s stable Firebase UID and current ownership epoch. |
| POST `/telemetry` | Firebase device ID token and board proof. Accepts a live sample and up to 16 delayed samples from the preceding seven days. |
| GET `/devices` | Current owner’s devices and ownership credentials. Responses use `Cache-Control: no-store`. |
| PATCH, DELETE `/devices/:deviceId` | Set the current display name or release the device. Release ends its active cycle and preserves the account’s history. |
| GET `/cycles`, GET `/devices/:deviceId/cycles` | Private cycle summaries, including completed cycles for released boards. |
| POST `/devices/:deviceId/cycles` | Start one cycle with crop, planting date, optional expected days to harvest, optional farm time zone, and optional named sensor target ranges. |
| POST `/devices/:deviceId/cycles/:cycleId/harvest` | Mark the active cycle harvested. |
| GET `/devices/:deviceId/cycles/:cycleId/logs` | Daily measured averages, minimums, maximums, sample counts, and up to six intraday trend points per day. |

Each `trend` entry contains `timestamp` (the latest actual sample in the
four-hour farm-local window, in Unix milliseconds) and `readings` (an average
per measured channel). Empty windows are omitted. Existing daily summaries
remain available when the day predates intraday recording.

Roll out the Express API with the matching
[Firestore rules](firebase/firestore.rules) and
[indexes](firebase/firestore.indexes.json) before enrolling production boards.
The checked-in indexes include the existing production inventory, marketplace,
and order indexes as well as the new crop-cycle indexes. Compare with the
target database before deploying, decline any proposed index deletions, and
wait for the new indexes to finish building.

Automatic expiration of `deviceSamples` records uses Firestore TTL, which
requires [billing](https://firebase.google.com/docs/firestore/quotas#free-quota).
On a project without billing, add the required composite indexes separately
and run `firebase deploy --only firestore:rules` from `Backend/firebase`.

The new rules scope enrolled board reads to the owner. The backend writes the
paired board’s cloud data. Unenrolled legacy boards keep their existing access
until enrollment. Enrolling an existing Device ID disables its legacy cloud
path, so enroll it when ready to pair. If the ESP32 resets offline, the backend
learns about the reset at the next attested setup request.

## Operational limits

The backend enforces 60 authenticated requests per minute and five email requests per hour per account in each process. Limits are process-local; multi-instance deployments should add shared quotas at an API gateway. Gradio requests time out locally; the upstream provider may continue computation. A timed-out inference cannot refer to the removed local file because its bytes are buffered before submission. Restarting the service clears in-memory counters. Run the backend behind HTTPS; the app needs the deployed backend URL and its Firebase login configuration.

No live email, gateway, Gemini or Hugging Face calls run during the regression suite. Production credentials, provider capture settings, Firestore rule deployment and live end-to-end checkout remain deployment checks.

Public contact forms post to `POST /api/contact` with `{subject,text,replyTo,attachments?}`. This endpoint does not require login and limits submissions to five per hour per source IP. It sends only to `SUPPORT_EMAIL` (or `SMTP_USER` when unset); caller-selected recipients are rejected. Optional attachments use validated inline images. Deploy the updated backend before releasing the frontend forms. SMTP credentials remain backend-only.

From the software root, run `./dev.ps1 Local` to test web feedback against the local API. When starting each package separately, run `npm --prefix Backend run dev` and set `EXPO_PUBLIC_BACKEND_URL=http://localhost:3000` for the frontend. Metro uses it to proxy web API requests. Restart Expo after changing public environment variables.

Android/iOS contact forms use the HTTPS `EXPO_PUBLIC_CONTACT_BACKEND_URL` from EAS/release configuration, with `EXPO_PUBLIC_BACKEND_URL` as fallback. Deploy `POST /api/contact` and configure SMTP on that hosted backend before releasing the app. Localhost contact settings are ignored by native/release builds. Forms wait up to 90 seconds for a response, preserve fields after failures, and never automatically retry an uncertain delivery. Native keyboard avoidance and handled keyboard taps are enabled on contact screens.
