# Rollio Deployment & Environment Guide

## 1. Vercel Web Deployment (`yadavkumaran/Rollio`)

[`vercel.json`](vercel.json) is preconfigured for Vite SPA routing, immutable asset caching, and PWA compatibility.

### Initial One-Click Import on Vercel

1. Open https://vercel.com/new and log in with GitHub.
2. Import **yadavkumaran/Rollio**.
3. Confirm settings:
   - **Framework Preset**: Vite
   - **Root Directory**: `.` (repository root)
   - **Install Command**: `npm ci`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
4. Configure **Environment Variables**:
   - `VITE_ENABLE_CLOUD_SYNC` = `false` *(recommended for v1.0.0 until live multi-account Supabase RLS verification is completed)*
   - `VITE_SUPABASE_URL` = *(optional, only when enabling verified cloud sync)*
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = *(optional, publishable/anon key only — NEVER add service-role keys!)*
5. Click **Deploy**. Every subsequent push to `main` redeploys automatically.

### Post-Deployment Checklist

Verify the live Vercel URL for:
- Homepage (`/`) showing **Create attendance**, **Tap Roll Numbers**, and **Quick Formatter**.
- Direct refresh on `/attendance`, `/records`, `/settings`, `/settings/update`, `/download` (no 404 errors).
- Quick Formatter & Tap Roll Numbers offline functionality and WhatsApp formatting/copy.
- Web PWA installability (`manifest.webmanifest`) and non-disruptive update prompt on new deployments.

---

## 2. Supabase Configuration (Optional Cloud Sync — Disabled by Default in v1.0.0)

Rollio works **100% offline locally** without Supabase.

- SQL migrations live under `supabase/migrations/`:
  - `001_initial_schema.sql`
  - `002_rls_and_rpcs.sql`
  - `003_least_privilege_grants_and_hardening.sql`
- **Important Security Gate**: Authenticated live multi-account RLS & sync verification (`scripts/verify-live-supabase.mjs`) requires confirmed synthetic test accounts (`TEST_FACULTY_A_*` / `TEST_FACULTY_B_*`). Until that verification is completed against the live Supabase project, `VITE_ENABLE_CLOUD_SYNC` defaults to `false` so unverified cloud authentication/sync is disabled for ordinary faculty users.
- Never place Supabase service-role keys, database passwords, GitHub PATs, or Android signing secrets inside `VITE_*` variables or `.env.example`.

### Supabase Redirect URLs (When Cloud Auth Is Enabled Later)

Add your Vercel production domain and Capacitor callback URLs under **Supabase → Authentication → URL Configuration**:
- Site URL: `https://<your-vercel-domain>.vercel.app`
- Redirect URLs:
  - `https://<your-vercel-domain>.vercel.app/**`
  - `http://localhost:5173/**`

---

## 3. Caching & PWA Update Behavior

- Hashed JS/CSS under `/assets/*` use `Cache-Control: public, max-age=31536000, immutable`.
- `index.html`, `sw.js`, `registerSW.js`, and `manifest.webmanifest` use `no-cache, no-store, must-revalidate` so browsers detect new Vercel deployments immediately.
- When a new Service Worker installs, `WebUpdateBanner` notifies the user (*"A new version of Rollio is available — Update now / Later"*) without interrupting active attendance marking or clearing IndexedDB records.
