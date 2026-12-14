# LabFlow — Umdawnban Teaching Hospital Lab Queue

An offline-first, bilingual (**Arabic RTL / English LTR**) hospital medical laboratory queue and fast-result Progressive Web App (PWA) built with Vite, React, TypeScript, Tailwind CSS, Dexie.js (IndexedDB), and `vite-plugin-pwa`. Designed for busy hospital labs running on staff smartphones with intermittent or zero internet, backed by locked-down **Firebase Authentication + Realtime Database** sync.

- **Live App (تطبيق الويب):** https://lab-queue-pwa.netlify.app
- **Security Audit Report:** [SECURITY_AUDIT.md](SECURITY_AUDIT.md)

---

## Core Features (المميزات الأساسية)

- **Pre-Payment Price Check (`حساب السعر`):** Tap tests to sum the SDG total for the paper slip — zero database writes and no lab number assigned. Includes look-alike contrast badges (`QUAL` vs `QUANT`).
- **Paid Check-In (`تسجيل مدفوع`):** Verifies paid tests matching the cashier receipt (with duplicate-receipt warnings and an `Exempt / Emergency` toggle) and atomically mints daily sequential Lab Numbers (`#001`, `#002`, ...) per local calendar day.
- **5 Lab Sections + 39-Test Seeded Catalog:** `Serology`, `Hematology`, `Chemistry`, `Hormones`, and `Parasitology`, editable on-device with sex-aware reference ranges and multi-field / 1-tap qualitative panels.
- **Wait-All Multi-Section Completion Rule:** One Lab Number spans all paid sections. An order stays `COLLECTED` until every paid test across all sections is saved as `DONE`, then flips automatically to `COMPLETE`.
- **Unified Copy & Print Card (`بطاقة النتيجة الموحدة`):** Bilingual result card with compact **A4** and **58mm thermal** print layouts plus 1-tap plain-text copy.
- **Privacy-Isolated Ready Board (`شاشة الجاهز`):** Full-screen dark display showing **lab numbers only (never patient names)** via an isolated `/labs/$labId/ready_board/$labNumber` node (`{ "status": "READY", "updated_at": "..." }` only) with Arabic `speechSynthesis` voice callouts.
- **Data Minimization Toggle (`تقليل البيانات`):** Optional setting to sync **Lab Number + Age/Sex only**, keeping full patient names and receipt numbers strictly local on the reception device and paper slip.
- **Shift Summary & Formula-Safe Daily Register CSV:** Live KPIs, status/section breakdown, and UTF-8 BOM CSV export hardened against spreadsheet formula injection (`=`, `+`, `-`, `@`).

---

## Install on a Phone (التثبيت على الهاتف)

1. Open **https://lab-queue-pwa.netlify.app** on each reception, bench, or Ready Board device.
2. **Android (Chrome):** Tap the **`⋮`** menu → **Install app** (or **Add to Home screen**).
3. **iPhone / iPad (Safari):** Tap **Share** (`↑`) → **Add to Home Screen**.
4. Launch LabFlow from the Home Screen icon.

---

## Locked-Down Multi-Device Sync & Staff Authorization

LabFlow remains **100% offline-first** on IndexedDB (`Dexie.js`) with a durable `sync_outbox` FIFO queue. Multi-device sync uses **Firebase Authentication (Email/Password Sign-In only — no public Sign-Up)** and a server-enforced **Staff UID Allowlist** in [firebase/database.rules.json](firebase/database.rules.json).

### 1. Admin One-Time Staff Setup (in Firebase Console)
1. In **Firebase Console → Authentication → Users**, click **Add user** to create an email/password account for your lab staff and copy the generated **User UID**.
2. In **Firebase Console → Realtime Database → Data**, add:
   ```json
   {
     "allowed_staff": {
       "default": {
         "<PASTE_STAFF_UID>": true
       }
     }
   }
   ```
   *(Replace `"default"` if your branch uses a custom `VITE_LAB_ID`.)*
3. Because `/allowed_staff` has `".read": false` and `".write": false` in [firebase/database.rules.json](firebase/database.rules.json), no client or stranger can view or modify the allowlist.

### 2. Signing In on Phones
1. Tap the **Staff Login** (`تسجيل دخول`) pill in the top header (or open **Settings → PIN & Lab → Multi-Device Sync**).
2. Enter the admin-created **Staff Email** and **Password** and tap **Sign In to Sync**.
3. Confirm the header pill turns green (**Synced** / `متصل ومتزامن`).
4. **Offline Mode:** When signal drops or Airplane Mode is active, check-ins and results save immediately to IndexedDB and queue in `sync_outbox`, uploading automatically once connectivity returns.

### 3. Data Minimization Option
Under **Settings (`الإعدادات`) → PIN & Lab (`القفل والمعمل`) → Multi-Device Sync**, toggle **Data Minimization: Sync Lab # + Age/Sex Only** ON if you want patient names and receipt numbers to stay exclusively on the reception phone while benches work by `#001` + Age/Sex.

---

## Local 4-Digit Quick Screen Lock (قفل الشاشة السريع)

- **Convenience Only (Not Cloud Security):** The 4-digit PIN is a quick per-phone screen lock for leaving a tablet on the Ready Board or stepping away from the counter. Cloud data security is enforced by **Firebase Staff Login + `/allowed_staff` UID rules**.
- **No Default PIN:** Off by default until set on each phone under **Settings → PIN & Lab**.
- **Same PIN on That Phone:** One 4-digit PIN locks **Collection**, **Bench**, **Settings**, and exiting the **Ready Board** (`Staff View`).

---

## Hospital Name on the Print Card (اسم المستشفى)

- Defaults to **`Umdawnban Teaching Hospital Laboratory`** (EN) / **`معمل مستشفى أم ضوابان التعليمي`** (AR).
- Can be overridden locally per device under **Settings → PIN & Lab → Hospital / Lab Header**.

---

## Developer Setup

```bash
npm install
npm run dev      # Local Vite dev server
npm run build    # TypeScript check + production PWA build -> dist/
```

### Public Build-Time Environment Variables

See [.env.example](.env.example). Only safe public Firebase Web identifiers belong in `VITE_*` variables — **never** place Firebase Admin SDK service-account JSON or private keys in `.env` or Git:

| Variable | Purpose | Default |
|---|---|---|
| `VITE_FIREBASE_API_KEY` | Public Firebase Web API Key (for Auth REST sign-in) | _(empty)_ |
| `VITE_FIREBASE_AUTH_DOMAIN` | Public Firebase Auth domain | _(empty)_ |
| `VITE_FIREBASE_DATABASE_URL` | Firebase Realtime Database HTTPS URL | _(empty)_ |
| `VITE_FIREBASE_PROJECT_ID` | Public Firebase project ID | _(empty)_ |
| `VITE_FIREBASE_APP_ID` | Public Firebase Web App ID | _(empty)_ |
| `VITE_LAB_ID` | Shared lab / branch namespace under `/labs/$labId` | `default` |

---

## Deployment (Netlify)

Configured in [netlify.toml](netlify.toml), [public/_redirects](public/_redirects), and [public/_headers](public/_headers):

- **Build command:** `npm run build`
- **Publish directory:** `dist`
- **Security headers:** Strict `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Referrer-Policy`, and `Permissions-Policy`.

---

## Project Structure

```text
lab-queue-pwa/
├── src/                # React UI, Dexie schema/repositories, Firebase Auth & SyncAdapter
├── firebase/           # Locked-down Firebase Realtime Database rules (/allowed_staff)
├── public/             # PWA icons, _headers (CSP), and _redirects
└── SECURITY_AUDIT.md   # Full security review & live 401 verification proofs
```
