# LabFlow — Umdawnban Teaching Hospital Lab Queue

An offline-first, bilingual (**Arabic RTL / English LTR**) hospital medical laboratory queue and fast-result Progressive Web App (PWA) built with Vite, React, TypeScript, Tailwind CSS, Dexie.js (IndexedDB), and `vite-plugin-pwa`. Designed for busy hospital labs running on staff smartphones with intermittent or zero internet.

- **Live App (تطبيق الويب):** https://lab-queue-pwa.netlify.app

---

## Core Features (المميزات الأساسية)

- **Pre-Payment Price Check (`حساب السعر`):** Tap tests to sum the SDG total for the paper slip — zero database writes and no lab number assigned. Includes look-alike contrast badges (`QUAL` vs `QUANT`).
- **Paid Check-In (`تسجيل مدفوع`):** Verifies paid tests matching the cashier receipt (with duplicate-receipt warnings and an `Exempt / Emergency` toggle) and atomically mints daily sequential Lab Numbers (`#001`, `#002`, ...) per local calendar day.
- **5 Lab Sections + 39-Test Seeded Catalog:** `Serology`, `Hematology`, `Chemistry`, `Hormones`, and `Parasitology`, editable on-device with sex-aware reference ranges and multi-field / 1-tap qualitative panels.
- **Wait-All Multi-Section Completion Rule:** One Lab Number spans all paid sections. An order stays `COLLECTED` until every paid test across all sections is saved as `DONE`, then flips automatically to `COMPLETE`.
- **Unified Copy & Print Card (`بطاقة النتيجة الموحدة`):** Bilingual result card with compact **A4** and **58mm thermal** print layouts plus 1-tap plain-text copy.
- **Privacy-Safe Ready Board (`شاشة الجاهز`):** Full-screen dark display showing **lab numbers only (never patient names)** with Arabic `speechSynthesis` voice callouts and a Web Audio chime fallback.
- **Shift Summary & Daily Register CSV:** Live KPIs, status/section breakdown, and UTF-8 BOM CSV export for Excel.
- **4-Digit Staff PIN (`قفل الموظفين`):** Optional per-device lock protecting patient names and results.
- **Multi-Device Sync (`المزامنة بين الأجهزة`):** Offline-first IndexedDB storage backed by a durable `sync_outbox` FIFO queue across **Firebase Realtime Database**, **Local Wi-Fi Hotspot**, or **Supabase**.

---

## Install on a Phone (التثبيت على الهاتف)

1. Open **https://lab-queue-pwa.netlify.app** on each reception, bench, or Ready Board device.
2. **Android (Chrome):** Tap the **`⋮`** menu → **Install app** (or **Add to Home screen**).
3. **iPhone / iPad (Safari):** Tap **Share** (`↑`) → **Add to Home Screen**.
4. Launch LabFlow from the Home Screen icon.

---

## How Phones Connect — Multi-Device Sync (توصيل الهواتف والمزامنة)

### 1. Automatic Cloud Sync (Firebase Realtime Database — Default)
The live Netlify build has Firebase Realtime Database configured at build time (`VITE_FIREBASE_DATABASE_URL` and `VITE_LAB_ID=default`), so every phone that opens the live URL connects automatically without pasting keys:

1. Check the status pill next to **LabFlow** in the top header — it should show **Synced** (`متصل ومتزامن`).
2. Keep **Lab Room / Branch ID** (`معرّف المعمل / الفرع`) set to `default` on every phone (or set the exact same custom ID on all phones in **Settings → PIN & Lab → Multi-Device Sync**).
3. **Offline Resilience:** When a phone loses signal or is in Airplane Mode, new check-ins and results save immediately to IndexedDB and queue in `sync_outbox` (`Offline • N`). Once connectivity returns, queued changes upload automatically.

### 2. Fallback: Zero-Internet Local Wi-Fi Hotspot Sync
If hospital internet is completely down, run the zero-dependency Node.js relay on one laptop connected to a local Wi-Fi hotspot:

```bash
npm run sync-server
```

This starts [server/local-sync-server.mjs](server/local-sync-server.mjs) (default port `8787`), serving both the `/api/sync/*` SSE/JSON relay and the built `dist/` PWA over `http://<laptop-ip>:8787`. Open that `http://` URL directly on bench phones and connect under **Settings → PIN & Lab → Multi-Device Sync → Local Wi-Fi** (browsers block HTTPS pages from calling plain HTTP LAN servers).

### 3. Alternative: Supabase Realtime
Supported via [supabase/schema.sql](supabase/schema.sql) and **Settings → PIN & Lab → Multi-Device Sync → Supabase** (note: `*.supabase.co` may be blocked in Sudan without a VPN or `1.1.1.1` DNS).

---

## Staff PIN (رمز الموظفين — 4 Digits)

- **No Default PIN:** The Staff PIN is **OFF by default** — there is no preset number.
- **Per-Device Setting:** The PIN is stored locally on each phone (`app_meta` in IndexedDB) and is **not synced** between phones. Set it on each phone you want to lock (you can use the same 4 digits across phones if preferred).
- **One PIN for All Staff Screens:** On a given phone, the same single 4-digit PIN locks **Collection** (`الاستقبال`), **Bench** (`المعمل`), **Settings** (`الإعدادات`), and exiting the **Ready Board** (`شاشة الجاهز`). There are no separate PINs per screen.
- **Ready Board Access:** The Ready Board displays lab numbers only (no patient names) and remains visible without a PIN; the PIN is only prompted when tapping **Staff View** (`شاشة الموظفين`) to return to staff screens.
- **Set / Change / Disable:** Open **Settings (`الإعدادات`) → PIN & Lab (`القفل والمعمل`) → 4-Digit Staff PIN Lock**:
  - Enter any 4 digits and tap **Save PIN** (`حفظ الرمز`).
  - To change it, enter a new 4 digits and tap **Save PIN**.
  - To turn it off, tap **Disable PIN** (`إلغاء القفل`).
- **Forgotten PIN:** Clearing browser site data for the app resets the PIN, **but also wipes any unsynced local data on that phone**. Always ensure the header shows **Synced** before clearing site data.

---

## Hospital Name on the Print Card (اسم المستشفى)

- The print/copy result card defaults to **`Umdawnban Teaching Hospital Laboratory`** (EN) / **`معمل مستشفى أم ضوابان التعليمي`** (AR).
- Any phone can optionally override this locally under **Settings (`الإعدادات`) → PIN & Lab (`القفل والمعمل`) → Hospital / Lab Header**. (This override is saved per device and not synced.)

---

## Developer Setup (إعداد المطورين)

```bash
npm install
npm run dev          # Local Vite dev server
npm run build        # TypeScript check + production PWA build -> dist/
npm run sync-server  # Start local Wi-Fi hotspot sync relay + static dist/ server
```

### Environment Variables

See [.env.example](.env.example). All `VITE_*` variables are optional build-time defaults (every provider can also be configured at runtime inside **Settings**):

| Variable | Purpose | Default |
|---|---|---|
| `VITE_FIREBASE_DATABASE_URL` | Firebase Realtime Database HTTPS URL | _(empty)_ |
| `VITE_LAB_ID` | Shared lab / branch namespace across devices | `default` |
| `VITE_LOCAL_SYNC_URL` | Local Wi-Fi hotspot relay URL (e.g. `http://192.168.1.10:8787`) | _(empty)_ |
| `VITE_SUPABASE_URL` | Optional Supabase project URL | _(empty)_ |
| `VITE_SUPABASE_ANON_KEY` | Optional Supabase anon public key | _(empty)_ |

---

## Firebase Realtime Database Setup

1. Create or open a project in the Firebase Console and enable **Build → Realtime Database** (e.g. `europe-west1`).
2. Open the **Rules** tab, paste the contents of [firebase/database.rules.json](firebase/database.rules.json), and click **Publish**.
3. Set `VITE_FIREBASE_DATABASE_URL` (and `VITE_LAB_ID`) in your Netlify environment variables and redeploy.

---

## Deployment (Netlify)

Configured in [netlify.toml](netlify.toml), [public/_redirects](public/_redirects), and [public/_headers](public/_headers):

- **Build command:** `npm run build`
- **Publish directory:** `dist`
- **SPA fallback:** `/* -> /index.html (200)`
- **PWA headers:** `no-cache` on `/sw.js`, `/workbox-*.js`, `/index.html`, and `/manifest.webmanifest`; immutable caching on `/assets/*`.

---

## Project Structure

```text
lab-queue-pwa/
├── src/            # React UI, Dexie schema/repositories, bilingual i18n, SyncAdapter
├── server/         # Zero-dependency Node.js local Wi-Fi hotspot sync relay
├── firebase/       # Firebase Realtime Database security rules & indexes
├── supabase/       # Optional Supabase PostgreSQL + Realtime schema
└── public/         # PWA icons, _headers, and _redirects
```
