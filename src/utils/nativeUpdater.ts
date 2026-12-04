import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface DownloadProgressEvent {
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
}

interface AppUpdatePluginInterface {
  downloadAndVerifyApk(options: {
    url: string;
    expectedSha256: string;
    expectedSizeBytes: number;
  }): Promise<{ verified: boolean; filePath: string; sizeBytes: number }>;
  cancelDownload(): Promise<void>;
  canRequestPackageInstalls(): Promise<{ allowed: boolean }>;
  openInstallPermissionSettings(): Promise<void>;
  installVerifiedApk(options: {
    expectedSha256: string;
    expectedSizeBytes: number;
  }): Promise<{ installerOpened: boolean }>;
  fetchJsonUrl(options: { url: string }): Promise<{ status: number; body: string; finalUrl: string }>;
  cleanupDownloadedUpdate(): Promise<void>;
  addListener(
    eventName: 'updateDownloadProgress',
    listenerFunc: (event: DownloadProgressEvent) => void,
  ): Promise<PluginListenerHandle>;
}

const AppUpdate = registerPlugin<AppUpdatePluginInterface>('AppUpdate');

export function isNativeAndroidUpdaterSupported(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function subscribeDownloadProgress(
  onProgress: (ev: DownloadProgressEvent) => void,
): Promise<() => void> {
  if (!isNativeAndroidUpdaterSupported()) return () => {};
  const handle = await AppUpdate.addListener('updateDownloadProgress', onProgress);
  return () => {
    void handle.remove();
  };
}

export async function downloadAndVerifyAndroidApk(params: {
  url: string;
  expectedSha256: string;
  expectedSizeBytes: number;
}): Promise<{ verified: boolean; filePath: string; sizeBytes: number }> {
  return AppUpdate.downloadAndVerifyApk(params);
}

export async function cancelAndroidApkDownload(): Promise<void> {
  if (!isNativeAndroidUpdaterSupported()) return;
  await AppUpdate.cancelDownload();
}

export async function canInstallAndroidApk(): Promise<boolean> {
  if (!isNativeAndroidUpdaterSupported()) return false;
  const res = await AppUpdate.canRequestPackageInstalls();
  return res.allowed;
}

export async function openAndroidInstallSettings(): Promise<void> {
  if (!isNativeAndroidUpdaterSupported()) return;
  await AppUpdate.openInstallPermissionSettings();
}

export async function installVerifiedAndroidApk(params: {
  expectedSha256: string;
  expectedSizeBytes: number;
}): Promise<{ installerOpened: boolean }> {
  return AppUpdate.installVerifiedApk(params);
}

export async function cleanupAndroidUpdateCache(): Promise<void> {
  if (!isNativeAndroidUpdaterSupported()) return;
  await AppUpdate.cleanupDownloadedUpdate();
}

export async function fetchApprovedJsonAndroid(
  url: string,
): Promise<{ status: number; body: string; finalUrl: string } | null> {
  if (!isNativeAndroidUpdaterSupported()) return null;
  try {
    return await AppUpdate.fetchJsonUrl({ url });
  } catch {
    return null;
  }
}
