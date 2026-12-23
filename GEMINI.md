# Ayu - Gemini Context

Read [AGENTS.md](./AGENTS.md) first — it contains the full architecture, deployment workflow, and product context.

## Quick Summary
- **Stack**: React + TypeScript + Tailwind + Dexie (IndexedDB `ayu_database`) bundled via Vite into `dist/` and `bundleHtml.js`, wrapped in an Expo React Native `WebView` (`App.native.js`).
- **Local-First & Queue-First AI**: Meals, workouts, biometrics, and photos stay on-device. Unseen meals/photos queue in `pending_meal_syncs` and process asynchronously via `src/utils/mealQueue.ts` using Cloudflare Workers AI (`src/utils/cloudflareAi.ts`).
- **Native Bridges (`App.native.js`)**: Google Health Connect, `expo-sensors` Pedometer, and `expo-notifications` (`ayu-reminders` channel).

## Deployment Rule
- For JS/UI/asset changes: run `npx tsc --noEmit && npm test && npm run build` and ship OTA via `npm run eas:update:preview` (or `production`). Only run `eas build` when native dependencies or `app.json` native fields change.

## Environment Variables (never commit `.env`)
- See `.env.example` for required keys (Cloudflare Workers AI credentials).
