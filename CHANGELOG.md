# Changelog

All notable changes to **Rollio — Attendance, simplified.** will be documented in this file.

## [1.0.0] — 2026-12-03

### Added
- Formatter-first **Home** screen with immediate access to **Tap Roll Numbers** and **Quick Formatter**.
- Zero-setup **Manual Entry — Quick Formatter** accepting roll-only, roll + name (with Tamil/Unicode support), pasted lists, count-only mode, duplicate/overlap/strength validation, and automatic roster resolution/autocomplete.
- Shared unified attendance state across Tap Roll Numbers and Manual Entry modes with automatic draft persistence.
- WhatsApp-style **Message Preview** supporting College (default), Professional, and Compact formats plus one-tap clipboard copy and sharing.
- Separate **Class Sessions** and personal **Quick Reports** tabs in **Records** so standalone formatted reports never affect verified student percentages.
- **Settings → Software Update** screen with GitHub Releases checking, strict SemVer + Android `versionCode` comparison, real download progress, SHA-256/certificate verification, Android Package Installer integration, and browser fallback.
- Dedicated **`/download`** page on Web resolving the latest GitHub Release APK dynamically.
- **Website PWA Update Prompt** (*"A new version of Rollio is available"*) preserving active drafts and IndexedDB records.
- Signed release Android build workflow, GitHub Actions CI/CD (`.github/workflows/ci.yml`, `release-android.yml`), Vercel SPA/PWA config (`vercel.json`), and centralized version management (`version.json`).

### Security & Storage
- Released in **local-first mode** (`VITE_ENABLE_CLOUD_SYNC=false`) by default while authenticated multi-account Supabase RLS live testing remains pending.
- Local-only IndexedDB (`Dexie.js` schema v2) with JSON backup and restore.
