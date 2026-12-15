# HyGrow Software guide

- HyGrow is a final-year college project built for real growers and customers. Keep onboarding, pairing, and account features usable with the same build for every user.
- Resolve user, device, network, and crop settings at runtime through their normal setup and account flows. Keep sample IDs, addresses, and credentials in fixtures or local configuration.

## Find the owning code

- Work in `Frontend/` for the app or `Backend/` for the API. Check the software repository diff with `git status --short` from this directory before editing.
- The app uses the Coolify API for sign-in, cloud telemetry, marketplace, and plant records. Check the owning hook or service before changing those flows. Scope each action and its results to the selected account and device or crop cycle.
- Route every new user image upload through `prepareImageUpload` in `Backend/utils/imageUpload.js` before saving, forwarding, or attaching it. Use the returned bytes, MIME type and extension. Test conversion through the new entry point and keep older photos readable.
- The Plant Logs catalog starts at `Frontend/app/(tabs)/plants.js`. The crop route is `/plant-log`. `DeviceCropWorkspace` owns paired crop state and mutations. `PlantEvidenceWorkspace` renders the crop overview and log actions for paired crop cycles.
- The Dashboard shows device connectivity and live readings. Plant Logs shows saved crop evidence. Use the selected device's telemetry state for connectivity indicators. Keep loading, stale readings, and unassigned devices distinct.
- Move or remove UI through its actual callers. When retiring a redundant view, remove its toggle and state while verifying that historical records, exports, and existing management actions remain reachable. Preserve stored records unless the user explicitly requests a data operation.

## Interface changes

- Build on the existing theme, components, and navigation. For UI work, start with Better Design’s `find-design-system`, load `get-ui-principle` before styling and `get-ux-principle` before behavior, then review with `get-review-rules`, `check-comprehension`, and `inspect-spacing`. Use the React Native guide for app-specific work.
- When asked about a library, framework, SDK, API, CLI, or cloud service, use Context7’s `resolve-library-id` and `query-docs`. Report unavailable tools or unfinished verification explicitly.
- Check narrow and wide layouts, including loading, error, empty, and populated states where relevant. Use accessible names for icon controls and indicate the selected filter. Keep cancel and destructive confirmation actions visually distinct.
- Use black, neutral grey, or charcoal for dark-mode surfaces, cards, gradients, and control backgrounds. Green belongs in foreground accents and chart marks.
- Keep interface copy short. Let headings, control labels, and visual states carry the message. Include setup instructions where the user needs them.
- Use production screenshots to identify the feature. Check the actual build or deployed revision before reporting verification. Use fixtures or test accounts to validate write paths and confirmations without changing real user records.
- For UI changes, share a local HTML screenshot gallery in the final reply. Capture each affected screen and key state from the new build on desktop and phone in both themes where supported. Group by screen with changed views first and clickable full-size images. Label older references, use safe fixture data, and keep generated previews outside Git.

## Verify the result

- From `Frontend/`, run `npm test` and `npm run typecheck`. For routing, component, or web bundle changes, also run `npm run build:web`. Check the backend mode used by the build when behavior differs between modes.
- For backend changes, inspect `Backend/package.json` and the repository workflows for the relevant checks. Add targeted coverage when an existing suite would miss a regression.
- In the handoff, distinguish what was implemented, tested, and deployed. State any limitations such as sample-data-only visual checks, skipped native checks, or unverified hardware.
- Work and push on `main` in the existing primary checkout. Do not create a separate branch or worktree.
- For a software release, use **Change software version** in `dev.ps1`. Web, native builds, and release workflows use `Frontend/app.json`. A source-only push runs verification without starting a release.
