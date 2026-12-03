import { Capacitor, registerPlugin } from '@capacitor/core';
import { Clipboard } from '@capacitor/clipboard';
import { Share } from '@capacitor/share';

interface WhatsAppSharePluginInterface {
  shareToWhatsApp(options: { text: string }): Promise<{
    launched: boolean;
    targetApp?: 'whatsapp' | 'whatsapp_business' | 'chooser';
    reason?: 'not_installed' | 'unavailable';
  }>;
}

const WhatsAppShare = registerPlugin<WhatsAppSharePluginInterface>('WhatsAppShare');

export interface ShareReportResult {
  method: 'whatsapp-native' | 'android-share' | 'web-share' | 'wa-link' | 'clipboard';
  copied: boolean;
  canceled: boolean;
  notice: string;
}

/**
 * Copies formatted attendance report while preserving Unicode, Tamil text, and line breaks.
 * Uses native Android Clipboard when running inside Capacitor, with fast Web fallback.
 */
export async function copyReportText(text: string): Promise<boolean> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Clipboard.write({ string: text });
      return true;
    } catch {
      // Fall through to web clipboard fallback
    }
  }

  let wrote = false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await Promise.race([
        navigator.clipboard.writeText(text).then(() => {
          wrote = true;
        }),
        new Promise<void>((resolve) => window.setTimeout(resolve, 350)),
      ]);
    } catch {
      wrote = false;
    }
  }

  if (!wrote && typeof document !== 'undefined') {
    try {
      const el = document.createElement('textarea');
      el.value = text;
      el.setAttribute('readonly', '');
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      wrote = document.execCommand('copy');
      document.body.removeChild(el);
    } catch {
      wrote = false;
    }
  }

  return wrote;
}

/**
 * Shares an attendance report via WhatsApp intent (Android), native share sheet,
 * or wa.me + clipboard on Web. Never claims delivery completion.
 */
export async function shareReportToWhatsApp(params: {
  text: string;
  title: string;
  preferSpecificWhatsApp?: boolean;
}): Promise<ShareReportResult> {
  const { text, title, preferSpecificWhatsApp = true } = params;
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

  // Always place report on clipboard for immediate manual paste backup if sharing is canceled or offline
  const copied = await copyReportText(text);

  if (Capacitor.isNativePlatform()) {
    if (preferSpecificWhatsApp) {
      try {
        const res = await WhatsAppShare.shareToWhatsApp({ text });
        if (res.launched) {
          return {
            method: 'whatsapp-native',
            copied,
            canceled: false,
            notice: isOnline
              ? 'Opened WhatsApp. Choose a group or contact to send.'
              : 'Opened WhatsApp offline (report also copied). Sending requires internet.',
          };
        }
      } catch {
        // Fallback to standard Capacitor native Share sheet below
      }
    }

    try {
      await Share.share({
        title,
        text,
        dialogTitle: 'Share Attendance Report',
      });
      return {
        method: 'android-share',
        copied,
        canceled: false,
        notice: copied
          ? 'Share sheet closed. Report copied to clipboard as backup.'
          : 'Share sheet opened.',
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      const canceled = msg.includes('cancel') || msg.includes('abort');
      return {
        method: 'clipboard',
        copied,
        canceled,
        notice: canceled
          ? copied
            ? 'Sharing canceled. Report remains copied to clipboard.'
            : 'Sharing canceled.'
          : copied
            ? 'WhatsApp or share sheet unavailable. Report copied to clipboard.'
            : 'Unable to open share sheet.',
      };
    }
  }

  // Web environment
  const isTouchDevice =
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);

  if (!isOnline) {
    return {
      method: 'clipboard',
      copied,
      canceled: false,
      notice: copied
        ? 'You are offline. Report generated & copied — share when back online.'
        : 'You are offline. Copy or select the message above to save it.',
    };
  }

  if (isTouchDevice && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text });
      return {
        method: 'web-share',
        copied,
        canceled: false,
        notice: 'Share sheet opened. Confirm your recipient inside the app.',
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return {
          method: 'clipboard',
          copied,
          canceled: true,
          notice: copied
            ? 'Sharing canceled. Report remains copied to clipboard.'
            : 'Sharing canceled.',
        };
      }
    }
  }

  const encoded = encodeURIComponent(text);
  const opened = window.open(`https://wa.me/?text=${encoded}`, '_blank', 'noopener,noreferrer');
  return {
    method: opened ? 'wa-link' : 'clipboard',
    copied,
    canceled: false,
    notice: opened
      ? 'WhatsApp Web/link opened (report also copied to clipboard).'
      : 'Popup blocked — report copied to clipboard. Open WhatsApp and paste.',
  };
}
