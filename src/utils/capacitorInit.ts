import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';

let initialized = false;
let lastResolvedTheme: 'light' | 'dark' = 'light';

export async function initializeCapacitorNative(): Promise<void> {
  if (initialized || !Capacitor.isNativePlatform()) return;
  initialized = true;

  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
  } catch {
    // Ignore unsupported status bar methods
  }

  try {
    await SplashScreen.hide({ fadeOutDuration: 180 });
  } catch {
    // Ignore splash screen errors
  }

  // Re-apply status bar theme right after splash transitions away on Android 15
  await syncNativeStatusBarTheme(lastResolvedTheme);

  try {
    await CapApp.addListener('backButton', ({ canGoBack }) => {
      // Close active dialog/sheet first if one is open
      const openDialog = document.querySelector('[role="dialog"]');
      if (openDialog) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return;
      }

      if (canGoBack && window.location.pathname !== '/') {
        window.history.back();
      } else {
        void CapApp.minimizeApp();
      }
    });
  } catch {
    // Ignore if App plugin is unavailable
  }
}

export async function syncNativeStatusBarTheme(resolvedTheme: 'light' | 'dark'): Promise<void> {
  lastResolvedTheme = resolvedTheme;
  if (!Capacitor.isNativePlatform()) return;
  try {
    if (resolvedTheme === 'dark') {
      await StatusBar.setBackgroundColor({ color: '#0E1311' });
      await StatusBar.setStyle({ style: Style.Dark });
    } else {
      await StatusBar.setBackgroundColor({ color: '#F5F7F5' });
      await StatusBar.setStyle({ style: Style.Light });
    }
  } catch {
    // Ignore status bar errors
  }
}
