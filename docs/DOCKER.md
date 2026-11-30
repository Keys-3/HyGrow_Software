# Docker deployment

Deploy `compose.yaml` from `main` in the HyGrow production environment in Coolify.
Use the Volcanica destination shared by the standalone HyGrow PostgreSQL and Redis
services and enable **Connect to Predefined Network**. Assign
`https://hygrow-india.duckdns.org:80` to the `web` service. Nginx serves the Expo web
export and proxies backend calls to the private `api:3000` container.

Set the following variables in Coolify.

| Variable | Value |
| --- | --- |
| `HYGROW_PUBLIC_ORIGIN` | `https://hygrow-india.duckdns.org` |
| `DATABASE_URL` | HyGrow PostgreSQL internal URL |
| `REDIS_URL` | HyGrow Redis internal URL |
| `HYGROW_DEVICE_TOKEN_KEY` | 32 random bytes encoded as lowercase hex |

Test the deployed page and `/readyz` on the HTTPS origin. Readiness connects to
PostgreSQL and Redis. For local Expo development, use `dev.ps1 Local`.
