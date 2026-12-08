# ProjectOS — Self-Hosted Workspace & Command Center

ProjectOS is a static-first, offline-capable PWA for managing projects, tasks, deadlines, treasury wallets, and global contact networks with real-time Firebase sync, client-side PDF export, Natural Earth world contour mapping, and optional Google Workspace integrations (Calendar, Sheets, Drive, Gmail).

## Features

- **Real-Time Multi-Device Sync**: Powered by Cloud Firestore with offline IndexedDB persistence across desktop and mobile.
- **Google Workspace Integration (Client-Side OAuth)**:
  - **Google Calendar**: Pull upcoming events and push/update task deadlines.
  - **Google Sheets**: Export and sync task & project spreadsheets.
  - **Google Drive**: Save and restore workspace JSON snapshots (`drive.file` scope only).
  - **Gmail**: Send role-scoped project invite links after explicit confirmation.
- **Network & Locations Atlas**: Interactive Natural Earth world contour map and project relationship graph, 177-country auto-fill + browser GPS detection, and instant **Phone / WhatsApp / Telegram** actions.
- **PDF Dossiers & Statements**: Client-side PDF export for portfolio summaries, project dossiers, and treasury statements.
- **Native Content Factory**: Multi-platform content library, non-destructive platform variants, drag-and-drop publishing calendar, idempotent queue, native automation rules, and isolated official API adapters (see `CONTENT_FACTORY_ARCHITECTURE.md`).
- **Zero-Trust Security**: Strict Firestore security rules (`firestore.rules`) enforcing verified email authentication, owner isolation, schema validation, and role-scoped collaborator access.
- **PWA & Offline Mode**: Installable on iOS, Android, and desktop with quick-access home screen shortcuts.

---

## Deploying Your Own Instance (GitHub Pages / Static Hosting)

Every cloned or forked instance starts with an **empty, private workspace**—no third-party projects are forced into your database.

### 1. Create Your Firebase Project
1. Go to [console.firebase.google.com](https://console.firebase.google.com) and create a project.
2. Enable **Authentication -> Sign-in method -> Google**.
3. Under **Authentication -> Settings -> Authorized domains**, add your hosting domain (e.g., `<your-username>.github.io`).
4. Create a **Cloud Firestore** database and deploy the rules from `firestore.rules`:
   ```bash
   firebase deploy --only firestore:rules
   ```

### 2. Configure Credentials
Choose **any one** of these three options:
- **Option A — Repository Variables (Recommended for GitHub Actions)**:
  In your GitHub repository go to **Settings -> Secrets and variables -> Actions -> Variables** and set:
  - `VITE_FIREBASE_API_KEY`
  - `VITE_FIREBASE_AUTH_DOMAIN`
  - `VITE_FIREBASE_PROJECT_ID`
  - `VITE_FIREBASE_STORAGE_BUCKET`
  - `VITE_FIREBASE_MESSAGING_SENDER_ID`
  - `VITE_FIREBASE_APP_ID`
  - `VITE_FIREBASE_DATABASE_ID` (leave blank for `(default)`)
- **Option B — Config File**:
  Copy `firebase-applet-config.example.json` to `firebase-applet-config.json` and fill in your Firebase web app credentials.
- **Option C — In-App Wizard**:
  Open **Settings -> Self-Hosting & Quick Setup (JSON + .env)** inside the app to apply a runtime config override directly in your browser.

### 3. Deploy to GitHub Pages
1. Push your repository to `main`.
2. In GitHub **Settings -> Pages**, set **Source** to **GitHub Actions**.
3. The included workflow (`.github/workflows/deploy.yml`) automatically typechecks, lints `firestore.rules`, builds `dist/`, and publishes to `https://<your-username>.github.io/<repo>/`.

### 4. Optional Google Workspace OAuth Setup
If you want Calendar, Sheets, Drive backups, or Gmail invite delivery:
1. Enable those APIs in your Google Cloud project.
2. Configure the OAuth Consent Screen and add your deployment origin (`https://<your-username>.github.io` or `http://localhost:3000`) to **Authorized JavaScript origins** on your Web OAuth Client.
3. OAuth access tokens are kept strictly in browser memory (never persisted to `localStorage` or external servers), and every external mutation asks for explicit confirmation first.

---

## Local Development

```bash
npm install
npm run dev
```

Verify types, security rules, and production build locally:

```bash
npm run lint
npx eslint firestore.rules
npm run build
```
