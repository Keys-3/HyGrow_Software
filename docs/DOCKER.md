# Docker deployment

The backend image is defined in `BackEnd/Dockerfile`. The web image is
defined in `deploy/web.Dockerfile` and serves the Expo web export through Nginx.
Android and iOS still use the native release workflow.

From the software root on Windows, restore the local environments if needed and
start the containers:

```powershell
.\dev.ps1 Decrypt
docker compose config --quiet
docker compose up --build -d
```

The web server listens on port 8081 and uses the hosted HTTPS API by default.
The API container exposes its health endpoint at `http://localhost:3000/`.
To work against a local API over HTTP, use `dev.ps1 Local` with Expo in development
mode.

For a cloud deployment, set `EXPO_PUBLIC_BACKEND_URL` to the public HTTPS API
URL before building the web image. Terminate TLS at the cloud provider or reverse
proxy. Include the web origin in the API's `ALLOWED_ORIGINS` and authorize the
web domain in Firebase Authentication when enabling Google sign-in. Expo embeds
`EXPO_PUBLIC_*` settings when it exports the site, so rebuild the web image after
changing them.

The backend reads `BackEnd/.env` at container startup. In a managed container
service, supply those values through its environment or secret settings.
