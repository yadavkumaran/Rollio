import React from 'react';
import { Cloud, CloudOff, HardDrive, RefreshCw, AlertTriangle, Clock } from 'lucide-react';
import { useRollio } from '../context/RollioContext';

interface SyncStatusBadgeProps {
  compact?: boolean;
  onClick?: () => void;
}

export const SyncStatusBadge: React.FC<SyncStatusBadgeProps> = ({ compact = false, onClick }) => {
  const { syncStatus, pendingSyncCount, triggerSync, user } = useRollio();

  const config = {
    'local-only': {
      label: 'Saved on this device',
      shortLabel: 'On device',
      icon: HardDrive,
      cls: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
    },
    synced: {
      label: 'All changes saved to cloud',
      shortLabel: 'Cloud saved',
      icon: Cloud,
      cls: 'bg-[var(--state-confirmed-bg)] text-[var(--state-confirmed-text)] border-[var(--state-confirmed-border)]',
    },
    syncing: {
      label: 'Synchronizing',
      shortLabel: 'Syncing',
      icon: RefreshCw,
      cls: 'bg-[var(--rollio-mint-soft)] text-[var(--rollio-mint-text)] border-[var(--border-subtle)]',
    },
    pending: {
      label: `Waiting to sync (${pendingSyncCount})`,
      shortLabel: `Pending (${pendingSyncCount})`,
      icon: Clock,
      cls: 'bg-[var(--state-od-bg)] text-[var(--state-od-text)] border-[var(--state-od-border)]',
    },
    failed: {
      label: 'Sync needs attention',
      shortLabel: 'Needs attention',
      icon: AlertTriangle,
      cls: 'bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] border-[var(--state-absent-border)]',
    },
    offline: {
      label: 'Waiting for internet',
      shortLabel: 'Offline',
      icon: CloudOff,
      cls: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
    },
  }[syncStatus];

  const Icon = config.icon;

  const handleClick = () => {
    if (onClick) {
      onClick();
    } else if (user && (syncStatus === 'pending' || syncStatus === 'failed')) {
      void triggerSync();
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      title={config.label}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition min-h-[32px] ${config.cls}`}
    >
      <Icon className={`w-3.5 h-3.5 shrink-0 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
      <span>{compact ? config.shortLabel : config.label}</span>
    </button>
  );
};
