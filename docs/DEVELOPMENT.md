# Development environments

Open PowerShell 5.1 or newer in the software repository with Node.js 22.13 or newer installed. Run `.\dev.ps1` to open the menu. Reopen it to choose the next action after an operation finishes.

| Option | Purpose |
| --- | --- |
| **1** | Install the frontend and backend dependencies from their lockfiles. |
| **2** | Restore the team’s encrypted environment backups. |
| **3** | Encrypt the software root, frontend, and backend environment backups for Git. |
| **4** | Verify that restored files match their templates. |
| **5** | Run Expo against the deployed Coolify API over HTTPS. |
| **6** | Run Expo and the API against isolated development databases. |
| **7** | Open pgAdmin for authorized database maintenance. |
| **8** | Set up an isolated development profile. |

## First run

For the hosted backend, choose **1**, then **5**. Expo prints the local web address. Hosted mode uses production through the deployed API. It works without local database credentials or an age key.

For isolated development, start or obtain access to development PostgreSQL and Redis. Choose **1**, then **8**. Enter the isolated URLs. Add MongoDB to test raw readings and the retry queue. Setup checks those connections, creates a separate device signing key, and writes `Backend/.env.local`. Choose **6** to launch the app. Verify the configured services by opening `/readyz` at the Expo web address. Use **Ctrl+C** to stop.

`-LocalBackendEnvFile` selects another ignored development profile. Automation can provide `HYGROW_DEV_DATABASE_URL`, `HYGROW_DEV_REDIS_URL`, and `HYGROW_DEV_MONGODB_URI` to the setup process. Use separate development credentials for any optional providers in that profile.

## Production backups

Install `age` and obtain the private identity from the team’s secret store before using **2**. Paste the single identity line at the masked prompt. `-IdentityFile` also supports an existing identity file. All selected backups are checked before restoration. Existing files with different contents are preserved unless `-Force` is supplied.

| File | Purpose |
| --- | --- |
| `.env` | Optional pgAdmin access for authorized maintainers. |
| `Frontend/.env` | Public API origin used by the frontend. |
| `Backend/.env` | Restored production backend configuration. |
| `Backend/.env.local` | Separate development configuration used by option **6**. |

`-Scope Root`, `-Scope Frontend`, and `-Scope Backend` select one backup for options **2**, **3**, and **4**. Keep plaintext environments and the age identity out of Git. Commit the encrypted `.env.age` files with their templates. Coolify is the production source of truth.
