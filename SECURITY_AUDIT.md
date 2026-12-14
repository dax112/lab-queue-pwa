# LabFlow — Adversarial Security Audit & Hardening Report

**Target Repository:** `/home/nada/project/labflow/lab-queue-pwa` (`https://github.com/dax112/lab-queue-pwa`)  
**Live Deployment:** `https://lab-queue-pwa.netlify.app`  
**Firebase Realtime Database:** `https://project-e4a10fa0-8095-4e06-919-default-rtdb.europe-west1.firebasedatabase.app`  
**Audit Date:** 2026-12-14  
**Standard:** `cdmx-in/security-review` (`security-audit` v1.3.0 BaaS, Secrets, Dependencies, Headers & Frontend Checklist)

> **Important Scope & Compliance Note:** A clean security audit reduces technical attack surface; it is **not** a formal regulatory or HIPAA certification. Binary scanners (`gitleaks`, `trufflehog`, `semgrep`, `trivy`, `osv-scanner`) were not installed on the local Linux host (`not assessed` by external binary scanner); therefore, full git history (`git log -p --all`), tracked files (`git ls-files`), and `dist/` bundles were audited via exhaustive pattern scans plus manual line-by-line code review, dependencies were audited via `npm audit`, and Firebase access control was verified live against the deployed Realtime Database.

---

## Executive Scorecard

| # | Audit Area | Initial Grade (Before Swap) | Current Grade (After Swap) | Plain-English Summary |
|---|---|---|---|---|
| 1 | **Firebase Realtime Database Rules** | **CRITICAL** | **PASS** (Remediated) | Replaced open `.read: true / .write: true` rules with strict Staff UID Allowlist (`/allowed_staff/$labId/$uid === true`) on every path. Verified live with `401 Unauthorized` proofs. |
| 2 | **Unauthenticated Local Sync Relay & Legacy Supabase RLS** | **HIGH** | **PASS** (Removed) | Deleted `supabase/schema.sql` (`USING (true)` policies), `SupabaseRealtimeSyncAdapter`, and `server/local-sync-server.mjs` (unauthenticated `Access-Control-Allow-Origin: *` LAN endpoints). |
| 3 | **Public Self-Signup Escalation (`auth != null` Trap)** | **CRITICAL** (If naive Auth used) | **PASS** | Client code has zero Sign-Up UI and zero `accounts:signUp` calls (`src/sync/firebaseAuth.ts`). Even if an attacker calls Google's public `signUp` REST endpoint directly with the Web API Key, `database.rules.json` blocks their UID with `401 Unauthorized`. |
| 4 | **CSV Spreadsheet Formula Injection** | **MEDIUM** | **PASS** (Remediated) | `escapeCsvCell` in `src/utils/exportAndPrint.ts:75-89` now prefixes any string starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with `'` so Excel/LibreOffice cannot execute formulas hidden in patient names or results. |
| 5 | **Waiting-Room Ready Board PII Isolation** | **MEDIUM** | **PASS** (Remediated) | Ready numbers now sync through `/labs/$labId/ready_board/$labNumber` storing **only** `{ "status": "READY", "updated_at": "..." }` (`"$other": { ".validate": false }`), and `ReadyBoardScreen.tsx:15-22` no longer receives `Order` objects in React props. |
| 6 | **Cloud Data Minimization (Patient Names)** | **MEDIUM** | **PASS** (Added) | Added **Data Minimization** toggle (`src/sync/syncAdapter.ts:624-640`, `src/components/CatalogDrawer.tsx:1244-1260`) to sync only `Lab # + Age/Sex`, keeping patient names & receipt numbers strictly on the reception phone/paper slip. |
| 7 | **Content-Security-Policy (CSP) & HTTP Headers** | **MEDIUM** | **PASS** (Remediated) | Added strict `Content-Security-Policy` (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `connect-src` restricted to Firebase endpoints) and `Cross-Origin-Opener-Policy: same-origin` in `netlify.toml:14-23` and `public/_headers:3-9`. |
| 8 | **Dependency Vulnerabilities (`npm audit`)** | **MEDIUM** | **PASS** (Remediated) | Patched 3 moderate advisories in build-time `glob` (`^14.0.9`) and `minimatch` (`^11.0.13`) via `package.json:29-32`. `npm audit` now reports **`found 0 vulnerabilities`**. |
| 9 | **Secrets in Repo, `dist/` Bundle & Git History** | **PASS** | **PASS** | Zero Supabase `service_role` keys, zero Firebase Admin SDK private keys, and zero personal tokens in working tree, `dist/`, or `git log -p --all`. Hardened `.gitignore:4-10` to block `.env*` (`!.env.example`), `*-firebase-adminsdk-*.json`, `*service-account*.json`, `*.pem`, `*.key`. |
| 10 | **XSS Sinks & Console PII Logging** | **PASS** | **PASS** | Zero `console.log`/`console.*` statements, zero `dangerouslySetInnerHTML`/`innerHTML`/`eval` calls across `src/`, and zero JWTs stored in `localStorage` (`idToken` kept in JS memory only; refresh session in tab-scoped `sessionStorage`). |

---

## Detailed Findings & Proof of Remediation

### 1. Secrets & Git History Leak Scan — **PASS**

**What was checked (in plain English):**  
We checked every file in the project, the compiled `dist/` folder that gets sent to phones, and every past Git commit (`git log -p --all`) to make sure no master database password, Supabase `service_role` key, Firebase Admin private key, or personal token was ever saved or deleted-but-left-in-history.

**Exact evidence:**
- Tracked credential/env file check (`git -c core.fsmonitor=false ls-files | grep -iE "(\.env|adminsdk|service_account|\.pem|\.key|credentials)"`):
  - Output: `.env.example` only (contains empty variable names, zero real secrets).
- Full Git commit history scan (`git log -p --all` across all commits for `service_role`, `PRIVATE KEY-----`, `firebase-adminsdk`, `sk_live_`, `AKIA...`, `ghp_...`, `nfp_...`):
  - Output: `0` matches.
- Production `dist/` bundle scan:
  - Contains only public Firebase Web identifiers (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_DATABASE_URL`, etc.), which are public project identifiers by Firebase design (access control is enforced server-side by `database.rules.json`). Zero private or admin keys exist in `dist/`.
- Hardened `.gitignore` (`/.gitignore:1-12`):
  ```gitignore
  node_modules
  dist
  dist-ssr
  .env*
  !.env.example
  *.local
  *-firebase-adminsdk-*.json
  *service-account*.json
  *.pem
  *.key
  .netlify
  .DS_Store
  ```
  Verified with `git check-ignore -v`: `.env`, `.env.local`, `.env.production`, `test-firebase-adminsdk-abc.json`, and `service-account.json` are all blocked from Git commits, while `.env.example` stays tracked.

---

### 2. Complete Removal of Supabase & Unauthenticated Endpoints — **PASS**

**What was wrong before:**
- `supabase/schema.sql` had demo Row-Level Security (`USING (true) WITH CHECK (true)`) and `SupabaseRealtimeSyncAdapter` was still compiled into the app.
- `server/local-sync-server.mjs` opened an unauthenticated local HTTP server with `Access-Control-Allow-Origin: *`, meaning any web page opened on the host laptop or any stranger on the same Wi-Fi could read patient test results.

**What we changed:**
- Deleted `supabase/schema.sql` and `server/local-sync-server.mjs`.
- Removed `SupabaseRealtimeSyncAdapter`, `LocalHotspotSyncAdapter`, `VITE_SUPABASE_*`, and `VITE_LOCAL_SYNC_URL` from `src/sync/syncAdapter.ts`, `src/types/lab.ts`, `src/repositories/settingsRepository.ts`, `src/components/CatalogDrawer.tsx`, `src/i18n/translations.ts`, `package.json`, and `.env.example`.
- Verification command:
  ```bash
  grep -rni "supabase" src public index.html package.json .env.example
  ```
  Output: `0` matches.
- Offline-first IndexedDB (`Dexie.js` in `src/db/schema.ts`) and the durable `sync_outbox` FIFO retry queue remain 100% intact.

---

### 3. Firebase Rules & Staff UID Allowlist Audit (`firebase/database.rules.json`) — **PASS**

**Why `auth != null` alone is dangerous (in plain English):**  
Every Firebase web app ships a public Web API Key so browsers know which Firebase project to talk to. If database rules only say *"allow anyone who is logged in (`auth != null`)"*, an attacker can copy that public Web API Key from the browser and ask Google's authentication server to create a brand-new account for themselves—even if your app has no "Sign Up" button!

**How we locked it down (`firebase/database.rules.json:1-69`):**
1. **Default-Deny Everywhere:** Root `/` has `".read": false` and `".write": false`, and unknown keys are blocked with `"$other": { ".validate": false }`.
2. **Locked Staff Allowlist (`/allowed_staff`):**
   - `".read": false` and `".write": false` for **all** clients (even logged-in staff cannot view the list of staff UIDs or add another person). Only the hospital administrator inside the Firebase Console can add or remove a staff member's UID.
3. **Strict `$labId` + UID Check on Every Data Path:**
   - `/labs/$labId/orders`, `/labs/$labId/order_tests`, `/labs/$labId/tests_catalog`, and `/labs/$labId/ready_board` all require:
     ```json
     "auth != null && root.child('allowed_staff').child($labId).child(auth.uid).val() === true"
     ```
   - Zero `".read": true`, zero `".write": true`, and zero `auth != null`-only rules exist anywhere (`grep -E '"\.(read|write)"\s*:\s*true' firebase/database.rules.json` returns 0 matches).
4. **Server-Enforced Ready Board PII Isolation (`/labs/$labId/ready_board/$labNumber`):**
   ```json
   "$labNumber": {
     ".validate": "newData.hasChildren(['status', 'updated_at']) && newData.child('status').val() === 'READY' && newData.child('updated_at').isString() && newData.child('updated_at').val().length <= 40",
     "status": { ".validate": "newData.val() === 'READY'" },
     "updated_at": { ".validate": "newData.isString() && newData.val().length <= 40" },
     "$other": { ".validate": false }
   }
   ```
   Because `"$other": { ".validate": false }` is enforced by Google's servers, Firebase rejects any attempt to store `patient_name`, `test_id`, `result_value`, or any extra field inside `ready_board`.

---

### 4. Frontend, Auth, Privacy & CSV Hardening — **PASS**

- **Sign-In Only (No Public Sign-Up):**
  - `src/sync/firebaseAuth.ts:127-187` only calls `accounts:signInWithPassword`. There is no Sign-Up screen or `accounts:signUp` call anywhere in the app (`src/components/StaffLoginModal.tsx:1-147`, `src/components/CatalogDrawer.tsx:1263-1365`).
  - Short-lived Firebase ID tokens (`idToken`) are held **in JavaScript memory only** (`src/sync/firebaseAuth.ts:28-36`) — never written to `localStorage` or IndexedDB. Refresh state uses tab-scoped `sessionStorage` (`src/sync/firebaseAuth.ts:40-83`) and is wiped immediately on **Sign Out**.
  - The 4-digit PIN (`src/components/PinLockOverlay.tsx`, labeled in `src/i18n/translations.ts:376-378`) is explicitly documented and presented solely as a quick local screen-lock convenience, never as a cloud security boundary.
- **Data Minimization Toggle:**
  - In **Settings → PIN & Lab → Multi-Device Sync** (`src/components/CatalogDrawer.tsx:1244-1260`), enabling **Data Minimization** instructs `FirebaseSyncAdapter.buildOutboundOrderPayload` (`src/sync/syncAdapter.ts:624-640`) to replace `patient_name` with the formatted lab number (e.g. `"#001"`) and omit `receipt_no`, syncing only **Lab Number + Age/Sex** + test workflow state.
  - On inbound sync, `mergeLocalOrder` (`src/sync/syncAdapter.ts:165-177`) preserves the full local `patient_name` and `receipt_no` on the reception device so bench updates never overwrite reception's local record.
- **Ready Board Component Isolation:**
  - `src/components/ReadyBoardScreen.tsx:15-22` and `src/App.tsx:161-183` pass only `ReadyBoardItem[]` (`{ lab_number, status: 'READY', updated_at }`) to the Ready Board screen — `Order` objects containing `patient_name` are never passed into `ReadyBoardScreen`.
- **CSV Formula Injection Prevention (`src/utils/exportAndPrint.ts:75-89`):**
  - Any string cell starting with `=`, `+`, `-`, `@`, `\t`, or `\r` (even with leading spaces/control characters) is prefixed with a single quote `'` before CSV quoting. Verified against `=CMD|' /C calc'!A0`, `  +HYPERLINK(...)`, `-2+3`, `@SUM(A1:A10)`, `\t=1+1`, and UTF-8 Arabic names (`أحمد علي`).
- **Zero Console PII & Zero XSS Sinks:**
  - `grep -rnE "console\.|dangerouslySetInnerHTML|innerHTML|outerHTML|document\.write|eval\(|new Function" src` → `0` matches.
  - Print layout (`src/components/PrintCardModal.tsx`) renders strictly via React JSX auto-escaped text nodes and `@media print` CSS (`window.print()`) — never `document.write` or raw HTML concatenation.
- **Strict Security Headers (`netlify.toml:14-23` & `public/_headers:3-9`):**
  - Enforces `Content-Security-Policy` (`default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'`, restricting `connect-src` exclusively to `'self'` and Firebase Auth/RTDB domains), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- **Dependencies (`npm audit`):**
  - `npm audit` across all 400 packages reports **`found 0 vulnerabilities`**.

---

## 5. Live Attack Proof (Executed Against Production Firebase RTDB)

Both tests below were executed live on **2026-12-14** after publishing `firebase/database.rules.json` to `https://project-e4a10fa0-8095-4e06-919-default-rtdb.europe-west1.firebasedatabase.app`. You can re-run them anytime from your terminal.

### Test 1 — Anonymous Stranger (No Token)

**Command:**
```bash
curl -i -sS "https://project-e4a10fa0-8095-4e06-919-default-rtdb.europe-west1.firebasedatabase.app/labs/default/orders.json"
```

**Observed Live Output:**
```http
HTTP/1.1 401 Unauthorized
Server: nginx
Date: Mon, 14 Dec 2026 21:48:06 GMT
Content-Type: application/json; charset=utf-8
Content-Length: 36
Connection: keep-alive
access-control-allow-origin: *
Cache-Control: no-cache
Strict-Transport-Security: max-age=31556926; includeSubDomains; preload

{
  "error" : "Permission denied"
}
```
*(Anonymous `GET` requests to `/labs/default/ready_board.json` and `/allowed_staff.json` also returned `401`.)*

---

### Test 2 — Unauthorized Logged-In Account (Valid Firebase Auth Token, UID NOT in `/allowed_staff/default`)

This test proves that even if a stranger uses the public Firebase Web API Key to obtain a **real, valid Firebase Auth JWT**, they are still blocked with `401 Unauthorized` because their UID is not inside `/allowed_staff/default/`.

**Reproducible Command (creates a temporary unlisted user, tests read access with its real JWT, and deletes the temporary user immediately):**
```bash
API_KEY="AIzaSyDy75ExgRpzQTkVsX6rWBhjrGOeP9MQz9c"
DB_URL="https://project-e4a10fa0-8095-4e06-919-default-rtdb.europe-west1.firebasedatabase.app"
RAND_HEX=$(head -c 8 /dev/urandom | od -An -tx1 | tr -d ' \n')

# 1. Obtain a real Firebase Auth ID token for an unlisted account
SIGNUP_JSON=$(curl -sS -X POST "https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${API_KEY}" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"unlisted-${RAND_HEX}@example.com\",\"password\":\"TmpPass#${RAND_HEX}!9zQ\",\"returnSecureToken\":true}")

ID_TOKEN=$(node -e "console.log(JSON.parse(process.argv[1]).idToken)" "$SIGNUP_JSON")

# 2. Attempt to read /labs/default/orders.json as this logged-in user -> MUST return 401
curl -i -sS "${DB_URL}/labs/default/orders.json?auth=${ID_TOKEN}"

# 3. Clean up the temporary test user immediately
curl -sS -X POST "https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${API_KEY}" \
  -H "Content-Type: application/json" \
  -d "{\"idToken\":\"${ID_TOKEN}\"}" >/dev/null
```

**Observed Live Output (tested with real Firebase UID `iJAUg7OLpcX70O6CVqQhWlBjG412`, 1028-char JWT):**
```http
HTTP/1.1 401 Unauthorized
Server: nginx
Date: Mon, 14 Dec 2026 21:48:10 GMT
Content-Type: application/json; charset=utf-8
Content-Length: 36
Connection: keep-alive
access-control-allow-origin: *
Cache-Control: no-cache
Strict-Transport-Security: max-age=31556926; includeSubDomains; preload

{
  "error" : "Permission denied"
}
```
*(Authenticated requests with that same valid JWT to `/labs/default/order_tests.json`, `/labs/default/ready_board.json`, and `/allowed_staff.json` also returned `401`, and the temporary account was deleted with `HTTP 200`.)*

---

## 6. How to Authorize Legitimate Hospital Staff (3-Minute Admin Guide)

1. **Create a Staff Account:**
   - Open [Firebase Console → Authentication → Users](https://console.firebase.google.com/project/project-e4a10fa0-8095-4e06-919/authentication/users) and click **Add user**.
   - Enter the staff member's email and a strong password, then copy their **User UID** (or sign in inside LabFlow and tap **Copy UID** in **Settings → PIN & Lab**).
2. **Add Their UID to `/allowed_staff`:**
   - Open [Firebase Console → Realtime Database → Data](https://console.firebase.google.com/project/project-e4a10fa0-8095-4e06-919/database/project-e4a10fa0-8095-4e06-919-default-rtdb/data).
   - Add the path `/allowed_staff/default/<PASTE_STAFF_UID>` with the boolean value `true` (not the text `"true"` — select boolean `true`).
   - *(Optional additional hardening)* In **Authentication → Settings → User actions**, uncheck **Enable create (sign-up)** so strangers cannot even create unused accounts in Firebase Auth.
3. **Sign In on Staff Phones:**
   - On each reception, bench, or Ready Board device, tap **Staff Login** in the top header of LabFlow, enter the staff email and password, and tap **Sign In to Sync**. The header pill will turn green (**Synced**).
