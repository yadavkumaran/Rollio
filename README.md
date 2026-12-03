<p align="center">
  <img src="public/brand/rollio-logo-light.svg" alt="Rollio — Attendance, simplified." width="220" />
</p>

# Rollio — Attendance, simplified.

Rollio is a calm, offline-first attendance message formatter and classroom attendance productivity app built for college faculty, available on both **Web / PWA** and **Android**.

**Core workflow:** Tap. Track. Share. — Generate accurate, college-formatted attendance reports for WhatsApp in under 30 seconds.

---

## Features (v1.0.0)

- **Two Primary Attendance Entry Modes (Shared Unified State)**:
  - **Tap Roll Numbers**: Calculator-inspired 5–8 column roll grid (`>= 44×44 px` touch targets) with natural sorting (`01`, `02`, `L01`), Absent / OD modes, undo stack, search, bulk roll entry, student long-press details (`470 ms` + keyboard `I`), and automatic draft recovery.
  - **Manual Entry — Quick Formatter**: Works immediately with **no login**, **no saved class**, and **no internet**. Paste comma-, space-, hyphen-, or newline-separated roll lists (`4, 10, L01`) or roll + name pairs (`4 Sathya sri`, Tamil/Unicode names preserved), or use count-only mode. Auto-resolves names and autocomplete suggestions when linked to a class roster.
- **Professional WhatsApp Message Formatting**: Generates **College Format** (default), **Professional**, and **Compact** templates with physical presence (`Total - Absent - OD`), OD academic credit policy support, and automatic `Nil` handling.
- **Android & Web Sharing**:
  - Android: Direct WhatsApp / WhatsApp Business recipient handoff (`com.whatsapp` / `com.whatsapp.w4b`) with automatic native Android Share Sheet & Clipboard fallback.
  - Web: Web Share API / `wa.me` link with Clipboard copy preserving Unicode names and line breaks.
- **Personal Attendance History & Safety**: Separates roster-linked **Class Sessions** from ad-hoc **Quick Reports**, provides JSON Backup/Restore, Light & Dark themes, and WCAG AA accessibility.
- **In-App Software Updates**:
  - Android APK checks GitHub Releases (`update.json`), verifies SHA-256 checksum, package ID, `versionCode`, and signing certificate before opening Android's Package Installer (preserving all offline data).
  - Web/PWA displays non-intrusive service-worker update notifications without interrupting active attendance sessions.

## Android APK & Downloads

- **GitHub Releases**: https://github.com/yadavkumaran/Rollio/releases
- **In-App Update Feed**: `https://api.github.com/repos/yadavkumaran/Rollio/releases/latest`
- **Package ID**: `com.rollio.attendance` • **Minimum Android**: Android 6.0 (API 23) • **Target SDK**: 35
- **Local-First Release Notice**: v1.0.0 operates in local-first mode on your device (`IndexedDB` via `Dexie.js`). Unverified Supabase cloud authentication/sync is disabled by default pending live multi-account RLS verification.

## Screenshots

Audited mobile and desktop UI captures are stored in [`test-results/ui-audit-p3/`](test-results/ui-audit-p3/) (generated during local E2E and Android emulator verification):

- Home screen (`Tap Roll Numbers` + `Quick Formatter`): `01-home.png`
- Tap Roll Numbers (65-student grid): `02-tap-mode.png`
- Manual Entry Quick Formatter: `03-manual-entry.png`
- Manual Entry with Roster Autocomplete: `04-manual-roster-autocomplete.png`
- Student Long-Press Details Sheet: `05-student-details.png`
- WhatsApp-Style Message Preview: `07-message-preview.png`
- Records (`Class Sessions` & `Quick Reports`): `09-records.png`
- Dark Mode: `10-dark-mode.png`
- Native Android App Captures: `11-android-app.png`, `11-android-tap-grid.png`

## Technology Stack

- **Frontend**: React 19, TypeScript (strict), Vite 8, Tailwind CSS 4, React Router 7, Lucide React
- **Offline Persistence**: Dexie.js + IndexedDB
- **PWA**: `vite-plugin-pwa` (Workbox service worker with prompt updates)
- **Android Native**: Capacitor 7 (`App`, `Clipboard`, `Haptics`, `Keyboard`, `Share`, `SplashScreen`, `StatusBar`, plus custom `WhatsAppShare` & `AppUpdate` plugins)
- **Cloud Schema (Disabled by default in v1.0.0)**: Supabase PostgreSQL + RLS migrations (`supabase/migrations/`)
- **Testing**: Vitest, Testing Library, Playwright, `@axe-core/playwright`

## Local Development

```bash
npm ci
npm run dev
```

## Verification Commands

```bash
npm run typecheck         # Strict TypeScript check
npm test                  # Vitest unit & integration tests (including semver & updater tests)
npm run build             # Production Vite + PWA bundle
npm run test:e2e          # Playwright end-to-end & WCAG AA audit
npm run audit:secrets     # Check tracked/unignored files for secrets or keystore artifacts
npm run release:prepare   # Validate package.json == version.json consistency
```

## Android Release Build & Distribution

See [RELEASE_GUIDE.md](RELEASE_GUIDE.md) for keystore setup, CI/CD secrets, and release tagging, and [DEPLOYMENT.md](DEPLOYMENT.md) for Vercel Web deployment instructions.
