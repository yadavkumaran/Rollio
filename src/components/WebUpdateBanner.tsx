import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { RefreshCw, X } from 'lucide-react';

export const WebUpdateBanner: React.FC = () => {
  const isNative = Capacitor.isNativePlatform();
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (isNative || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    let mounted = true;
    let regRef: ServiceWorkerRegistration | null = null;
    let refreshing = false;

    const onControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    void navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (!mounted || !reg) return;
        regRef = reg;
        if (reg.waiting) {
          setWaitingWorker(reg.waiting);
        }
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (
              mounted &&
              installing.state === 'installed' &&
              navigator.serviceWorker.controller
            ) {
              setWaitingWorker(installing);
              setDismissed(false);
            }
          });
        });
      })
      .catch(() => {
        // Ignore registration errors in dev or unsupported contexts
      });

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine && regRef) {
        void regRef.update().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      mounted = false;
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isNative]);

  if (isNative || !waitingWorker || dismissed) return null;

  const handleUpdateNow = () => {
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="web-update-banner"
      className="fixed bottom-[76px] md:bottom-5 right-4 left-4 md:left-auto md:w-96 z-50 rounded-2xl bg-[var(--rollio-forest)] text-white p-3.5 shadow-[var(--shadow-md)] border border-white/15 flex items-center justify-between gap-3 animate-fade-enter"
    >
      <div className="min-w-0">
        <p className="text-xs font-bold">A new version of Rollio is available.</p>
        <p className="text-[11px] text-white/80 mt-0.5">
          Drafts and saved attendance records remain intact.
        </p>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={handleUpdateNow}
          className="min-h-[36px] px-3 rounded-xl bg-[var(--rollio-mint)] text-[#153D32] text-xs font-bold inline-flex items-center gap-1 hover:opacity-95"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Update now</span>
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Later"
          className="min-h-[36px] px-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1"
        >
          <span className="hidden sm:inline">Later</span>
          <X className="w-3.5 h-3.5 sm:hidden" />
        </button>
      </div>
    </div>
  );
};
