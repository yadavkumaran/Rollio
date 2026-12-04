# Changelog

All notable changes to **Rollio — Attendance, simplified.** will be documented in this file.

## [1.0.2] — 2026-12-04

### Fixed
- **Broader Register Format Extraction & Migration (`rollNumbers.ts`, `importer.ts`, `repository.ts`)**: Added support for 6+ digit college-code prefixes (`711725AM012`), degree prefixes (`U25AM012`), separator formats (`25-AM-012`, `25.AM.L01`), dept-first formats (`AM25012`, `AM25L01`), and long fixed-width purely-numeric university register lists (`717725243001..717725243065`).
- **Spacious Non-Congested Attendance Grid (`AttendancePage.tsx`, `RollNumberTile.tsx`)**: Adjusted responsive column density (`5` columns on phones, `3` when showing student names) with larger padding/gaps and adaptive font scaling.
- **Rate-Limit-Free Software Update Checking (`AppUpdatePlugin.java`, `updateService.ts`)**: Queries GitHub Release CDN `update.json` directly on Android without consuming `api.github.com` 60/hr quota, plus adds `If-None-Match` ETag support and `raw.githubusercontent.com` CDN fallback when the REST API rate limits.

## [1.0.1] — 2026-12-03

### Fixed
- **Register-to-Roll Number Extraction (`src/domain/rollNumbers.ts`)**: Added centralized extraction (`25AM001` → `1`, `25AM012` → `12`, `25AML01` → `L01`), preserving full `registerNumber` while storing short `rollNumber`.
- **Excel / CSV Import (`src/domain/importer.ts`, `StudentImportModal.tsx`)**: Properly maps `Register No` and `Name of the Student`, ignores serial number columns (`S.No`), shows both register and extracted roll numbers in an editable preview, and supports custom register regex patterns.
- **Idempotent Existing Student Migration (`migrateRegisterNumbersToShortRolls`)**: Automatically migrates previously imported classes (preserving student IDs, names, register numbers, history snapshots, and drafts) and flags ambiguous or colliding records for manual review.
- **Multi-Format Search, Bulk & Manual Entry**: Resolves short rolls, full register numbers, lateral-entry rolls, and student names to the same student without duplicates, displays `Roll Number` and `Register Number` in long-press details, and uses short roll numbers in WhatsApp reports.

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
