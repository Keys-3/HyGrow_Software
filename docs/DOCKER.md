# Docker deployment

Deploy two Dockerfile applications from `main` in the HyGrow production environment
in Coolify. Use the Volcanica destination shared by HyGrow PostgreSQL and Redis.

- **HyGrow Backend** uses `BackEnd/Dockerfile` with build context `BackEnd`. It has
  no public domain. Set its Docker network alias to `hygrow-api`, expose internal
  port 3000, and set its health check to `/readyz`.
- **HyGrow Frontend** uses `deploy/web.coolify.Dockerfile` with the repository root
  as build context. Assign `https://hygrow-india.duckdns.org` to port 80. Nginx
  serves the Expo web export and proxies backend requests to `hygrow-api:3000`.

Set the following variables in Coolify.

| Application | Variable | Value |
| --- | --- | --- |
| Frontend | `EXPO_PUBLIC_BACKEND_URL` | `https://hygrow-india.duckdns.org` at build time |
| Backend | `HYGROW_DATA_BACKEND` | `postgres` |
| Backend | `ALLOWED_ORIGINS` | `https://hygrow-india.duckdns.org` |
| Backend | `DATABASE_URL` | HyGrow PostgreSQL internal URL |
| Backend | `REDIS_URL` | HyGrow Redis internal URL |
| Backend | `HYGROW_DEVICE_TOKEN_KEY` | 32 random bytes encoded as lowercase hex |

Test the deployed page and `/readyz` on the HTTPS origin. Readiness connects to
PostgreSQL and Redis. For local Expo development, use `dev.ps1 Local`.
