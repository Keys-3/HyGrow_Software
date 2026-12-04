# HyGrow app security

The web and native apps use the HyGrow Express API over HTTPS. The API verifies PostgreSQL-backed account sessions, account roles, and resource ownership before serving private records. Browser requests use the hosted origin. Database, mail, and model credentials belong on the server.

The hosted app uses HTTP Strict Transport Security and blocks framing of the site. The mobile app's system-browser sign-in still uses the same account flow.

## Accounts and roles

- Farmer accounts manage their paired boards, crop cycles, inventory, listings, and seller orders.
- Customer accounts can browse listings, place cash-on-delivery orders, and manage their own eligible orders.
- The API derives roles and ownership from stored account and device records. Marketplace writes validate stock and price in PostgreSQL.
- Native Google sign-in uses a proof-key flow through the system browser. The app stores its session credential in native secure storage. Signing out revokes that session.

## Device access

The mobile app uses Bluetooth during setup and verifies the board's pairing proof through the API. The board uses a separate short-lived device token and signed requests for cloud telemetry. Ownership checks use the board's current ownership period. A paired account uses its LAN key for authenticated, encrypted Direct readings on a supported browser or in the mobile app.

Calibration opens the device's Web Doctor on its own page. Boards currently serve Web Doctor over local HTTP. The hosted site keeps account login and device credential entry on separate pages.

Removing an owner revokes cloud access. A board ownership reset and fresh pairing are currently required to replace the LAN key copied to a removed owner. The BOOT ownership reset clears pairing and Wi-Fi. A full factory reset is a separate operation.

See the [operator enrollment guide](../Backend/README.md#device-pairing-and-crop-history) and [device telemetry guide](../docs/TELEMETRY.md).

## Verification

Run `npm test` and `npm run typecheck` from the frontend. The backend test suite covers account sessions, device proof and ownership, private logs, and marketplace transactions. Use isolated test databases for write-path integration checks.
