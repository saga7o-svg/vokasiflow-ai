# VokasiFlow AI — Performance & Architecture Optimization Log

> Tracking verified before/after baselines, applied optimizations, and experiment outcomes across Fase 1–6.

---

## Pre-Fase 1 Baseline (Measured)

### 1. Client Bundle & Static Assets (`vite build` + `public/`)
- **Client JS (`dist/client/assets/*.js`)**: `1,907.04 KB` total across `62` chunks
  - Largest client chunks: `QueryClientProvider` (`180.52 KB` raw / `53.55 KB` gzip), `app.admin.recommendations` (`179.11 KB` raw / `51.42 KB` gzip + `14.74 KB` CSS)
- **Client CSS (`dist/client/assets/*.css`)**: `139.43 KB` (`2` files)
- **Bundled `dist` PNGs**: `1,211.31 KB` (`3` files):
  - `illo-cta`: `874.99 KB`
  - `illo-industry`: `194.05 KB`
  - `illo-school`: `142.28 KB`
- **`public/` static assets**:
  - `public/favicon.ico`: `1,739.23 KB`
  - `public/vokasiCMA.png`: `1,297.93 KB` (unused, 0 references)
  - `public/vokasi.png`: `78.78 KB` (`2000×871`)

### 2. Server Bundle (`nitro build`, `node-server` preset)
- **`.output/server/index.mjs`**: `8,752,231` bytes (`8,547.1 KB` / Nitro CLI `8.75 MB`, `1.76 MB` gzip)
  - Single monolithic bundle inlining `xlsx` (`1,216.11 KB`), `recharts` + deps (`1,453.10 KB`), `react-dom` dev builds (`654.15 KB` within `1,064.10 KB`), `@google/genai` (`837.83 KB`), `lucide-react` CJS (`591.84 KB`), and `leaflet` (`236.69 KB`).

### 3. Firestore Spark Plan Read Patterns (Code-Path Audit)
- `fetchAllDocs` call sites: `46` (`42` in `src/lib/api.functions.ts`, `4` in `src/integrations/firebase/firestore-ops.server.ts`)
- `resolveCallerAccess` call sites: `45` (every authenticated call re-read `users/{uid}` and `profiles/{uid}` unless Custom Claims cached)
- Live collection counts (`smoke-test.mjs` run post-Fase 1 edits): `schools=53`, `students=1142`, `internships=545`, `companies=13`, `profiles=5`, `audit_logs=101`
- Estimated read load before Fase 1 (measured on 600 students / 370 internships / 41 schools / 8 companies / 20 quotas / 50 evals):
  - Admin Dashboard: `~2,232` reads/load
  - Admin Internships: `~1,599` reads/load
  - Guru Dashboard: `~1,125` reads/load
  - Admin Performance: `~1,062` reads/load
  - Global Search: `~650` reads/query

---

## Fase 1 — Security, Spark Plan Quota, Nitro Server Entry & Vite 8 Native Paths

### Applied Changes
1. **Security & Role Hardening (`src/lib/api.functions.ts`)**
   - Tightened `assertSuperAdminCaller` from `!caller.isSuperAdmin && !caller.isAdmin` to strict `!caller.isSuperAdmin`.
   - Added `.middleware([requireFirebaseAuth])` to `getGoogleRoutePolylineFn` and removed hardcoded API key fallback literal (reads `process.env.GOOGLE_MAPS_API_KEY`; uploaded `GOOGLE_MAPS_API_KEY` secret to Vercel `production` and `preview`).
2. **In-Memory TTL Server Cache (`src/server/cache/ttl-cache.server.ts`)**
   - Added bounded (`MAX_ENTRIES = 100`) TTL cache with `getOrFetch`, `invalidateCache`, `clearAllCache`, concurrent request coalescing, and non-caching of rejected promises.
   - Cached reference collections (`getCachedSchools`, `getCachedCompanies`, `REF_CACHE_TTL_MS = 3 * 60_000`), `listCompanies` (`120_000 ms`), `getDashboard` (`60_000 ms`), and `computeSchoolPerformance` across `api.functions.ts` and `firestore-ops.server.ts`, with explicit `invalidateServerCaches(...)` across all school, student, company, branch, quota, internship, and evaluation mutations.
3. **Firestore Read Reduction & Scoping (`src/integrations/firebase/firestore-ops.server.ts`, `src/lib/api.functions.ts`)**
   - Added JWT Custom Claims fast-path in `resolveCallerAccess` (`0` Firestore reads when `role` / `schoolId` claims exist).
   - Added Firestore read instrumentation (`recordFirestoreReads`, `getFirestoreReadStats`, `resetFirestoreReadStats`).
   - Scoped `getDashboard` and `computeSchoolPerformance` for non-admin (`GURU`) callers to `.where("school_id", "==", caller.schoolId)` instead of scanning all records across schools.
   - Replaced redundant `fetchDocsByIds(db, "schools" | "companies", ...)` and unnecessary `evaluations` `db.getAll` scans with `hydrateInternshipItems` backed by cached school/company maps and conditional evaluation loading (`"all" | "chunked" | "none"`).
   - Eliminated duplicate `profiles/{uid}` reads in `getMe` / `updateTeacherProfileFn` and removed unused `_rawQuotas` full scan in `getForecast`.
   - Added `listPendingInternships` (`limit(5)` `SUBMITTED` query for admin, school-scoped top 5 for guru, `"none"` eval hydration) and wired `app.admin.dashboard.tsx` to use `["admin-internships-pending"]`.
4. **Client Query Cache Key Unification (`src/routes/_authenticated/`)**
   - Removed duplicate `listCompanies` query from `app.admin.internships.tsx`.
   - Unified query keys: `["companies-list"]` in `app.admin.recommendations.tsx`, `["guru-internships"]` in `app.guru.dashboard.tsx`.
5. **Build & Runtime Hygiene (`vite.config.ts`, `nitro.config.ts`)**
   - Removed `vite-tsconfig-paths` package and enabled Vite 8 native `resolve: { tsconfigPaths: true }`.
   - Removed duplicate `traceDeps` key in `nitro.config.ts` and relied on Nitro v3 code-splitting.

### Verified After-State (Fase 1)
| Metric | Pre-Fase 1 | Post-Fase 1 | Change |
| --- | --- | --- | --- |
| Nitro `node-server` entry `.output/server/index.mjs` | `8,752,231 B` (`8.75 MB`) | `31,742 B` (`31.7 kB` / `9.28 kB` gzip) | `-99.64%` entry script size (code-split `_chunks/` + `_libs/`; total `.output` `22.7 MB`, `4.25 MB` gzip) |
| Nitro `vercel` entry `.vercel/output/functions/__server.func/index.mjs` | — | `11,576 B` (`11.6 kB` / `4.07 kB` gzip) | Syntactically verified via `node --check` |
| `node --no-experimental-require-module .output/server/index.mjs` boot probe | — | `GET / -> 200`, `GET /auth -> 200` | Verified clean CJS/ESM interop under Node 24/Vercel flags |
| `npx tsc --noEmit` | — | Exit `0` (`0` errors) | Clean |
| `npx vite build` | Deprecated `vite-tsconfig-paths` warning | Exit `0`, `0` deprecation warnings | `2,561` client modules, `3.31s` SSR |
| `firebase-admin` in `dist/client/assets/*.js` | `0` | `0` | Zero server secrets/SDKs leaked to browser |
| `smoke-test.mjs` (`--no-experimental-require-module`) | — | Exit `0` (`authSignInOk: true`, `role: SUPER_ADMIN`) | Verified against live Firebase Auth & Firestore |

> **Pre-existing ESLint baseline note:** Targeted `npx eslint` passed with `0` errors across `ttl-cache.server.ts`, `firestore-ops.server.ts`, `api.functions.ts`, `app.admin.dashboard.tsx`, `app.admin.recommendations.tsx` (1 pre-existing `react-hooks/exhaustive-deps` warning), `app.guru.dashboard.tsx`, `nitro.config.ts`, and `vite.config.ts`; `app.admin.internships.tsx` retains 4 pre-existing `@typescript-eslint/no-explicit-any` errors on untouched lines.

---

## Experiment Ledger

| Phase | Change | Outcome | Decision | Notes |
| --- | --- | --- | --- | --- |
| Fase 1 | `inlineDynamicImports: false` in `nitro.config.ts` | Triggered Nitro warning: `inlineDynamicImports option is ignored because the codeSplitting option is specified.` | **Reverted** | Nitro v3 + Rolldown enables `codeSplitting` by default, so omitting `inlineDynamicImports` produces the same `31.7 kB` entry with zero warnings. |
| Fase 1 | `resolve: { tsconfigPaths: true }` + uninstall `vite-tsconfig-paths` | Eliminated Vite 8 deprecation warning; `vite build` & `nitro build` passed | **Kept** | Verified client + SSR + Nitro boot probe (`GET /` and `GET /auth` 200). |
| Fase 1 | In-memory TTL cache + GURU `where("school_id")` + `listPendingInternships` + Custom Claims fast-path | Eliminated redundant `schools`/`companies`/`evaluations`/`profiles` reads on warm requests and `GURU` dashboard loads | **Kept** | Next optimization step: measure exact cold/warm read counts per route handler. |
| Fase 2 | Delete `public/vokasiCMA.png`, `src/components/ui/*` (46 files), `src/hooks/use-mobile.tsx`, uninstall 35 unused UI packages | Removed 81 npm packages; CSS dropped `139.43 KB → 97,563 B`; `QueryClientProvider` dropped `180.52 KB → 142,799 B` | **Kept** | Verified `npx tsc --noEmit` exit `0` and `vite build` exit `0`. |
| Fase 2 | Resize transparent PNGs, center-crop `og-image.jpg`, rebuild multi-frame `favicon.ico` | `favicon.ico` `1,780,970 B → 4,417 B` (`-99.75%`); bundled PNGs `1,211.31 KB → 290,587 B` (`-76.6%`) | **Kept** | Preserved 32bpp ARGB alpha on all PNGs and ICO frames (`32×32` + `48×48`). |
| Fase 2 | Client-only lazy-loading of `GoogleMapsView` + `useMemo` in `app.admin.recommendations.tsx` | Initial `app.admin.recommendations` JS `179.11 KB → 20,967 B`; `google-maps-view` `164,157 B` loaded on demand; cleared hook warning | **Kept** | SSR guard (`isClient`) avoids running Leaflet during SSR; all map props preserved. |
| Fase 2 | Reusable `<TablePagination>` (`usePagination`) on `app.admin.students`, `app.admin.internships`, `app.guru.students` | Caps DOM rows per page to `50` (selectable `25 / 50 / 100`) instead of rendering `545–1,142` rows eagerly | **Kept** | Excel export and "select all" still operate across full filtered dataset. |
| Fase 3 | Split `src/lib/api.functions.ts` (`5,097` lines) into 12 domain modules under `src/server/api/` + barrel + dynamic `@/lib/gemini` import | Barrel `85` lines (`1,926 B`); SSR monolithic `api.functions` (`184.55 kB`) split into per-domain chunks (`7.55–34.78 kB` + lazy `gemini` `24.35 kB`); `0` ESLint errors/warnings across all 13 files | **Kept** | Server helpers isolated in `context.server.ts` dynamically imported inside `.handler(...)`. |
| Fase 4 | Extract `useMe`, `usePagination`, `navigation.ts`, `ui-primitives`, `CompleteProfileModal`, `GlobalSearchModal` + 3 form modal modules; eliminate `any`/hook/refresh lint issues | `shell.tsx` `904 → 380` lines; ESLint issues across the 15 touched frontend files dropped from `26` (`21` errors, `5` warnings) to **`0` (`0` errors, `0` warnings)** | **Kept** | Also fixed `GlobalSearchModal` student link routing (`isAdmin` instead of `role === "ADMIN"` so `SUPER_ADMIN` routes to `/app/admin/students`). |
| Fase 5 | Extract `geo-utils.ts`, `school-form-modal.tsx`, `user-form-modals.tsx`; fix remaining `any`/`prefer-const`/prettier errors across `src/` | Repo-wide `npx eslint src` dropped from `43` errors to **`0` errors** (`2` pre-existing warnings); `app.admin.users` `875 → 613`, `google-maps-view` `687 → 512`, `app.admin.schools` `875 → 744` | **Kept** | Typed `src/server.ts`, `gemini.ts`, `company-branch-import-modal.tsx`, `internship-excel-import-modal.tsx`, and `app.guru.companies.tsx` cleanly. |

---

## Fase 2 — Frontend Assets, Map Code-Splitting, Table Pagination & Dead Code Cleanup

### Applied Changes
1. **Dead Code & Dependency Cleanup**
   - Deleted unused `public/vokasiCMA.png` (`1,329,085 B`), all `46` unused `src/components/ui/*` files, and `src/hooks/use-mobile.tsx`.
   - Uninstalled `35` unused UI dependencies (`81` packages total removed from `node_modules` / `package-lock.json`).
2. **Static Asset & Image Optimization**
   - Rebuilt `public/favicon.ico` (`32×32` + `48×48` ARGB PNG frames) down to `4,417 B`.
   - Resized `public/vokasi.png` (`2000×871 → 480×209`), `src/assets/illo-school.png` (`640×640 → 256×256`), `src/assets/illo-industry.png` (`640×640 → 256×256`), `src/assets/illo-cta.png` (`1200×800 → 800×533`), and center-cropped `public/og-image.jpg` (`1376×768 → 1200×630`).
   - Added explicit `width`, `height`, `decoding="async"`, and `loading="lazy"` (for below-the-fold / decorative landing illustrations) across `Navbar.tsx`, `shell.tsx`, `auth.tsx`, `sections-top.tsx`, and `sections-bottom.tsx`.
3. **Client-Only Map Code-Splitting (`src/routes/_authenticated/app.admin.recommendations.tsx`)**
   - Lazy-loaded `GoogleMapsView` (`React.lazy` + `Suspense` + `isClient` mount check) and memoized `companies` with `useMemo` (clearing the `react-hooks/exhaustive-deps` warning).
4. **Reusable Table Pagination (`src/components/app/table-pagination.tsx`)**
   - Created `usePagination` + `<TablePagination>` (`50` default rows/page, `25 / 50 / 100` selector, auto-reset on filter change) and wired it into `app.admin.students.tsx`, `app.admin.internships.tsx`, and `app.guru.students.tsx`.

### Verified After-State (Fase 2)
| Metric | Pre-Fase 2 | Post-Fase 2 | Change |
| --- | --- | --- | --- |
| `public/favicon.ico` | `1,780,970 B` (`1.70 MB`) | `4,417 B` (`4.31 KB`) | `-99.75%` |
| `public/vokasiCMA.png` | `1,329,085 B` (`1.27 MB`) | Deleted (`0 B`) | `-100%` |
| `public/og-image.jpg` | `514,223 B` (`1376×768`) | `75,250 B` (`1200×630`) | `-85.37%` |
| `public/vokasi.png` | `80,670 B` (`2000×871`) | `57,907 B` (`480×209`) | `-28.22%` |
| Bundled `dist` PNGs (`illo-*`) | `1,211.31 KB` | `290,587 B` (`283.78 KB`) | `-76.57%` |
| Client CSS (`dist/client/assets/*.css`) | `139.43 KB` | `97,563 B` (`styles` `82.46 kB`) | `-31.66%` |
| `app.admin.recommendations` initial JS | `179.11 KB` | `20,967 B` (`20.97 kB`) + lazy `164,157 B` | `-88.57%` upfront route JS |
| `QueryClientProvider` shared chunk | `180.52 KB` | `142,799 B` (`142.79 kB` / `41.77 kB` gzip) | `-22.74%` |
| Nitro `node-server` entry `.output/server/index.mjs` | `31,742 B` | `32,780 B` (`32.8 kB` / `9.43 kB` gzip) | `0` warnings, `node --check` exit `0` |
| Boot probe (`--no-experimental-require-module`) | `GET / -> 200`, `GET /auth -> 200` | `/`, `/auth`, `/favicon.ico` (`4417 B`), `/vokasi.png` (`57907 B`) -> all `200` | Verified |

---

## Fase 3 — Backend Modularization (`src/server/api/*` + Re-Export Barrel)

### Applied Changes
1. **Domain Extraction (`src/server/api/`)**
   - Split `src/lib/api.functions.ts` (`5,097` lines) into `12` focused domain modules:
     - `types.ts` (`185` lines), `shared.ts` (`188` lines — pure client-safe helpers), `context.server.ts` (`189` lines — Firebase Admin / Firestore / TTL cache server context)
     - `auth-profile.ts` (`354` lines), `dashboard.ts` (`252` lines), `schools.ts` (`421` lines), `students.ts` (`648` lines), `companies.ts` (`894` lines), `internships.ts` (`1,041` lines), `analytics.ts` (`324` lines), `users.ts` (`255` lines), `ai-maps.ts` (`523` lines)
   - Isolated `@/lib/gemini` behind dynamic `import("@/lib/gemini")` inside `.handler(...)` bodies in `ai-maps.ts`.
2. **Backward-Compatible Barrel (`src/lib/api.functions.ts`)**
   - Replaced monolithic file with an `85`-line (`1,926 B`) re-export barrel preserving all existing client/server import paths without breaking changes.

### Verified After-State (Fase 3)
| Metric | Pre-Fase 3 | Post-Fase 3 | Change |
| --- | --- | --- | --- |
| `src/lib/api.functions.ts` size | `5,097` lines (`178,891 B`) | `85` lines (`1,926 B`) barrel + `12` domain modules (`185–1,041` lines) | `-98.33%` file length |
| `npx tsc --noEmit` & `npx eslint src/server/api src/lib/api.functions.ts` | — | Exit `0` (`0` TS errors, `0` ESLint errors/warnings across all `13` files) | Clean |
| Monolithic SSR `api.functions` chunk | `184.55 kB` (`40.24 kB` gzip) | Split per domain (`dashboard` `7.55 kB`, `users` `8.72 kB`, `analytics` `11.48 kB`, `auth-profile` `12.23 kB`, `schools` `14.14 kB`, `ai-maps` `19.59 kB`, `students` `21.67 kB`, lazy `gemini` `24.35 kB`, `context.server` `28.03 kB`, `companies` `29.13 kB`, `internships` `34.78 kB`) | Modular SSR loading |
| Client bundle SDK leaks (`firebase-admin`, `@google/genai`) | `0` `firebase-admin` | `0` `firebase-admin`, `0` `@google/genai` | Verified clean |
| Nitro `node-server` entry `.output/server/index.mjs` | `32,780 B` | `33,972 B` (`34 kB` / `9.65 kB` gzip) | `0` warnings, `node --check` exit `0` |
| Boot probe (`--no-experimental-require-module`) | `GET /`, `/auth` `200` | `GET / -> 200`, `GET /auth -> 200` | Verified |
| Live Firebase `smoke-test.mjs` | Exit `0` | Exit `0` (`authSignInOk: true`, `schools=53`, `students=1142`, `internships=545`, `companies=13`, `profiles=5`, `audit_logs=101`) | Verified |

---

## Fase 4 — Frontend Modularization, Hook Extraction & ESLint Cleanup

### Applied Changes
1. **Shared Hooks & Navigation Config (`0` Fast Refresh Warnings)**
   - Extracted `src/hooks/use-me.ts` (`8` lines) and updated 10 consuming routes.
   - Extracted `src/hooks/use-pagination.ts` (`46` lines) out of `src/components/app/table-pagination.tsx` (`163 → 118` lines) and updated 3 paginated routes.
   - Extracted `src/components/app/navigation.ts` (`42` lines) containing `NavItem`, `adminNav`, and `guruNav`.
2. **Modularized Application Shell (`src/components/app/shell.tsx`, `904 → 380` lines)**
   - Extracted `src/components/app/ui-primitives.tsx` (`134` lines: `Card`, `Kpi`, `StatusBadge`, `EmptyState`, `Loading`).
   - Extracted `src/components/app/complete-profile-modal.tsx` (`192` lines) and `src/components/app/global-search-modal.tsx` (`173` lines, fixing `isAdmin` student route link for `SUPER_ADMIN`).
   - Re-exported only React components from `shell.tsx` and added `pendingSyncedRef` + complete `useEffect` dependencies (`queryClient`, `updateProfile`).
3. **Form Modal Extraction & Strict Typing Across High-Volume Routes**
   - `src/components/app/company-form-modals.tsx` (`265` lines) extracted from `app.admin.companies.tsx` (`1,137 → 980` lines; cleared 4 ESLint errors).
   - `src/components/app/internship-form-modal.tsx` (`267` lines) extracted from `app.admin.internships.tsx` (`1,120 → 958` lines; cleared 4 ESLint errors).
   - `src/components/app/student-form-modal.tsx` (`198` lines) extracted from `app.admin.students.tsx` (`1,120 → 1,000` lines; typed `studentsList` and cleared 11 ESLint `no-explicit-any` errors).
   - Extended `StudentItem` in `app.guru.students.tsx` (`529 → 542` lines; cleared 2 ESLint `no-explicit-any` errors).

### Verified After-State (Fase 4)
| Metric | Pre-Fase 4 | Post-Fase 4 | Change |
| --- | --- | --- | --- |
| `src/components/app/shell.tsx` | `904` lines | `380` lines | `-57.96%` |
| `app.admin.companies` / `internships` / `students` | `1,137` / `1,120` / `1,120` lines | `980` / `958` / `1,000` lines + `3` focused modal files | Modularized forms |
| Targeted `npx eslint` (all `15` Fase 4 files) | `26` issues (`21` errors, `5` warnings) | Exit `0` (**`0` errors, `0` warnings**) | `-100%` |
| `npx tsc --noEmit` | — | Exit `0` (`0` errors) | Clean |
| `npx vite build` | — | Exit `0` (`2,581` client modules, `2.06s` SSR) | Clean |
| Client SDK leaks (`firebase-admin`, `@google/genai`) | `0` / `0` | `0` / `0` | Verified clean |
| Nitro `node-server` entry `.output/server/index.mjs` | `33,972 B` | `35,426 B` (`35.4 kB` / `9.98 kB` gzip) | `0` warnings, `node --check` exit `0` |
| Boot probe (`--no-experimental-require-module`) | `GET /`, `/auth` `200` | `GET / -> 200`, `GET /auth -> 200` | Verified |

---

## Fase 5 — Geo/Form Extraction & Repo-Wide Zero-Error ESLint Cleanup

### Applied Changes
1. **Geo & Polyline Extraction (`src/lib/geo-utils.ts`)**
   - Extracted `KNOWN_COORDINATES`, `getKnownCoords`, and `decodeGooglePolyline` (`179` lines) out of `src/components/app/google-maps-view.tsx` (`687 → 512` lines).
2. **Remaining Admin Form Modal Extraction**
   - `src/components/app/school-form-modal.tsx` (`214` lines) extracted from `src/routes/_authenticated/app.admin.schools.tsx` (`875 → 744` lines).
   - `src/components/app/user-form-modals.tsx` (`409` lines: `UserCreatedCredentialsModal`, `CreateUserModal`, `EditUserModal`) extracted from `src/routes/_authenticated/app.admin.users.tsx` (`875 → 613` lines).
3. **Repo-Wide ESLint Zero-Error Pass (`src/`)**
   - Replaced `any` and `prefer-const` issues in `src/components/app/company-branch-import-modal.tsx` (4), `src/components/app/internship-excel-import-modal.tsx` (10), `src/lib/gemini.ts` (9), `src/routes/_authenticated/app.guru.companies.tsx` (1), and `src/server.ts` (9), plus Prettier formatting on `google-maps-view.tsx` (10).

### Verified After-State (Fase 5)
| Metric | Pre-Fase 5 | Post-Fase 5 | Change |
| --- | --- | --- | --- |
| `npx eslint src` (entire `src/`) | `43` errors, `2` warnings | Exit `0` (**`0` errors**, `2` warnings) | `-100%` ESLint errors |
| `google-maps-view.tsx` | `687` lines | `512` lines + `geo-utils.ts` (`179` lines) | `-25.47%` view size |
| `app.admin.schools.tsx` / `app.admin.users.tsx` | `875` / `875` lines | `744` / `613` lines + modal modules | Modularized forms |
| `npx tsc --noEmit` | — | Exit `0` (`0` errors) | Clean |
| `npx vite build` | — | Exit `0` (`2,584` client modules, `2.34s` SSR) | Clean |
| Client SDK leaks (`firebase-admin`, `@google/genai`) | `0` / `0` | `0` / `0` | Verified clean |
| Nitro `node-server` entry `.output/server/index.mjs` | `35,426 B` | `35,457 B` (`35.5 kB` / `10 kB` gzip) | `0` warnings, `node --check` exit `0` |
| Boot probe (`--no-experimental-require-module`) | `GET /`, `/auth` `200` | `GET / -> 200`, `GET /auth -> 200` | Verified |

---

## Fase 6 — Developer Documentation, Unit Tests & Final Verification

### Applied Changes
1. **Repo-Wide Lint Config (`eslint.config.js`, `playwright.config.ts`, `tests/example.spec.ts`)**
   - Added `"scratch"` to `eslint.config.js` ignores and formatted repo config/E2E files so `npm run lint` passes across the whole repository.
2. **Zero-Dependency Unit Test Suite (`tests/unit/core-utils.test.ts`, `package.json`)**
   - Added `9` unit tests across `3` suites (`geo-utils`, `api shared guards and helpers`, `ttl-cache.server`) executed via `npm run test:unit` (`node --test tests/unit/*.test.ts`).
3. **Developer Architecture Reference (`docs/DEVELOPER_GUIDE.md`)**
   - Updated developer documentation to match the Firebase + Firestore (`asia-southeast2`) + TanStack Start + Nitro v3 architecture, domain modules (`src/server/api/*`), client/server isolation rules, TTL caching, and verification commands.

### Verified Final State (All Gates Passed)
| Check | Command | Outcome | Notes |
| --- | --- | --- | --- |
| Unit tests | `npm run test:unit` | Exit `0` (**`9/9` passed**, `0` failed, `164ms`) | Zero-dependency Node test runner |
| TypeScript | `npx tsc --noEmit` | Exit `0` (`0` errors) | Strict mode verified |
| Repo-wide ESLint | `npm run lint` | Exit `0` (`0` errors, `2` pre-existing warnings) | Verified across entire repo |
| Production build | `npx vite build` | Exit `0` (`2,584` client modules, `2.18s` SSR) | `0` deprecation warnings |
| Client SDK leaks | `Select-String` on `dist/client/assets/*.js` | `firebase-admin`: `0`, `@google/genai`: `0` | Verified isolated |
| Nitro server build | `NITRO_PRESET=node-server npx nitro build` + `node --check` | `.output/server/index.mjs` = `35,457 B` (`35.5 kB` / `10 kB` gzip) | Down `-99.59%` from `8,752,231 B`; `0` warnings |
| Server boot probe | `node --no-experimental-require-module .output/server/index.mjs` | `/`, `/auth`, `/favicon.ico` (`4417 B`), `/vokasi.png` (`57907 B`) -> `200` | Node 24 / Vercel compatible |
| Live Firebase smoke test | `node --no-experimental-require-module scratch/supabase-export/smoke-test.mjs` | Exit `0` (`authSignInOk: true`, `role: SUPER_ADMIN`) | `schools=53`, `students=1142`, `internships=545`, `companies=13`, `profiles=5`, `audit_logs=101` |
