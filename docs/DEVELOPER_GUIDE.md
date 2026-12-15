# Panduan pengembang VokasiFlow AI

Dokumen ini menjelaskan arsitektur aplikasi, pembagian modul frontend dan backend, mekanisme keamanan serta efisiensi kuota Firestore, variabel lingkungan, dan perintah verifikasi lokal bagi tim pengembang.

## Ikhtisar sistem

VokasiFlow AI berjalan di atas React 19, TanStack Router, TanStack Start, dan Nitro v3 dengan Firebase Authentication serta Cloud Firestore (`asia-southeast2`) sebagai backend utama.

```mermaid
flowchart TD
    Browser["Browser (React 19 + TanStack Router & Query)"] -->|"Server Fn RPC / SSR"| Server["TanStack Start + Nitro v3 (Node 24)"]
    Browser -->|"Client Auth"| FAuth["Firebase Authentication"]
    Browser -->|"Dynamic Lazy Chunk"| Leaflet["GoogleMapsView (Leaflet)"]
    Server -->|"Barrel: src/lib/api.functions.ts"| Api["Domain Modules (src/server/api/*)"]
    Api -->|"Dynamic Import Inside Handler"| Ctx["context.server.ts + ttl-cache.server.ts"]
    Ctx --> AdminSDK["Firebase Admin SDK"]
    Ctx --> Firestore["Cloud Firestore"]
    Api -->|"Dynamic Import Inside Handler"| Gemini["src/lib/gemini.ts (@google/genai)"]
    Api -->|"Server Fetch (Process Env)"| GMaps["Google Maps Routes API"]
```

### Tech stack utama

- **Frontend dan routing**: React 19, Vite 8 (`resolve.tsconfigPaths`), Tailwind CSS v4, TanStack Router (`src/routes/`), TanStack Query, Lucide React, Recharts, SheetJS (`xlsx`), dan Leaflet (di-load secara lazy hanya di sisi browser).
- **Server runtime**: TanStack Start + Nitro v3 (`nitro.config.ts`) dengan entry `src/server.ts` yang membubuhkan security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) dan menormalkan SSR error.
- **Database dan autentikasi**: Firebase Authentication (Email/Password + Google Sign-In) dan Cloud Firestore melalui Firebase Admin SDK di server (`src/integrations/firebase/admin.server.ts`).
- **Analitik AI dan peta rute**: `@google/genai` untuk rekomendasi sekolah, pencocokan skill, dan analisis kurikulum, serta Google Maps Routes API (`getGoogleRoutePolylineFn` dan `src/lib/gemini.ts`) dengan fallback koordinat lokal di `src/lib/geo-utils.ts`.

## Struktur direktori

```text
vokasiflow-ai/
├── docs/
│   ├── DEVELOPER_GUIDE.md
│   └── USER_MANUAL.md
├── public/                              # Aset statis (/vokasi.png, /favicon.ico, /og-image.jpg)
├── src/
│   ├── components/
│   │   ├── app/                         # Komponen aplikasi & modal terpisah
│   │   │   ├── shell.tsx                # Layout utama AppShell
│   │   │   ├── navigation.ts            # Konfigurasi menu adminNav & guruNav
│   │   │   ├── ui-primitives.tsx        # Card, Kpi, StatusBadge, EmptyState, Loading
│   │   │   ├── complete-profile-modal.tsx
│   │   │   ├── global-search-modal.tsx
│   │   │   ├── table-pagination.tsx     # Kontrol footer pagination tabel
│   │   │   ├── google-maps-view.tsx     # Komponen peta interaktif Leaflet
│   │   │   ├── company-form-modals.tsx
│   │   │   ├── internship-form-modal.tsx
│   │   │   ├── student-form-modal.tsx
│   │   │   ├── school-form-modal.tsx
│   │   │   ├── user-form-modals.tsx
│   │   │   └── *-import-modal.tsx       # Parser dan preview Excel SheetJS client-side
│   │   └── landing/                     # Komponen landing page publik
│   ├── hooks/
│   │   ├── use-me.ts                    # Query profil pengguna aktif ["me"]
│   │   └── use-pagination.ts            # Hook state pagination tabel
│   ├── integrations/firebase/
│   │   ├── client.ts                    # Inisialisasi Firebase Web SDK
│   │   ├── admin.server.ts              # Singleton Firebase Admin Auth & Firestore
│   │   ├── auth-middleware.ts           # Verifikasi ID token di setiap Server Fn
│   │   ├── auth-attacher.ts             # Penyisipan token Bearer pada request
│   │   ├── firestore-helpers.ts         # Normalisasi timestamp, error, batch write
│   │   └── firestore-ops.server.ts      # Query helper, Custom Claims fast-path, telemetry read
│   ├── lib/
│   │   ├── api.functions.ts             # Barrel re-export untuk seluruh client route
│   │   ├── analytics.ts                 # Regresi time-series forecasting demand
│   │   ├── demo-data.ts                 # Fallback data read-only untuk akun demo
│   │   ├── gemini.ts                    # Integrasi @google/genai dan Routes API
│   │   ├── geo-utils.ts                 # Kamus koordinat kota dan decoder Google polyline
│   │   ├── meta-serializer.ts           # Serialisasi metadata terstruktur
│   │   ├── internship-excel.utils.ts    # Ekspor & template Excel peserta magang
│   │   └── student-excel.utils.ts       # Ekspor & template Excel siswa
│   ├── routes/
│   │   ├── __root.tsx                   # Root HTML, SEO meta, QueryClientProvider
│   │   ├── index.tsx                    # Landing page publik
│   │   ├── auth.tsx                     # Login, registrasi guru, Google Sign-In
│   │   └── _authenticated/              # Route terproteksi (app.admin.* & app.guru.*)
│   └── server/
│       ├── api/                         # Implementasi endpoint domain createServerFn
│       └── cache/ttl-cache.server.ts    # In-memory TTL cache & request coalescing
└── tests/unit/                          # Unit test zero-dependency via node:test
```

## Arsitektur backend dan server functions

Seluruh endpoint backend menggunakan `createServerFn` dari TanStack Start dan diorganisasikan menurut domain bisnis di `src/server/api/`. Client route tetap mengimpor dari [src/lib/api.functions.ts](file:///c:/Users/SANTO/Vibecoding/vokasiflow-ai/src/lib/api.functions.ts) yang berfungsi sebagai barrel re-export.

| Modul                              | Tanggung jawab                                                                                                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/server/api/types.ts`          | Tipe dokumen Firestore (`SchoolDoc`, `StudentDoc`, `CompanyDoc`, `InternshipListItem`, dll.)                                                                       |
| `src/server/api/shared.ts`         | Helper murni client-safe (`isDemoEmail`, `isSuperAdminEmail`, `assertAdminCaller`, `assertSuperAdminCaller`, `findMatchingCompanyId`, `normalizeInternshipStatus`) |
| `src/server/api/context.server.ts` | Konteks server (`getOps`, `invalidateServerCaches`, `hydrateInternshipItems`)                                                                                      |
| `src/server/api/auth-profile.ts`   | `getMe`, `listPublicSchools`, `registerTeacherAccount`, `updateTeacherProfileFn`                                                                                   |
| `src/server/api/dashboard.ts`      | Agregasi metrik `getDashboard` dan `globalSearch`                                                                                                                  |
| `src/server/api/schools.ts`        | CRUD dan bulk operations sekolah mitra                                                                                                                             |
| `src/server/api/students.ts`       | CRUD, bulk import/update/delete, dan manajemen siswa                                                                                                               |
| `src/server/api/companies.ts`      | Perusahaan PKT, cabang, kuota, dan seeding default                                                                                                                 |
| `src/server/api/internships.ts`    | Penempatan magang, `listPendingInternships`, approval, laporan, absensi, dan evaluasi                                                                              |
| `src/server/api/analytics.ts`      | `getSchoolPerformance` dan `getForecast`                                                                                                                           |
| `src/server/api/users.ts`          | Manajemen akun pengguna (`SUPER_ADMIN`)                                                                                                                            |
| `src/server/api/ai-maps.ts`        | Analisis kurikulum AI, rekomendasi sekolah terdekat, matching skill, dan polyline rute                                                                             |

### Aturan isolasi server-only di TanStack Start

1. File yang mendeklarasikan `createServerFn(...)` tidak boleh memakai akhiran `.server.ts`, karena route browser mengimpor RPC stub-nya melalui `src/lib/api.functions.ts`.
2. Modul yang memakai `firebase-admin` atau Node API wajib memakai akhiran `.server.ts` (seperti `src/server/api/context.server.ts` dan `src/server/cache/ttl-cache.server.ts`) dan hanya diimpor secara dinamis di dalam body `.handler(...)`.
3. Modul AI (`src/lib/gemini.ts`) diimpor secara dinamis di dalam handler `src/server/api/ai-maps.ts` sehingga `@google/genai` dan `firebase-admin` tidak pernah masuk ke bundle client (`dist/client/assets/*.js`).

## Struktur frontend dan manajemen state

- **Route guard terautentikasi**: `src/routes/_authenticated/route.tsx` dan `app.index.tsx` mengarahkan pengguna ke workspace `app.admin.*` (`ADMIN` / `SUPER_ADMIN`) atau `app.guru.*` (`GURU`).
- **Shared hooks dan pemisahan UI**:
  - `src/hooks/use-me.ts` mengelola query `["me"]` secara terpusat.
  - `src/hooks/use-pagination.ts` bersama `src/components/app/table-pagination.tsx` membatasi render baris tabel di browser (default 50 baris per halaman dengan opsi 25, 50, dan 100) sementara ekspor Excel dan fitur pilih semua tetap memproses seluruh hasil filter.
  - Modal form dan modal impor Excel dipisahkan ke `src/components/app/` agar komponen route tetap ringkas.
- **Konvensi query key TanStack Query**: gunakan query key yang seragam di semua halaman (`["schools-list"]`, `["companies-list"]`, `["guru-internships"]`, `["admin-internships-pending"]`) agar cache client terpakai ulang antar transisi halaman.

## Keamanan, peran, dan optimasi kuota Firestore

- **Kontrol akses tiga tingkat**:
  - `requireFirebaseAuth` (`src/integrations/firebase/auth-middleware.ts`) memverifikasi Firebase ID token pada setiap Server Fn privat.
  - `assertAdminCaller` mewajibkan peran `ADMIN` atau `SUPER_ADMIN`.
  - `assertSuperAdminCaller` (`src/server/api/shared.ts`) mengizinkan akses manajemen user hanya jika `caller.isSuperAdmin === true`.
  - `assertNotDemo` menolak seluruh mutasi dari akun demo (`admin@example.com`, `guru@example.com`).
- **Efisiensi pembacaan Firestore (Spark Plan)**:
  - **Custom Claims fast-path**: `resolveCallerAccess` di `src/integrations/firebase/firestore-ops.server.ts` membaca `role` dan `schoolId` langsung dari JWT token (`0` Firestore read saat claim sudah tersedia).
  - **Server TTL cache**: `src/server/cache/ttl-cache.server.ts` menyediakan `getOrFetch` (batas `100` entri, _request coalescing_, dan tidak meng-cache promise yang gagal) untuk data referensi `schools:all`, `companies:all`, `companies:enriched`, `dashboard:*`, dan `perf:*`. Seluruh mutasi memanggil `invalidateServerCaches(...)` dengan prefix terkait.
  - **Scoping role Guru dan query terbatas**: `getDashboard` dan `computeSchoolPerformance` memakai query `.where("school_id", "==", caller.schoolId)` untuk pengguna non-admin, sedangkan dashboard admin memanggil `listPendingInternships` (`limit(5)`) agar tidak menarik seluruh koleksi saat memuat ringkasan.

## Peta interaktif dan integrasi AI

- **Client-only lazy map**: `src/routes/_authenticated/app.admin.recommendations.tsx` memuat `src/components/app/google-maps-view.tsx` lewat `React.lazy` dan guard `isClient` sehingga bundle `leaflet` hanya diunduh di browser saat komponen peta dirender dan tidak dieksekusi saat SSR.
- **Keamanan API key peta**: kalkulasi polyline rute dan jarak berjalan di server melalui `getGoogleRoutePolylineFn` (terproteksi `requireFirebaseAuth`) menggunakan `process.env.GOOGLE_MAPS_API_KEY`. Jika API key belum tersedia, fungsi mengembalikan hasil kosong secara aman dan komponen peta memakai fallback koordinat dari `src/lib/geo-utils.ts`.

## Variabel lingkungan

Simpan seluruh kredensial di `.env` (lokal, diabaikan oleh git) dan di Vercel Environment Variables untuk environment `production` dan `preview`:

| Variabel                            | Scope                    | Keterangan                                               |
| ----------------------------------- | ------------------------ | -------------------------------------------------------- |
| `VITE_FIREBASE_API_KEY`             | Client & Build           | Web API key Firebase                                     |
| `VITE_FIREBASE_AUTH_DOMAIN`         | Client & Build           | Auth domain Firebase (misal `<project>.firebaseapp.com`) |
| `VITE_FIREBASE_PROJECT_ID`          | Client & Server fallback | ID project Firebase (`vokasiflow`)                       |
| `VITE_FIREBASE_STORAGE_BUCKET`      | Client & Build           | Bucket Firebase Storage                                  |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Client & Build           | Sender ID Firebase                                       |
| `VITE_FIREBASE_APP_ID`              | Client & Build           | App ID Web Firebase                                      |
| `FIREBASE_PROJECT_ID`               | Server                   | ID project Firebase Admin SDK                            |
| `FIREBASE_CLIENT_EMAIL`             | Server                   | Email service account Firebase Admin                     |
| `FIREBASE_PRIVATE_KEY`              | Server                   | Private key service account Firebase Admin               |
| `FIREBASE_SERVICE_ACCOUNT_JSON`     | Server (opsional)        | Alternatif JSON service account penuh                    |
| `GEMINI_API_KEY`                    | Server                   | API key Google Gemini (`@google/genai`)                  |
| `GOOGLE_MAPS_API_KEY`               | Server                   | API key Google Maps Routes API                           |
| `VITE_USE_FIREBASE_EMULATOR`        | Dev lokal (opsional)     | Set `"true"` untuk memakai Auth/Firestore emulator       |
| `FIRESTORE_EMULATOR_HOST`           | Dev lokal (opsional)     | Alamat emulator Firestore lokal                          |
| `FIREBASE_AUTH_EMULATOR_HOST`       | Dev lokal (opsional)     | Alamat emulator Auth lokal                               |

## Pengembangan lokal dan verifikasi

```powershell
# 1. Instal dependensi
npm install

# 2. Jalankan server pengembangan lokal
npm run dev

# 3. Jalankan unit test (node:test)
npm run test:unit

# 4. Verifikasi type safety dan ESLint seluruh repositori
npx tsc --noEmit
npm run lint

# 5. Build production (Vite client + SSR + Nitro)
npm run build

# 6. Build server Node mandiri dan uji boot dengan flag Node 24/Vercel
$env:NITRO_PRESET = "node-server"
npx nitro build
node --check .output/server/index.mjs
node --no-experimental-require-module .output/server/index.mjs
```

Ringkasan pengukuran performa lintas optimasi tersimpan di [PERF.md](file:///c:/Users/SANTO/Vibecoding/vokasiflow-ai/PERF.md).
