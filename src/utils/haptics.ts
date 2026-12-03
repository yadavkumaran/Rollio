import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

export function triggerHaptic(enabled: boolean, style: 'tap' | 'longPress' | 'success' = 'tap'): void {
  if (!enabled) return;

  if (Capacitor.isNativePlatform()) {
    try {
      if (style === 'tap') {
        void Haptics.impact({ style: ImpactStyle.Light });
      } else if (style === 'longPress') {
        void Haptics.impact({ style: ImpactStyle.Medium });
      } else {
        void Haptics.notification({ type: NotificationType.Success });
      }
      return;
    } catch {
      // Ignore native haptic errors and fall through
    }
  }

  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    if (style === 'tap') navigator.vibrate(8);
    else if (style === 'longPress') navigator.vibrate(18);
    else navigator.vibrate([10, 25, 14]);
  } catch {
    // Ignore unsupported vibration permissions
  }
}
