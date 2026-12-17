# LabFlow — Hospital Laboratory Queue & Result PWA

> **About:** LabFlow is a 100% **offline-first**, bilingual (**Arabic RTL / English LTR**) hospital medical laboratory queue, result-entry, clinic hand-off, and 3-shift management Progressive Web App built for **Umdawnban Teaching Hospital Laboratory** (`معمل مستشفى أم ضوابان التعليمي`).
>
> It boots **offline by default** on each device's local **IndexedDB** database (`Dexie.js`)—requiring zero internet, zero backend servers, and zero sign-up to start working—and includes an optional, strictly locked-down **Firebase Authentication + Realtime Database** multi-device sync mode when multiple hospital phones need live sharing.

---

## Core Capabilities

- **Starts Offline-First (Local IndexedDB Database):** Opens directly into offline-ready mode with a pre-seeded 39-test SDG hospital catalog (`tests_catalog`), local orders (`orders`), test results (`order_tests`), settings (`app_meta`), and a durable FIFO sync outbox (`sync_outbox`).
- **Pre-Payment Price Calculator (`حساب السعر`):** Tap tests to compute the exact SDG slip total before payment with zero database writes, plus look-alike guards (`CRP Qual` vs `CRP Quant`, `hCG Qual` vs `Beta-hCG Quant`).
- **Paid Check-In (`تسجيل مدفوع`):** Assigns sequential or custom-starting Lab Numbers (e.g., `#001`, `#1000`, continuous across days or reset daily), checks same-day duplicate receipts, supports an `Exempt / Emergency` toggle, and assigns each order to a **Hospital Clinic / Ward** and optional **Doctor Name**.
- **5 Lab Sections & Wait-All Completion Rule:** Covers `Serology`, `Hematology`, `Chemistry`, `Hormones`, and `Parasitology`. Multi-section orders stay `COLLECTED` until every paid test finishes, then flip automatically to `COMPLETE`.
- **ACON Mission HA-360 CBC Support:** 12-parameter 3-part CBC template (`WBC`, `LYM%`, `MID%`, `GRA%`, `RBC`, `HGB`, `HCT`, `MCV`, `MCH`, `MCHC`, `RDW-CV`, `PLT`) with sex-aware `HIGH`/`LOW` auto-flagging and a built-in **USB / File / Paste HL7 (`OBX`), CSV, and text importer**.
- **Doctor & Clinic Inbox (`العيادات`):** Replaces public waiting-room announcements. The clinic desk sees arrivals (`Result Arrived` / `Call Patient In`) with clinical results hidden; doctors tap **View Results (Doctor)** to inspect results, print compact **A4 / 58mm thermal** cards, copy plain text, and **Mark Seen**.
- **3-Shift Lab Manager Report (`المدير`):** Aggregates completed tests, orders, Paid/Exempt counts, and SDG revenue across configurable **Morning / Evening / Night** shifts and multi-day ranges (`Today`, `Yesterday`, `7d`, `30d`, custom), with 1-tap **Send to Manager (WhatsApp)**, **Copy**, **CSV** (formula-injection safe), and **Print**.

---

## Quick Start (Offline Local Mode)

```bash
npm install
npm run dev      # Start local dev server (boots offline-first on IndexedDB)
npm run build    # TypeScript check + production PWA build -> dist/
```

Open the app in any modern browser or install it as a PWA (**Add to Home Screen**). On first launch, `initDatabase()` automatically seeds the 39 hospital tests into IndexedDB and starts ready to use offline.

---

## Optional Multi-Device Cloud Sync (Firebase)

Cloud sync is **disabled by default** so fresh devices start offline immediately without blocking on a login screen or network timeout. When multi-phone sync is needed:

1. Configure your Firebase project in `.env` (see [.env.example](.env.example)) or enter the public `VITE_FIREBASE_*` keys inside **Settings → PIN & Lab → Multi-Device Sync** and tap **Save & Verify Config**.
2. Publish [firebase/database.rules.json](firebase/database.rules.json) to Firebase Realtime Database and disable public self-signup in **Firebase Console → Authentication → Settings → User actions**.
3. Staff sign in via the simplified **Tap Station + Single Password** gate ([src/sync/stationAccounts.ts](src/sync/stationAccounts.ts)), locked server-side to separate roles:
   - `/allowed_collection/$labId/$uid: true` — Collection check-in only (create-only `COLLECTED` orders)
   - `/allowed_bench/$labId/$uid: true` — Bench testing only (update existing `order_tests` & order status)
   - `/allowed_doctors/$labId/$uid: true | "<clinicId>"` — Doctor/Clinic Inbox only (clinic-scoped query when string)
   - `/allowed_managers/$labId/$uid: true` — Lab Manager 3-Shift Report only (100% read-only)
   - `/allowed_admin/$labId/$uid: true` — Full access + Catalog prices, shifts, and clinic settings

---

## Tech Stack & Structure

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, `lucide-react`, `vite-plugin-pwa`
- **Offline Database:** Dexie.js (IndexedDB) + `dexie-react-hooks`
- **Optional Sync:** Modular `firebase/app`, `firebase/auth`, `firebase/database` over encrypted WebSockets

```text
lab-queue-pwa/
├── src/
│   ├── db/            # Dexie schema, 39-test catalog seed, HA-360 migration
│   ├── repositories/  # Orders, catalog, and offline-first settings persistence
│   ├── sync/          # LocalOnlySyncAdapter (default) & role-locked FirebaseSyncAdapter
│   ├── utils/         # HA-360 HL7/CSV/text parser, 3-shift reports, CSV/print formatters
│   ├── i18n/          # Arabic (RTL) & English (LTR) translations
│   └── components/    # Collection, Bench, Doctor Inbox, Manager Report, Settings
├── firebase/          # Strict 5-role Firebase Realtime Database rules
├── public/            # PWA icons, CSP _headers, SPA _redirects
├── netlify.toml       # Netlify build & security header configuration
└── .env.example       # Optional public VITE_FIREBASE_* template
```
