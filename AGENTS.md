# Ayu Project Rules

## Deployment & Updates (EAS Update First)

- Always prefer `eas update` over `eas build` for any change that OTA updates support.
- Changes supported by `eas update` (do NOT run `eas build` for these):
  - Web app UI, React components, styles, and logic in `src/**` and `index.html`
  - Regenerated WebView bundle (`bundleHtml.js`)
  - React Native JS wrapper (`App.native.js`, `index.js`) and pure-JS dependencies
  - Bundled JS assets
- Required update workflow for JS/UI changes:
  1. Run `npm run build` (rebuilds Vite `dist/` and regenerates `bundleHtml.js`).
  2. Run `npm run eas:update:preview` (or `npm run eas:update:production` when targeting production) automatically without asking for permission.
- Only run `eas build` when native changes require a new binary:
  - Adding, removing, or upgrading native dependencies (including `expo-*` native modules)
  - Changing native `app.json` fields (`permissions`, `icon`, `splash`, `bundleIdentifier`, `android.package`, `plugins`, or `version`/`runtimeVersion`)
- Never trigger `eas build` unless explicitly requested by the user.

## Architecture & Product Context (Migrated from Codex & Antigravity History)

- **Runtime Shell**: React + TypeScript + Tailwind + Dexie (IndexedDB `ayu_database`) bundled via Vite into `dist/` and embedded into `bundleHtml.js`, hosted inside an Expo React Native `WebView` (`App.native.js`).
- **Local-First & Privacy-First**: All user logs (`meal_logs`, `meal_cache`, `pending_meal_syncs`, `workout_templates`, `workout_sessions`, `daily_targets`, `daily_biometrics`, `progress_photos`, `weekly_snapshots`) live on-device with JSON export/import and gzipped weekly snapshots.
- **Nutrition & Async AI Queue**:
  - `meal_cache` provides 0ms deterministic lookup via `normalizeMealPhrase`.
  - Meal photo, nutrition label, and unseen text AI analysis use Cloudflare Workers AI (vision: `@cf/meta/llama-3.2-11b-vision-instruct`, text: `@cf/meta/llama-3.1-8b-instruct-fast`) via `AYU_NATIVE_FETCH` in `App.native.js` (or browser `fetch` fallback).
  - Meal AI is local-queue-first: captures persist immediately to `pending_meal_syncs` and process asynchronously in a sequential background worker (`src/utils/mealQueue.ts`) with rate-limit cooldown, offline deferral, and retry backoff, so UI capture never blocks on network/API latency.
  - All logged/AI-estimated meals remain editable in `EditMealModal` and auto-save to `meal_cache` for future 1-tap logging.
- **Biometrics & Native Bridges (`App.native.js`)**:
  - Google Health Connect (`react-native-health-connect`) syncs Steps, Sleep, Weight, and Resting HR on app resume/manual sync, while `expo-sensors` Pedometer streams step deltas. Manual overrides always take precedence.
  - Local scheduled reminders use `expo-notifications` (`ayu-reminders` Android channel) configured in `SettingsModal`.
- **Workflow Preferences**:
  - Keep changes clean, concise, and verified with `npx tsc --noEmit`, `npm test`, and `npm run build` before shipping OTA updates.
  - Never print or expose credentials from `.env` or device storage.
