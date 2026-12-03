# Rollio Release & Android Signing Guide

Rollio uses **single-source version management** via [`version.json`](version.json) and automated **GitHub Actions** publishing to **GitHub Releases**.

---

## 1. Centralized Version Architecture

`version.json` is the canonical source of truth for:
- `version` (SemVer `MAJOR.MINOR.PATCH`, e.g., `1.0.0`)
- `versionCode` (monotonically increasing integer for Android)
- `applicationId` (`com.rollio.attendance`)

Running `npm run version:bump -- <patch|minor|major|x.y.z>` atomically updates:
1. `version.json` (`version` & `versionCode + 1`)
2. `package.json` & `package-lock.json`
3. `android/app/build.gradle` (reads `version.json` dynamically during Gradle execution)

On Android devices, `@capacitor/app` `App.getInfo()` queries Android `PackageManager` at runtime so **Settings → About** and **Settings → Software Update** always show the true installed `versionName` and `versionCode`.

---

## 2. Android Release Signing Configuration

> **CRITICAL:** Always keep the exact same release keystore (`android/rollio-release.jks`) across all updates. Never commit `.jks`, `.keystore`, `keystore.properties`, or signing passwords to Git.

### Local Signing Setup

1. Copy the template:
   ```bash
   cp android/keystore.properties.example android/keystore.properties
   ```
2. If generating a new keystore on a fresh machine (do **NOT** overwrite an existing production key!):
   ```bash
   keytool -genkeypair -v -keystore android/rollio-release.jks -storetype PKCS12 \
     -alias rollio -keyalg RSA -keysize 2048 -validity 10000
   ```
3. Fill `android/keystore.properties` with your store/key passwords (`android/keystore.properties` and `*.jks` are ignored by `.gitignore`).
4. Build and verify locally:
   ```bash
   npm run build:android
   cd android && ./gradlew assembleRelease
   ```
5. Verify APK signature with `apksigner`:
   ```bash
   apksigner verify --print-certs android/app/build/outputs/apk/release/app-release.apk
   ```

### Backing Up the Signing Key Safely

- Store an encrypted copy of `rollio-release.jks`, its alias (`rollio`), SHA-256 fingerprint, and passwords in an encrypted password manager or offline encrypted backup drive.
- Never paste keystore contents or passwords into source code, issues, chat, or `.env` files.

---

## 3. GitHub Actions CI/CD Secrets Setup

To allow `.github/workflows/release-android.yml` to build and sign APKs automatically on release tags, configure these four **Repository Secrets** under **GitHub → Settings → Secrets and variables → Actions**:

| Secret Name | Value |
|---|---|
| `ROLLIO_KEYSTORE_BASE64` | Base64-encoded contents of `android/rollio-release.jks` (no line breaks) |
| `ROLLIO_KEYSTORE_PASSWORD` | Keystore password |
| `ROLLIO_KEY_ALIAS` | Key alias (`rollio`) |
| `ROLLIO_KEY_PASSWORD` | Key password |

Helper command (PowerShell) to encode the keystore for copying to GitHub Secrets (avoid keeping clipboard history long-term):
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("android\rollio-release.jks")) | Set-Clipboard
```

---

## 4. Publishing a Future Update (e.g., 1.0.0 → 1.0.1)

1. Make code changes and run full verification:
   ```bash
   npm run typecheck
   npm test
   npm run build
   npm run test:e2e
   npm run audit:secrets
   ```
2. Bump version & increment Android `versionCode`:
   ```bash
   npm run version:bump -- patch
   ```
3. Update `CHANGELOG.md` and `npm run release:prepare`.
4. Commit and push to `main`:
   ```bash
   git add .
   git commit -m "release: v1.0.1"
   git push origin main
   ```
5. Create and push the matching release tag:
   ```bash
   git tag -a v1.0.1 -m "Rollio v1.0.1"
   git push origin v1.0.1
   ```
6. **What happens automatically**:
   - **GitHub Actions** (`release-android.yml`) runs verification, builds signed `Rollio-v1.0.1.apk`, verifies signing certs & `versionCode`, generates `update.json` and `SHA256SUMS.txt` from the real APK binary, and publishes the GitHub Release.
   - **Vercel** automatically rebuilds and deploys the updated website from `main`, and installed Web/PWA users see *"A new version of Rollio is available."*
   - **Installed Android apps** detect the new `update.json` asset from `https://api.github.com/repos/yadavkumaran/Rollio/releases/latest`, download over HTTPS, verify SHA-256 + package ID + `versionCode` + certificate fingerprint, and open Android's Package Installer while preserving all IndexedDB attendance records and drafts.

---

## 5. Notice Regarding Pre-Release Debug APKs

If an older exploratory **debug** APK (signed with Android's default debug key) was previously installed on a device, Android will reject an in-place update to the **release-signed** APK due to certificate mismatch.
- Export records first via **Settings → Account & Data → Backup** (`.json`), uninstall the old debug build, install `Rollio-v1.0.0.apk`, and import via **Restore**.
- From `v1.0.0` onward, all releases signed with the same Rollio release key update smoothly in place with zero data loss.
