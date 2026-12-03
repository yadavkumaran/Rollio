# Rollio Supabase Setup

Rollio works completely offline in local-only mode without any Supabase setup. To enable optional cloud storage and cross-device synchronization:

## 1. Create a Supabase Project
1. Create a project at [supabase.com](https://supabase.com).
2. Enable **Email/Password** authentication in **Authentication → Providers**.

## 2. Apply SQL Migrations
Run all migrations in order via the **Supabase SQL Editor** or Supabase CLI (`supabase db push`):

1. e/migrations/001_initial_schema.sql` — Normalized tables, indexes, constraints, `updated_at` triggers, and summary view.
2. `supabase/migrations/002_rls_and_rpcs.sql` — Row Level Security policies on all tables, auto-profile trigger, and initial transactional RPC.
3. `supabase/migrations/003_least_privilege_grants_and_hardening.sql` — Explicit least-privilege `GRANT`s for `authenticated` (required when Automatic API Grants are disabled), `anon`/`PUBLIC` revocations, `attendance_sessions.revision` optimistic concurrency, hardened `SECURITY DEFINER` permissions, and tightened `WITH CHECK` ownership policies.

## 3. Configure Environment Variables
Copy `.env.example` to `.env.local` and add your project credentials:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-or-anon-key
```

> **Note:** Rollio accepts both Supabase's modern `sb_publishable_...` key and the legacy `anon` JWT key under `VITE_SUPABASE_PUBLISHABLE_KEY`. Never place a `service_role` or secret key in frontend environment variables.
