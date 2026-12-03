# HyGrow app security

The web and native apps use the HyGrow Express API over HTTPS. The API verifies PostgreSQL-backed account sessions, account roles, and resource ownership before serving private records. Browser requests use the hosted origin. Database, mail, and model credentials belong on the server.

## Accounts and roles

- Farmer accounts manage their paired boards, crop cycles, inventory, listings, and seller orders.
- Customer accounts can browse listings, place cash-on-delivery orders, and manage their own eligible orders.
- The API derives roles and ownership from stored account and device records. Marketplace writes validate stock and price in PostgreSQL.
- Native Google sign-in uses a proof-key flow through the system browser. The app stores its session credential in native secure storage. Signing out revokes that session.

## Device access

The mobile app uses Bluetooth during setup and verifies the board's pairing proof through the API. The board uses a separate short-lived device token and signed requests for cloud telemetry. Ownership checks use the board's current ownership period. A paired mobile account can use its saved LAN key for authenticated Direct readings on the same network. The hosted web dashboard uses the cloud API.

See the [operator enrollment guide](../Backend/README.md#device-pairing-and-crop-history) and [device telemetry guide](../docs/TELEMETRY.md).

## Verification

Run `npm test` and `npm run typecheck` from the frontend. The backend test suite covers account sessions, device proof and ownership, private logs, and marketplace transactions. Use isolated test databases for write-path integration checks.
