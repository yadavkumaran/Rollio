import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import versionMeta from '../../version.json';

export const APP_VERSION_INFO = {
  version: versionMeta.version,
  versionCode: versionMeta.versionCode,
  applicationId: versionMeta.applicationId,
  appName: versionMeta.appName,
  tagline: versionMeta.tagline,
  githubRepo: versionMeta.githubRepo,
  minAndroidVersion: versionMeta.minAndroidVersion,
  githubReleasesPage: `https://github.com/${versionMeta.githubRepo}/releases`,
  githubLatestApiUrl: `https://api.github.com/repos/${versionMeta.githubRepo}/releases/latest`,
  githubLatestUpdateJsonUrl: `https://github.com/${versionMeta.githubRepo}/releases/latest/download/update.json`,
  githubRawVersionUrl: `https://raw.githubusercontent.com/${versionMeta.githubRepo}/main/version.json`,
} as const;

export interface InstalledAppIdentity {
  version: string;
  versionCode: number;
  applicationId: string;
  platform: 'android' | 'web';
}

/**
 * Resolves the live installed app version & build number.
 * On Android Capacitor, queries native PackageManager via App.getInfo().
 */
export async function getInstalledAppIdentity(): Promise<InstalledAppIdentity> {
  if (Capacitor.isNativePlatform()) {
    try {
      const info = await CapApp.getInfo();
      const parsedBuild = Number.parseInt(String(info.build ?? ''), 10);
      return {
        version: info.version || versionMeta.version,
        versionCode: Number.isFinite(parsedBuild) && parsedBuild > 0 ? parsedBuild : versionMeta.versionCode,
        applicationId: info.id || versionMeta.applicationId,
        platform: 'android',
      };
    } catch {
      return {
        version: versionMeta.version,
        versionCode: versionMeta.versionCode,
        applicationId: versionMeta.applicationId,
        platform: 'android',
      };
    }
  }

  return {
    version: versionMeta.version,
    versionCode: versionMeta.versionCode,
    applicationId: versionMeta.applicationId,
    platform: 'web',
  };
}
