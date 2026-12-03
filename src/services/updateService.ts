import { APP_VERSION_INFO, getInstalledAppIdentity, type InstalledAppIdentity } from '../config/appInfo';
import {
  evaluateUpdateEligibility,
  parseSemver,
  validateUpdateMetadata,
  type UpdateMetadata,
} from '../domain/semver';

export const DEFAULT_AUTO_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;

const STORAGE_KEYS = {
  lastCheckedAt: 'rollio_update_last_checked_at',
  cachedResult: 'rollio_update_cached_result',
  dismissedVersion: 'rollio_update_dismissed_version',
} as const;

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

export interface GitHubReleasePayload {
  tag_name: string;
  name?: string | null;
  body?: string | null;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

export type UpdateCheckStatus =
  | 'up-to-date'
  | 'update-available'
  | 'offline'
  | 'error';

export interface UpdateCheckResult {
  status: UpdateCheckStatus;
  installed: InstalledAppIdentity;
  latest: UpdateMetadata | null;
  releaseTitle: string | null;
  releasePageUrl: string;
  checkedAt: string;
  dismissed: boolean;
  errorMessage: string | null;
  fromCache?: boolean;
}

let inFlightCheck: Promise<UpdateCheckResult> | null = null;

function readStorage(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function getLastCheckedTimestamp(): string | null {
  return readStorage(STORAGE_KEYS.lastCheckedAt);
}

export function getDismissedUpdateVersion(): string | null {
  return readStorage(STORAGE_KEYS.dismissedVersion);
}

export function dismissUpdateVersion(version: string): void {
  writeStorage(STORAGE_KEYS.dismissedVersion, version);
}

export function clearDismissedUpdateVersion(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEYS.dismissedVersion);
  } catch {
    // Ignore
  }
}

export function getCachedUpdateResult(): UpdateCheckResult | null {
  const raw = readStorage(STORAGE_KEYS.cachedResult);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as UpdateCheckResult;
    if (parsed && typeof parsed.status === 'string' && parsed.installed) {
      return { ...parsed, fromCache: true };
    }
  } catch {
    // Ignore malformed cache
  }
  return null;
}

export function shouldRunAutoUpdateCheck(
  nowMs: number = Date.now(),
  intervalMs: number = DEFAULT_AUTO_CHECK_INTERVAL_MS,
): boolean {
  const lastRaw = getLastCheckedTimestamp();
  if (!lastRaw) return true;
  const lastMs = Date.parse(lastRaw);
  if (Number.isNaN(lastMs)) return true;
  return nowMs - lastMs >= intervalMs;
}

async function fetchWithTimeout(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
      signal: controller.signal,
    });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export interface CheckForUpdatesOptions {
  force?: boolean;
  intervalMs?: number;
  apiUrl?: string;
  fetchFn?: typeof fetch;
  installedOverride?: InstalledAppIdentity;
  allowLocalTestFeed?: boolean;
}

/**
 * Checks GitHub Releases API (or custom test feed) with deduplication, timeout,
 * offline short-circuiting, strict semver/versionCode checks, and update.json verification.
 */
export async function checkForAppUpdates(
  options: CheckForUpdatesOptions = {},
): Promise<UpdateCheckResult> {
  if (inFlightCheck) {
    return inFlightCheck;
  }

  const run = async (): Promise<UpdateCheckResult> => {
    const installed = options.installedOverride ?? (await getInstalledAppIdentity());
    const nowIso = new Date().toISOString();
    const isOffline =
      typeof navigator !== 'undefined' && navigator.onLine === false;

    if (isOffline && !options.allowLocalTestFeed) {
      return {
        status: 'offline',
        installed,
        latest: null,
        releaseTitle: null,
        releasePageUrl: APP_VERSION_INFO.githubReleasesPage,
        checkedAt: getLastCheckedTimestamp() ?? nowIso,
        dismissed: false,
        errorMessage: "You're offline. Connect to the internet to check for updates.",
      };
    }

    if (!options.force && !shouldRunAutoUpdateCheck(Date.now(), options.intervalMs)) {
      const cached = getCachedUpdateResult();
      if (cached) {
        const dismissed =
          cached.latest !== null && getDismissedUpdateVersion() === cached.latest.version;
        return { ...cached, installed, dismissed };
      }
    }

    const fetchFn = options.fetchFn ?? globalThis.fetch.bind(globalThis);
    const apiUrl = options.apiUrl ?? APP_VERSION_INFO.githubLatestApiUrl;

    try {
      const res = await fetchWithTimeout(apiUrl, fetchFn);
      if (res.status === 403 || res.status === 429) {
        return {
          status: 'error',
          installed,
          latest: null,
          releaseTitle: null,
          releasePageUrl: APP_VERSION_INFO.githubReleasesPage,
          checkedAt: nowIso,
          dismissed: false,
          errorMessage:
            'GitHub API rate limit reached. Try again later or open GitHub Releases.',
        };
      }
      if (res.status === 404) {
        return {
          status: 'error',
          installed,
          latest: null,
          releaseTitle: null,
          releasePageUrl: APP_VERSION_INFO.githubReleasesPage,
          checkedAt: nowIso,
          dismissed: false,
          errorMessage: 'No published releases found yet on GitHub.',
        };
      }
      if (!res.ok) {
        return {
          status: 'error',
          installed,
          latest: null,
          releaseTitle: null,
          releasePageUrl: APP_VERSION_INFO.githubReleasesPage,
          checkedAt: nowIso,
          dismissed: false,
          errorMessage: `Update check failed (HTTP ${res.status}).`,
        };
      }

      const release = (await res.json()) as GitHubReleasePayload;
      const releasePageUrl = release.html_url || APP_VERSION_INFO.githubReleasesPage;

      if (release.draft) {
        return {
          status: 'up-to-date',
          installed,
          latest: null,
          releaseTitle: release.name ?? null,
          releasePageUrl,
          checkedAt: nowIso,
          dismissed: false,
          errorMessage: null,
        };
      }

      if (release.prerelease) {
        return {
          status: 'up-to-date',
          installed,
          latest: null,
          releaseTitle: release.name ?? null,
          releasePageUrl,
          checkedAt: nowIso,
          dismissed: false,
          errorMessage: null,
        };
      }

      const parsedTag = parseSemver(release.tag_name);
      if (!parsedTag) {
        return {
          status: 'error',
          installed,
          latest: null,
          releaseTitle: release.name ?? null,
          releasePageUrl,
          checkedAt: nowIso,
          dismissed: false,
          errorMessage: 'Latest release has an invalid or unsupported version tag.',
        };
      }

      const assets = Array.isArray(release.assets) ? release.assets : [];
      const metadataAsset = assets.find((a) => a.name === 'update.json');
      if (!metadataAsset?.browser_download_url) {
        return {
          status: 'error',
          installed,
          latest: null,
          releaseTitle: release.name ?? null,
          releasePageUrl,
          checkedAt: nowIso,
          dismissed: false,
          errorMessage: 'Release metadata (update.json) is missing from the GitHub Release.',
        };
      }

      const metaRes = await fetchWithTimeout(metadataAsset.browser_download_url, fetchFn);
      if (!metaRes.ok) {
        return {
          status: 'error',
          installed,
          latest: null,
          releaseTitle: release.name ?? null,
          releasePageUrl,
          checkedAt: nowIso,
          dismissed: false,
          errorMessage: `Unable to load update metadata (HTTP ${metaRes.status}).`,
        };
      }

      const rawMetadata = (await metaRes.json()) as unknown;
      const validated = validateUpdateMetadata(rawMetadata, {
        expectedApplicationId: installed.applicationId,
        expectedTagVersion: parsedTag.normalized,
        githubRepo: APP_VERSION_INFO.githubRepo,
        allowLocalTestFeed: options.allowLocalTestFeed,
      });

      if (!validated.valid) {
        return {
          status: 'error',
          installed,
          latest: null,
          releaseTitle: release.name ?? null,
          releasePageUrl,
          checkedAt: nowIso,
          dismissed: false,
          errorMessage: validated.reason,
        };
      }

      // Ensure matching APK asset exists on the release unless custom local feed points directly
      const hasApkAsset =
        options.allowLocalTestFeed ||
        assets.some((a) => a.name.toLowerCase().endsWith('.apk') && a.size > 0);
      if (!hasApkAsset) {
        return {
          status: 'error',
          installed,
          latest: null,
          releaseTitle: release.name ?? null,
          releasePageUrl,
          checkedAt: nowIso,
          dismissed: false,
          errorMessage: 'Release APK asset is missing from the GitHub Release.',
        };
      }

      const eligibility = evaluateUpdateEligibility({
        installedVersion: installed.version,
        installedVersionCode: installed.versionCode,
        installedApplicationId: installed.applicationId,
        platform: installed.platform,
        isDraft: Boolean(release.draft),
        isPrerelease: Boolean(release.prerelease),
        metadata: validated.data,
      });

      const dismissed =
        eligibility.eligible &&
        getDismissedUpdateVersion() === validated.data.version;

      const result: UpdateCheckResult = {
        status: eligibility.eligible ? 'update-available' : 'up-to-date',
        installed,
        latest: validated.data,
        releaseTitle: release.name ?? `Rollio v${validated.data.version}`,
        releasePageUrl,
        checkedAt: nowIso,
        dismissed,
        errorMessage: null,
      };

      writeStorage(STORAGE_KEYS.lastCheckedAt, nowIso);
      writeStorage(STORAGE_KEYS.cachedResult, JSON.stringify(result));
      return result;
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Update check timed out. Please try again.'
          : "Couldn't check for updates. Try again.";
      return {
        status: 'error',
        installed,
        latest: null,
        releaseTitle: null,
        releasePageUrl: APP_VERSION_INFO.githubReleasesPage,
        checkedAt: nowIso,
        dismissed: false,
        errorMessage: msg,
      };
    }
  };

  inFlightCheck = run().finally(() => {
    inFlightCheck = null;
  });
  return inFlightCheck;
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = bytes / 1024;
  return `${Math.round(kb)} KB`;
}
