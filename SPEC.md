# LabFlow — Offline-First Bilingual Hospital Lab Queue & Fast-Result PWA

## 1. Overview & Constraints
- **Target Setting:** Busy hospital medical laboratory (50–150 patients/day; peak intake 1 patient every 30–60 seconds).
- **Budget & Infrastructure:** $0 budget; runs on staff Android/iOS smartphones via mobile browser; installable PWA; **100% offline-first** via IndexedDB (`Dexie.js`).
- **Speed Targets:** Paid check-in in **< 10 seconds**; result entry in **< 5 seconds** with large mobile touch targets.
- **Language:** Full **Arabic (`dir="rtl"`) / English (`dir="ltr"`)** toggle from Day 1 with clinical terminology.
- **Extensibility:** Clean repository + `SyncAdapter` architecture using UUID primary keys and `synced: boolean` flags so Milestone 4 (Supabase Realtime multi-phone sync) and future commercial modules (WhatsApp QR-verified PDF delivery, Levey-Jennings/Westgard QC) plug in without rewriting UI screens.

---

## 2. Clinical Workflow (5 Stages)
1. **Stage 1 — Pre-Payment Price Calculator (Zero Persistence):**
   - Staff taps test chips to sum total in **SDG**, writes total on the doctor's paper slip, and taps **Clear**.
   - **No database write and no lab number assigned.**
   - **Look-Alike Guard:** Distinct badges & price contrast for look-alike tests (`CRP Qual — 7,000` vs. `CRP Quant — 30,000`; `hCG Qual — 7,000` vs. `Beta-hCG Quant — 30,000`).
2. **Stage 2 — Paid Check-In (Receipt Verification -> Mint Lab Number):**
   - Staff selects only the **paid** tests matching the cashier receipt, enters short Patient Name (optional Age/Sex), optional Receipt # (with duplicate-today warning), or toggles **Exempt / Emergency (`طوارئ / معفى`)**.
   - Tapping **Assign Number** atomically creates the order and mints the next sequential daily Lab Number (`#001`, `#002`, ...) resetting each local calendar day (`work_date`).
3. **Stage 3 — One Lab Number Across 5 Sections (Wait-All Rule):**
   - One Lab Number covers all paid tests across: `serology`, `hematology`, `chemistry`, `hormones`, `parasitology`.
   - Order stays `COLLECTED` until every paid test across all sections is finished.
4. **Stage 4 — Bench Testing & 1-Tap Result Entry:**
   - Supports `qualitative` (1-tap options), `numeric` (sex-aware reference ranges + auto `NORMAL`/`HIGH`/`LOW`), and `panel` (`panel_mode: "qualitative"` with 1-tap **"All Non-Reactive / All Negative"** shortcut, or `panel_mode: "fields"` compact stacked sub-fields).
   - Saving a result checks all `order_tests` for `order_id`; when `0` remain `PENDING`, order flips automatically to `COMPLETE` with an immediate tech alert.
5. **Stage 5 — Unified Copy/Print Card, Ready Board & Hand-Off:**
   - High-contrast bilingual Copy & Print Card (`@media print` compact A4 / 58mm thermal).
   - **Ready Board:** Full-screen dark display showing huge green **lab numbers only (never patient names)** + optional Arabic `window.speechSynthesis` announcements.
   - **Hand-Off:** Tapping **Delivered** sets `DELIVERED`, clears the Ready Board, and archives the order in the daily register.

---

## 3. Tech Stack
- **UI & Build:** Vite + React 18 + TypeScript + Tailwind CSS + `lucide-react`
- **PWA / Offline:** `vite-plugin-pwa` (Workbox precaching, standalone manifest)
- **Local DB:** `dexie` + `dexie-react-hooks` (IndexedDB single source of truth)
- **Future Sync:** Pluggable `SyncAdapter` interface (`src/sync/syncAdapter.ts`) -> Supabase Realtime in Milestone 4

---

## 4. Data Model (IndexedDB / Future Supabase Parity)

### `tests_catalog`
| Field | Type | Notes |
|---|---|---|
| `id` | `string` (PK) | Stable slug (e.g., `viral_screening`, `crp_qual`) |
| `name_en`, `name_ar` | `string` | Bilingual display names |
| `section` | `SectionId` | `serology \| hematology \| chemistry \| hormones \| parasitology` |
| `price_sdg` | `number` | Editable SDG price |
| `active` | `boolean` | Default `true`; hidden in Collection when `false` |
| `result_type` | `ResultType` | `qualitative \| numeric \| panel` |
| `panel_mode` | `PanelMode?` | `qualitative \| fields` (when `result_type === 'panel'`) |
| `sub_fields` | `string[]?` | Structured sub-field labels for panels |
| `options` | `string[]?` | 1-tap choices for qualitative tests & qualitative panels |
| `ref_min`, `ref_max`, `ref_min_f`, `ref_max_f` | `number \| null?` | Sex-aware reference bounds |
| `unit` | `string?` | Measurement unit |

### `orders`
| Field | Type | Notes |
|---|---|---|
| `id` | `string` (UUID PK) | Generated locally |
| `work_date` | `string` | Local calendar date `YYYY-MM-DD` |
| `lab_number` | `number` | Sequential integer per `work_date` (`#001`, `#002`, ...) |
| `patient_name` | `string` | Required at Paid Check-In |
| `age` | `string?` | Optional |
| `sex` | `'M' \| 'F' \| ''` | Drives sex-aware reference ranges |
| `receipt_no` | `string?` | Checked for same-day duplicates |
| `total_paid` | `number` | `0` when `is_exempt === true` |
| `is_exempt` | `boolean` | Emergency / Exempt override |
| `status` | `OrderStatus` | `COLLECTED \| COMPLETE \| READY \| DELIVERED` |
| `created_at`, `ready_at`, `delivered_at` | `string \| null` | ISO timestamps |
| `synced` | `boolean` | Sync dirty flag for Milestone 4 |

### `order_tests`
| Field | Type | Notes |
|---|---|---|
| `id` | `string` (UUID PK) | Generated locally |
| `order_id` | `string` (FK) | References `orders.id` |
| `test_id` | `string` (FK) | References `tests_catalog.id` |
| `section` | `SectionId` | Denormalized for fast bench section filtering |
| `result_value` | `string` | Scalar string or JSON-serialized `Record<string, string>` for panels |
| `flag` | `ResultFlag` | `NORMAL \| HIGH \| LOW \| REACTIVE \| INVALID \| ''` |
| `status` | `'PENDING' \| 'DONE'` | Drives Wait-All completion trigger |
| `completed_by`, `completed_at` | `string \| null` | Audit metadata |

---

## 5. Folder Structure
```text
labflow/lab-queue-pwa/
├── SPEC.md
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── tailwind.config.js
├── postcss.config.js
├── public/
│   ├── icon.svg
│   └── mask-icon.svg
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── index.css
    ├── types/lab.ts
    ├── db/
    │   ├── schema.ts
    │   ├── seedCatalog.ts
    │   └── initDb.ts
    ├── repositories/
    │   ├── catalogRepository.ts
    │   ├── orderRepository.ts
    │   └── settingsRepository.ts
    ├── sync/syncAdapter.ts
    ├── i18n/
    │   ├── translations.ts
    │   └── LanguageContext.tsx
    ├── utils/
    │   ├── exportAndPrint.ts
    │   ├── format.ts
    │   ├── results.ts
    │   ├── sections.ts
    │   └── speech.ts
    └── components/
        ├── Header.tsx
        ├── BottomNav.tsx
        ├── TestSelector.tsx
        ├── CollectionScreen.tsx
        ├── BenchScreen.tsx
        ├── ResultEntryCard.tsx
        ├── ResultFlagBadge.tsx
        ├── PrintCardModal.tsx
        ├── ReadyBoardScreen.tsx
        ├── PinLockOverlay.tsx
        └── CatalogDrawer.tsx
```

---

## 6. Milestones
- **Milestone 1 (Done):** Project scaffold (Vite + React + TS + Tailwind + PWA + Dexie.js), AR/EN RTL toggle, seeded + editable 39-test `tests_catalog`, Screen 1 (**Price Check** zero-persistence calculator with look-alike badges + **Paid Check-In** minting daily `#001` numbers with duplicate receipt warning & Exempt toggle).
- **Milestone 2 (Done):** Screen 2 (**Bench & Hand-Off**) with 5-section filters + live pending counts, 1-tap `qualitative`, sex-aware `numeric` (auto `NORMAL`/`HIGH`/`LOW`), and `panel` entry (including **"All Non-Reactive / All Negative"** 1-tap shortcut for Viral Screening & Dengue ICT and quick microscopy presets), automatic `0 pending -> COMPLETE` trigger with immediate alert banner, and **Ready to Hand Out** tab (`Put on Ready Board` / `Mark Delivered`).
- **Milestone 3 (Done):** Screen 3 (**Unified Copy & Print Card** with compact A4 & 58mm thermal `@media print` CSS + offline-safe plain-text clipboard copy), Screen 4 (**Ready Board** full-screen dark numbers-only display + Arabic `speechSynthesis` with Web Audio chime fallback), 4-digit Staff PIN lock (protects staff screens & Ready Board exit), Shift Summary KPIs, and UTF-8 BOM Daily Register CSV Export.
- **Milestone 4 (Done):** Supabase PostgreSQL + Realtime schema (`supabase/schema.sql` with `lab_id` scoping, server-side Wait-All completion trigger, `ready_board_numbers` privacy view, and RLS), Dexie v2 durable `sync_outbox`, zero-dependency `SupabaseRealtimeSyncAdapter` (PostgREST FIFO outbox flush, safe monotonic merge, Phoenix v1 Realtime WebSocket with heartbeat & backoff reconnect), live sync status pill in `Header`, and runtime Supabase configuration inside **Settings -> PIN & Lab** (plus `.env.example`).
- **Milestone 4 (Requires explicit go-ahead):** Supabase Realtime multi-phone sync + modular commercial hooks (WhatsApp QR-verified PDF delivery, Levey-Jennings/Westgard QC).
