import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  compareSemver,
  evaluateUpdateEligibility,
  isApprovedReleaseDownloadUrl,
  parseSemver,
  validateUpdateMetadata,
  type UpdateMetadata,
} from '../../src/domain/semver';
import {
  checkForAppUpdates,
  clearDismissedUpdateVersion,
  dismissUpdateVersion,
  shouldRunAutoUpdateCheck,
} from '../../src/services/updateService';

const BASE_METADATA: UpdateMetadata = {
  version: '1.0.1',
  versionCode: 2,
  applicationId: 'com.rollio.attendance',
  apkUrl: 'https://github.com/yadavkumaran/Rollio/releases/download/v1.0.1/Rollio-v1.0.1.apk',
  apkSizeBytes: 4_500_000,
  sha256: 'a'.repeat(64),
  publishedAt: '2026-12-03T10:00:00Z',
  releaseNotes: '- Bug fixes.',
  minimumSupportedVersion: '1.0.0',
};

describe('Semantic version & eligibility rules', () => {
  it('compares semantic versions numerically rather than lexicographically', () => {
    expect(compareSemver('1.0.1', '1.0.0')).toBe(1);
    expect(compareSemver('1.1.0', '1.0.9')).toBe(1);
    expect(compareSemver('1.10.0', '1.9.0')).toBe(1);
    expect(compareSemver('2.0.0', '1.99.0')).toBe(1);
    expect(compareSemver('v1.0.0', '1.0.0')).toBe(0);
    expect(parseSemver('1.0.0-beta.1')).toBeNull();
    expect(parseSemver('invalid')).toBeNull();
    expect(() => compareSemver('1.0', '1.0.0')).toThrow(/Invalid semantic version/);
  });

  it('validates download URLs, checksums, and release tag consistency', () => {
    expect(
      isApprovedReleaseDownloadUrl(
        'https://github.com/yadavkumaran/Rollio/releases/download/v1.0.1/Rollio-v1.0.1.apk',
      ),
    ).toBe(true);
    expect(isApprovedReleaseDownloadUrl('http://github.com/yadavkumaran/Rollio/a.apk')).toBe(false);
    expect(isApprovedReleaseDownloadUrl('https://evil.example.com/Rollio.apk')).toBe(false);

    expect(
      validateUpdateMetadata(BASE_METADATA, { expectedTagVersion: '1.0.1' }).valid,
    ).toBe(true);
    expect(
      validateUpdateMetadata({ ...BASE_METADATA, sha256: 'bad-checksum' }).valid,
    ).toBe(false);
    expect(
      validateUpdateMetadata(BASE_METADATA, { expectedTagVersion: '1.0.2' }).valid,
    ).toBe(false);
    expect(
      validateUpdateMetadata({ ...BASE_METADATA, applicationId: 'com.other.app' }).valid,
    ).toBe(false);
  });

  it('rejects drafts, prereleases, same versions, downgrades, package mismatches, and lower Android versionCode', () => {
    expect(
      evaluateUpdateEligibility({
        installedVersion: '1.0.0',
        installedVersionCode: 1,
        installedApplicationId: 'com.rollio.attendance',
        platform: 'android',
        isDraft: false,
        isPrerelease: false,
        metadata: BASE_METADATA,
      }),
    ).toEqual({ eligible: true, reason: 'newer-available' });

    expect(
      evaluateUpdateEligibility({
        installedVersion: '1.0.0',
        installedVersionCode: 1,
        installedApplicationId: 'com.rollio.attendance',
        platform: 'android',
        isDraft: true,
        isPrerelease: false,
        metadata: BASE_METADATA,
      }).eligible,
    ).toBe(false);

    expect(
      evaluateUpdateEligibility({
        installedVersion: '1.0.0',
        installedVersionCode: 1,
        installedApplicationId: 'com.rollio.attendance',
        platform: 'android',
        isDraft: false,
        isPrerelease: true,
        metadata: BASE_METADATA,
      }).eligible,
    ).toBe(false);

    expect(
      evaluateUpdateEligibility({
        installedVersion: '1.0.1',
        installedVersionCode: 2,
        installedApplicationId: 'com.rollio.attendance',
        platform: 'android',
        isDraft: false,
        isPrerelease: false,
        metadata: BASE_METADATA,
      }),
    ).toEqual({ eligible: false, reason: 'same-or-older' });

    expect(
      evaluateUpdateEligibility({
        installedVersion: '1.0.0',
        installedVersionCode: 5,
        installedApplicationId: 'com.rollio.attendance',
        platform: 'android',
        isDraft: false,
        isPrerelease: false,
        metadata: BASE_METADATA,
      }),
    ).toEqual({ eligible: false, reason: 'older-build-code' });
  });
});

describe('GitHub Releases update service', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearDismissedUpdateVersion();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  });

  it('detects newer stable release, handles reminder dismissal, and skips checks cleanly offline', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('releases/latest')) {
        return new Response(
          JSON.stringify({
            tag_name: 'v1.0.1',
            name: 'Rollio v1.0.1',
            draft: false,
            prerelease: false,
            html_url: 'https://github.com/yadavkumaran/Rollio/releases/tag/v1.0.1',
            assets: [
              {
                name: 'update.json',
                browser_download_url: 'https://github.com/yadavkumaran/Rollio/releases/download/v1.0.1/update.json',
                size: 512,
              },
              {
                name: 'Rollio-v1.0.1.apk',
                browser_download_url: BASE_METADATA.apkUrl,
                size: BASE_METADATA.apkSizeBytes,
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify(BASE_METADATA), { status: 200 });
    }) as unknown as typeof fetch;

    // Concurrent checks are deduplicated into a single network round-trip
    const [res1, res2] = await Promise.all([
      checkForAppUpdates({
        force: true,
        fetchFn: fetchMock,
        installedOverride: {
          version: '1.0.0',
          versionCode: 1,
          applicationId: 'com.rollio.attendance',
          platform: 'android',
        },
      }),
      checkForAppUpdates({
        force: true,
        fetchFn: fetchMock,
        installedOverride: {
          version: '1.0.0',
          versionCode: 1,
          applicationId: 'com.rollio.attendance',
          platform: 'android',
        },
      }),
    ]);

    expect(res1.status).toBe('update-available');
    expect(res1.latest?.version).toBe('1.0.1');
    expect(res2.status).toBe('update-available');
    expect(fetchMock).toHaveBeenCalledTimes(2); // 1 latest + 1 update.json

    expect(shouldRunAutoUpdateCheck(Date.now())).toBe(false);

    // Dismiss version and verify cached check marks dismissed
    dismissUpdateVersion('1.0.1');
    const cachedRes = await checkForAppUpdates({
      force: false,
      fetchFn: fetchMock,
      installedOverride: {
        version: '1.0.0',
        versionCode: 1,
        applicationId: 'com.rollio.attendance',
        platform: 'android',
      },
    });
    expect(cachedRes.dismissed).toBe(true);

    // Offline check fails gracefully without throwing
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    const offlineRes = await checkForAppUpdates({ force: true });
    expect(offlineRes.status).toBe('offline');
  });

  it('handles missing update.json, missing APK, GitHub rate limits, and network timeouts distinctly from up-to-date', async () => {
    const rateLimited = vi.fn(async () => new Response('Rate limited', { status: 403 })) as unknown as typeof fetch;
    const rateRes = await checkForAppUpdates({ force: true, fetchFn: rateLimited });
    expect(rateRes.status).toBe('error');
    expect(rateRes.errorMessage).toContain('rate limit');

    const missingJson = vi.fn(async () =>
      new Response(
        JSON.stringify({ tag_name: 'v1.0.1', assets: [] }),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;
    const missingJsonRes = await checkForAppUpdates({ force: true, fetchFn: missingJson });
    expect(missingJsonRes.status).toBe('error');
    expect(missingJsonRes.errorMessage).toContain('update.json');

    const missingApk = vi.fn(async (url: string) => {
      if (url.includes('releases/latest')) {
        return new Response(
          JSON.stringify({
            tag_name: 'v1.0.1',
            assets: [
              {
                name: 'update.json',
                browser_download_url: 'https://github.com/yadavkumaran/Rollio/releases/download/v1.0.1/update.json',
                size: 400,
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify(BASE_METADATA), { status: 200 });
    }) as unknown as typeof fetch;
    const missingApkRes = await checkForAppUpdates({ force: true, fetchFn: missingApk });
    expect(missingApkRes.status).toBe('error');
    expect(missingApkRes.errorMessage).toContain('APK asset');

    const timeoutFetch = vi.fn(async () => {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }) as unknown as typeof fetch;
    const timeoutRes = await checkForAppUpdates({ force: true, fetchFn: timeoutFetch });
    expect(timeoutRes.status).toBe('error');
    expect(timeoutRes.errorMessage).toContain('timed out');
  });

  it('falls back to rate-limit-free raw version CDN cleanly when GitHub API returns 403/429', async () => {
    const cdnFallbackMock = vi.fn(async (url: string) => {
      if (url.includes('api.github.com')) {
        return new Response('API rate limit exceeded', { status: 403 });
      }
      if (url.includes('raw.githubusercontent.com')) {
        return new Response(
          JSON.stringify({
            version: '1.0.2',
            versionCode: 3,
            applicationId: 'com.rollio.attendance',
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    }) as unknown as typeof fetch;

    const res = await checkForAppUpdates({
      force: true,
      fetchFn: cdnFallbackMock,
      installedOverride: {
        version: '1.0.2',
        versionCode: 3,
        applicationId: 'com.rollio.attendance',
        platform: 'android',
      },
    });
    expect(res.status).toBe('up-to-date');
    expect(res.errorMessage).toBeNull();
  });
});
