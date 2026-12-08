# ProjectOS Content Factory — Architecture, Security & Deployment Guide

## 1. Repository Audit Summary

- **Existing Stack Preserved**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + `vite-plugin-pwa` + Firebase JS SDK (`firebase/auth`, `firebase/firestore`, `firebase/storage`) + local Natural Earth & JS PDF tooling.
- **No External Workflow Middleware**: Zero n8n, Make, Zapier, or third-party orchestrators; all scheduling, event-driven triggers, platform adapters, and queue execution live natively inside ProjectOS and `functions/`.
- **Firebase Configuration**: Enterprise Firestore database provisioned (`firebase-applet-config.json`), client queries bounded with `limit(...)`, and security rules strictly validated via `@firebase/eslint-plugin-security-rules`.

---

## 2. Architecture Overview

1. **ProjectOS Client (`src/`)**
   - `src/types/contentFactory.ts` & `src/lib/contentAdapters.ts`: Domain models, official capability matrix, non-destructive variant adaptation, platform validation, idempotency key generation, exponential backoff calculation, and timezone-aware scheduling.
   - `src/lib/automationEngine.ts`: Deterministic, non-eval native rule evaluator supporting 11 triggers and 7 actions with project scoping, cooldowns, and execution caps.
   - `src/lib/contentBackendClient.ts`: Authenticated HTTPS client calling Firebase Cloud Functions with the caller's Firebase ID token (`Authorization: Bearer ...`).
   - `src/views/ContentFactoryView.tsx` + `src/views/content/*`: Modular 8-tab UI (Overview, Library, Editor, Calendar & Queue, Channels, Automation, Analytics, AI & Backend Settings).

2. **Firestore & Storage Data Model (`firebase-blueprint.json`, `firestore.rules`, `firestore.indexes.json`)**
   - Client-accessible collections (`ownerId` isolated + project RBAC where applicable): `contentItems`, `contentItems/{itemId}/revisions`, `contentVariants`, `mediaAssets`, `publishingChannels`, `publishingJobs`, `campaigns`, `automationRules`, `automationExecutions`, `publicationHistory`, `analyticsRecords`, `aiProviderConfigs`.
   - Server-only collections (`allow read, write: if false;` to all clients): `channelSecrets`, `aiProviderSecrets`, `rateLimits`.

3. **Firebase Cloud Functions Backend (`functions/`)**
   - `functions/src/crypto.ts`: AES-256-GCM encryption for OAuth tokens and AI API keys, HMAC-SHA256 OAuth state signing, SSRF URL validation for feeds/endpoints, rate limiting, and Firebase Auth ID token verification (`email_verified === true`).
   - `functions/src/adapters/platforms.ts`: Isolated official API adapters for Facebook Pages, Instagram Professional, YouTube, Telegram Bot API, X, LinkedIn, Pinterest, and explicit manual-only handling for Facebook Groups.
   - `functions/src/scheduler.ts`: Cloud Scheduler queue worker with Firestore transaction atomic job locking, idempotency checks, exponential backoff retries, dead-letter (`FAILED`) handling, recurring schedule generation, and RSS/YouTube feed polling.
   - `functions/src/ai.ts`: Provider-agnostic AI draft helper (`openai`, `anthropic`, `gemini`, `openrouter`, `custom`) using server-side keys.

---

## 3. Deploying Firebase Rules, Indexes, and Cloud Functions

> **Hosting Prerequisite**: Firebase Cloud Functions v2, Cloud Scheduler, and Secret Manager require a Firebase project on the **Blaze (pay-as-you-go)** plan. Static client hosting on GitHub Pages + Firestore Spark/Starter Tier works for Content Library, Editor, Variants, Local/Firestore Queue Tracking, and Manual Publishing workflows without Cloud Functions.

1. **Install Cloud Functions dependencies & compile**:
   ```bash
   cd functions
   npm install
   npm run build
   ```

2. **Configure Firebase Secret Manager secrets**:
   ```bash
   # Required for encrypting OAuth tokens, AI keys, and OAuth state signatures
   firebase functions:secrets:set ENCRYPTION_MASTER_KEY

   # Set secrets only for the platforms you choose to enable:
   firebase functions:secrets:set META_APP_ID
   firebase functions:secrets:set META_APP_SECRET
   firebase functions:secrets:set GOOGLE_OAUTH_CLIENT_ID
   firebase functions:secrets:set GOOGLE_OAUTH_CLIENT_SECRET
   firebase functions:secrets:set X_CLIENT_ID
   firebase functions:secrets:set X_CLIENT_SECRET
   firebase functions:secrets:set LINKEDIN_CLIENT_ID
   firebase functions:secrets:set LINKEDIN_CLIENT_SECRET
   firebase functions:secrets:set PINTEREST_CLIENT_ID
   firebase functions:secrets:set PINTEREST_CLIENT_SECRET
   ```

3. **Optional Functions Runtime Environment Variables (`functions/.env`)**:
   - `FIRESTORE_DATABASE_ID`: Set to your non-default database ID (e.g. `ai-studio-...`) if not using `(default)`.
   - `ALLOWED_APP_ORIGINS`: Comma-separated allowlist of authorized frontend origins (e.g. `https://username.github.io`).

4. **Deploy Firestore rules, indexes, and Cloud Functions**:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes,functions
   ```

5. **Configure Client Endpoint**:
   - Copy the deployed `contentApi` URL into `.env` (`VITE_FUNCTIONS_BASE_URL`) or paste it inside **Content Factory -> AI & Backend**.

---

## 4. Known Limitations & Unsupported Platform Capabilities

- **Facebook Groups (`facebook_group`)**: Meta deprecated official Facebook Groups publishing and reading APIs in April 2024. Facebook Groups are strictly separated from Facebook Pages, never automated or scraped unofficially, and always route to `REQUIRES_MANUAL_ACTION` for copy-paste and manual URL confirmation.
- **Telegram Channels (`telegram`)**: Uses Telegram Bot API (`sendMessage`, `sendPhoto`, `sendVideo`, `sendMediaGroup`). The Bot API does not expose channel view analytics or comment threads, so analytics retrieval is explicitly marked unsupported.
- **Instagram Professional (`instagram`) & Pinterest (`pinterest`)**: Official APIs do not support text-only publishing; variants require at least one attached image or video asset.
- **YouTube (`youtube`)**: Official uploads require a video asset and enforce a 100-character title limit.
- **X (`x`)**: Standard API v2 accounts enforce a 280-character post limit; analytics require elevated API tier access depending on developer plan.
- **LinkedIn (`linkedin`)**: Organization analytics require LinkedIn Community Management API approval.
- **Sandbox Execution Boundary**: Automated unit, security-invariant, rules lint, client build, and Cloud Functions TypeScript compilation tests run locally; live OAuth handshakes, Secret Manager runtime calls, and live third-party API publishing require deploying `functions/` to a Blaze Firebase project with your own platform developer app credentials.
