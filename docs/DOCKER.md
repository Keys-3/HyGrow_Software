# Docker deployment

Deploy two Dockerfile applications from `main` in the HyGrow production environment
in Coolify. Use the private destination shared by HyGrow PostgreSQL, Redis, and MongoDB.

- **HyGrow Backend** uses `Backend/Dockerfile` with build context `Backend`. It has
  no public domain. Set its Docker network alias to `hygrow-api`, expose internal
  port 3000, and set its health check to `/readyz`.
- **HyGrow Frontend** uses `deploy/web.coolify.Dockerfile` with the repository root
  as build context. Assign `https://hygrow-india.duckdns.org` to port 80. Nginx
  serves the Expo web export and proxies backend requests to `hygrow-api:3000`.
  Coolify routes public HTTP to HTTPS. Nginx sends HSTS, a Content Security
  Policy that blocks framing, and explicit referrer and content-type policies.

The backend image expects requests to arrive through the Coolify ingress and the
frontend Nginx proxy. Keep port 3000 private so network rate limits can use the
client address through those two proxies. Set `HYGROW_BEHIND_COOLIFY_PROXY=false`
if you run the backend image directly outside this deployment.

Set the following variables in Coolify.

| Application | Variable | Value |
| --- | --- | --- |
| Frontend | `EXPO_PUBLIC_BACKEND_URL` | `https://hygrow-india.duckdns.org` at build time |
| Backend | `HYGROW_DATA_BACKEND` | `postgres` |
| Backend | `ALLOWED_ORIGINS` | `https://hygrow-india.duckdns.org` |
| Backend | `DATABASE_URL` | HyGrow PostgreSQL internal URL |
| Backend | `REDIS_URL` | HyGrow Redis internal URL |
| Backend | `MONGODB_URI` | Private URI with the `hygrow_telemetry` database and scoped credentials |
| Backend | `HYGROW_DEVICE_TOKEN_SIGNING_KEY` | Required signing key for short-lived board credentials. Generate 32 random bytes encoded as lowercase hex. |
| Backend | `HYGROW_ACCOUNT_EMAIL_WEB_ORIGIN` | `https://hygrow-india.duckdns.org` for account email links |
| Backend | `HYGROW_DISEASE_DETECTION_SPACE` | Hugging Face Space ID for leaf disease detection |
| Backend | `HYGROW_GROWTH_PREDICTION_SPACE` | Hugging Face Space ID for crop growth prediction |

For email delivery, use an SMTP relay that supports implicit TLS on port 465
or STARTTLS on the configured port, which defaults to 587.

Test the deployed page and `/readyz` on the HTTPS origin. Confirm the HTTP
redirect, security headers, and three database checks, then verify a new device
upload reaches MongoDB. The [Coolify guide](COOLIFY.md) describes raw telemetry
delivery. Use `dev.ps1 Hosted` to connect Expo to Coolify over HTTPS.

The `Verify software` workflow requests the Coolify deployment and publishes the
mobile OTA update only after the software and database checks pass on `main`.
Confirm the matching commit is running in both Coolify applications after the
request succeeds. Rerun a failed release job from its verification run.
