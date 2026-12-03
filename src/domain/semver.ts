export interface SemverTuple {
  major: number;
  minor: number;
  patch: number;
  normalized: string;
}

const STRICT_SEMVER_RE = /^[vV]?(\d+)\.(\d+)\.(\d+)$/;
const SHA256_HEX_RE = /^[a-fA-F0-9]{64}$/;

/**
 * Parses a strict stable semantic version string (e.g. "1.0.0" or "v1.10.2").
 * Rejects prerelease suffixes, invalid tokens, and partial versions.
 */
export function parseSemver(raw: string): SemverTuple | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = STRICT_SEMVER_RE.exec(trimmed);
  if (!match) return null;

  const major = Number.parseInt(match[1] ?? '', 10);
  const minor = Number.parseInt(match[2] ?? '', 10);
  const patch = Number.parseInt(match[3] ?? '', 10);

  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch) ||
    major < 0 ||
    minor < 0 ||
    patch < 0
  ) {
    return null;
  }

  return {
    major,
    minor,
    patch,
    normalized: `${major}.${minor}.${patch}`,
  };
}

/**
 * Compares two strict semantic versions numerically.
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    throw new Error(`Invalid semantic version comparison: "${a}" vs "${b}"`);
  }
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  return 0;
}

export interface UpdateMetadata {
  version: string;
  versionCode: number;
  applicationId: string;
  apkUrl: string;
  apkSizeBytes: number;
  sha256: string;
  publishedAt: string;
  releaseNotes: string;
  minimumSupportedVersion?: string;
}

export function isApprovedReleaseDownloadUrl(
  rawUrl: string,
  opts?: { githubRepo?: string; allowLocalTestFeed?: boolean },
): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }

  if (
    opts?.allowLocalTestFeed &&
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
  ) {
    return parsed.pathname.toLowerCase().endsWith('.apk');
  }

  if (parsed.protocol !== 'https:') return false;

  const host = parsed.hostname.toLowerCase();
  const repo = opts?.githubRepo ?? 'yadavkumaran/Rollio';
  if (host === 'github.com') {
    return parsed.pathname.startsWith(`/${repo}/releases/download/`);
  }
  if (
    host === 'objects.githubusercontent.com' ||
    host === 'release-assets.githubusercontent.com' ||
    host === 'github-releases.githubusercontent.com'
  ) {
    return true;
  }

  return false;
}

export function validateUpdateMetadata(
  raw: unknown,
  opts?: {
    expectedApplicationId?: string;
    expectedTagVersion?: string;
    githubRepo?: string;
    allowLocalTestFeed?: boolean;
  },
): { valid: true; data: UpdateMetadata } | { valid: false; reason: string } {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, reason: 'Missing update metadata object.' };
  }
  const obj = raw as Record<string, unknown>;

  const parsedVersion = parseSemver(String(obj.version ?? ''));
  if (!parsedVersion) {
    return { valid: false, reason: `Invalid update metadata version: "${String(obj.version ?? '')}".` };
  }

  if (opts?.expectedTagVersion) {
    const tagParsed = parseSemver(opts.expectedTagVersion);
    if (!tagParsed || tagParsed.normalized !== parsedVersion.normalized) {
      return {
        valid: false,
        reason: `Metadata version (${parsedVersion.normalized}) does not match release tag (${opts.expectedTagVersion}).`,
      };
    }
  }

  const versionCode = Number(obj.versionCode);
  if (!Number.isSafeInteger(versionCode) || versionCode <= 0) {
    return { valid: false, reason: 'Invalid Android versionCode in update metadata.' };
  }

  const expectedPkg = opts?.expectedApplicationId ?? 'com.rollio.attendance';
  const applicationId = typeof obj.applicationId === 'string' ? obj.applicationId.trim() : '';
  if (applicationId !== expectedPkg) {
    return {
      valid: false,
      reason: `Package ID mismatch: expected "${expectedPkg}", got "${applicationId || 'none'}".`,
    };
  }

  const apkUrl = typeof obj.apkUrl === 'string' ? obj.apkUrl.trim() : '';
  if (
    !isApprovedReleaseDownloadUrl(apkUrl, {
      githubRepo: opts?.githubRepo,
      allowLocalTestFeed: opts?.allowLocalTestFeed,
    })
  ) {
    return { valid: false, reason: 'APK download URL is missing or not from an approved HTTPS release host.' };
  }

  const apkSizeBytes = Number(obj.apkSizeBytes);
  if (!Number.isFinite(apkSizeBytes) || apkSizeBytes <= 0) {
    return { valid: false, reason: 'Invalid APK size in update metadata.' };
  }

  const sha256 = typeof obj.sha256 === 'string' ? obj.sha256.trim().toLowerCase() : '';
  if (!SHA256_HEX_RE.test(sha256)) {
    return { valid: false, reason: 'Invalid SHA-256 checksum format in update metadata.' };
  }

  const publishedAt =
    typeof obj.publishedAt === 'string' && !Number.isNaN(Date.parse(obj.publishedAt))
      ? obj.publishedAt
      : '';
  if (!publishedAt) {
    return { valid: false, reason: 'Invalid publishedAt timestamp in update metadata.' };
  }

  const releaseNotes = typeof obj.releaseNotes === 'string' ? obj.releaseNotes.trim() : '';
  const minSupRaw =
    typeof obj.minimumSupportedVersion === 'string' ? obj.minimumSupportedVersion.trim() : undefined;
  if (minSupRaw !== undefined && minSupRaw !== '' && !parseSemver(minSupRaw)) {
    return { valid: false, reason: 'Invalid minimumSupportedVersion in update metadata.' };
  }

  return {
    valid: true,
    data: {
      version: parsedVersion.normalized,
      versionCode,
      applicationId,
      apkUrl,
      apkSizeBytes,
      sha256,
      publishedAt,
      releaseNotes,
      minimumSupportedVersion: minSupRaw ? parseSemver(minSupRaw)?.normalized : undefined,
    },
  };
}

export interface UpdateEligibilityInput {
  installedVersion: string;
  installedVersionCode: number;
  installedApplicationId: string;
  platform: 'android' | 'web';
  isDraft: boolean;
  isPrerelease: boolean;
  metadata: UpdateMetadata;
}

export type UpdateEligibilityDecision =
  | { eligible: true; reason: 'newer-available' }
  | { eligible: false; reason: 'draft' | 'prerelease' | 'package-mismatch' | 'same-or-older' | 'older-build-code' };

export function evaluateUpdateEligibility(
  input: UpdateEligibilityInput,
): UpdateEligibilityDecision {
  if (input.isDraft) return { eligible: false, reason: 'draft' };
  if (input.isPrerelease) return { eligible: false, reason: 'prerelease' };
  if (input.metadata.applicationId !== input.installedApplicationId) {
    return { eligible: false, reason: 'package-mismatch' };
  }

  const cmp = compareSemver(input.metadata.version, input.installedVersion);
  if (cmp <= 0) {
    return { eligible: false, reason: 'same-or-older' };
  }

  if (input.platform === 'android' && input.metadata.versionCode <= input.installedVersionCode) {
    return { eligible: false, reason: 'older-build-code' };
  }

  return { eligible: true, reason: 'newer-available' };
}
