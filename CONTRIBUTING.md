# Contributing to HyGrow Software

Read the [code of conduct](CODE_OF_CONDUCT.md) and [reuse terms](LICENSE). For changes that require copying or modifying project material, obtain written permission first. You can report a problem or suggest an improvement through GitHub Issues. Report suspected vulnerabilities [privately](SECURITY.md).

Start with the [working guide](AGENTS.md) and [developer setup](docs/DEVELOPMENT.md). Trace an app change through its screen, service and API route. For a permissions change, test both an allowed request and a request from another account using fixtures.

## Check the change

- From `Frontend/`, run `npm ci`, `npm run typecheck` and `npm test`. Run `npm run build:web` for UI, navigation or bundling changes.
- From `Backend/`, run `npm ci` and `npm test`. Identify any integration checks that require the CI database services.
- For interface changes, include desktop and phone screenshots in light and dark themes. Check loading, empty and error states with test accounts.
- Keep the app version unchanged for routine work. A release uses the version selected by the maintainer through `dev.ps1`.

## Submit for review

Keep each change focused. Explain the user impact, how to verify it and any checks still pending. Credit sources and confirm that you have permission to contribute the files. Remove tokens, cookies, contact details, order numbers, customer addresses, and device identifiers before sharing evidence.
