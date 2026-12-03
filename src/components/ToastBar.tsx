import React from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';

export interface ToastData {
  id: number;
  message: string;
  tone?: 'neutral' | 'success' | 'danger';
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastBarProps {
  toast: ToastData | null;
  onDismiss: () => void;
}

export const ToastBar: React.FC<ToastBarProps> = ({ toast, onDismiss }) => {
  if (!toast) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed left-1/2 -translate-x-1/2 top-3 md:top-5 z-[60] w-auto max-w-[calc(100%-2rem)] pointer-events-auto animate-sheet-enter"
    >
      <div className="flex items-center justify-between gap-2.5 rounded-full px-3.5 py-2 bg-[var(--text-primary)] text-[var(--bg-surface)] shadow-[var(--shadow-md)] border border-[var(--border-subtle)]">
        <div className="flex items-center gap-2.5 min-w-0">
          {toast.tone === 'success' && (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[var(--rollio-mint)]" />
          )}
          {toast.tone === 'danger' && (
            <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
          )}
          <span className="text-sm font-medium truncate">{toast.message}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              onClick={() => {
                toast.onAction?.();
                onDismiss();
              }}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--rollio-mint)] text-[#153D32] hover:opacity-90 active:scale-95 transition"
            >
              {toast.actionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="p-1 rounded-lg opacity-75 hover:opacity-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
