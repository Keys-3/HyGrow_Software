# HyGrow maintenance

- `FrontEnd/` is the shipped Expo Router app for web, Android, and iOS. `BackEnd/` is the authenticated API. Check both package lockfiles when changing frontend dependencies because the frontend also installs standalone.
- `/` and `/home` serve the public landing page. `/login` serves sign-in. `/logout` signs out the current Firebase session and returns to `/`. Keep the current routes and role guards unless the task explicitly changes them.
- Keep a single Firebase session bootstrap in `AuthBootstrap`. Link Google to the existing authenticated UID in Settings. Keep existing profiles and never merge or delete accounts based on an email match.
- Treat Firebase and the ESP32 as separate data sources. Sensor identities, missing values, and sample freshness must survive every app transformation. Filter firmware demo readings out of app screens and logs. The device web dashboard owns firmware configuration and demo mode.
- An app sensor set assigns a Firebase Device ID and stores its own app ranges. Use `applySensorSetThresholds` for manual range overrides and `getPlantTargets` when displaying either day or night ranges. Preserve original device attribution in recorded plant history.
- Keep account caches and pending writes scoped by UID. Keep deterministic log IDs across offline retries. Test account switches, app restart, and cloud recovery when changing persistence.
- Use existing theme tokens for card spacing and surfaces. Keep dark-mode page, card, and navigation surfaces neutral charcoal. Check phone and desktop widths when changing shared routes.
- Before publishing changes, run `npm --prefix FrontEnd run typecheck`, `npm --prefix FrontEnd test`, `npm --prefix BackEnd test`, and `npm --prefix FrontEnd run build:web`. Use the Firebase emulator for rules and account-data tests. Native OAuth requires the signing and client registration described in `FrontEnd/README.md`.
- Smoke-test the visible Dashboard link as a guest, a protected direct URL, logout, and Settings with a signed-in sensor set. Exercise gallery controls and compare light and dark geometry when changing the landing page.
- Keep `.env` and `.env.example` keys aligned. Commit only the template and encrypted `.env.age` backup. Verify the backup round trip before pushing.
