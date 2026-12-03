import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type User = NonNullable<Awaited<ReturnType<SupabaseClient['auth']['getUser']>>['data']['user']>;
import {
  LOCAL_OWNER_ID,
  countLocalRecords,
  defaultPreferences,
  getPendingSyncCount,
  getPreferences,
  listClasses,
  migrateLocalDataToAccount,
  migrateRegisterNumbersToShortRolls,
  updatePreferences,
  type ClassWithCount,
  type RollMigrationConflict,
} from '../data/repository';
import { getSupabaseClient, getSupabaseConfigStatus } from '../data/supabaseClient';
import { runCloudSync } from '../data/syncEngine';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import type { SyncStatus, UserPreferences } from '../domain/types';
import { ToastBar, type ToastData } from '../components/ToastBar';
import { initializeCapacitorNative, syncNativeStatusBarTheme } from '../utils/capacitorInit';
import {
  checkForAppUpdates,
  dismissUpdateVersion,
  shouldRunAutoUpdateCheck,
  type UpdateCheckResult,
} from '../services/updateService';

interface RollioContextValue {
  ownerId: string;
  user: User | null;
  authLoading: boolean;
  supabaseConfigured: boolean;
  preferences: UserPreferences;
  prefsLoaded: boolean;
  classes: ClassWithCount[];
  classesLoaded: boolean;
  isOnline: boolean;
  syncStatus: SyncStatus;
  pendingSyncCount: number;
  lastSyncError: string | null;
  localMigrationCounts: { classes: number; students: number; sessions: number };
  rollMigrationConflicts: RollMigrationConflict[];
  availableUpdate: UpdateCheckResult | null;
  dismissAvailableUpdate: () => void;
  refreshClasses: () => Promise<void>;
  refreshPreferences: () => Promise<void>;
  updatePrefs: (patch: Partial<Omit<UserPreferences, 'ownerId'>>) => Promise<void>;
  triggerSync: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<{ error: string | null }>;
  signUpWithEmail: (
    email: string,
    password: string,
    fullName: string,
  ) => Promise<{ error: string | null; needsConfirmation: boolean }>;
  signOutUser: (force?: boolean) => Promise<{ blockedByPending: boolean; pendingCount: number }>;
  migrateLocalRecords: () => Promise<{ migratedClasses: number; migratedSessions: number }>;
  showToast: (toast: Omit<ToastData, 'id'>, durationMs?: number) => void;
}

const RollioContext = createContext<RollioContextValue | null>(null);

function applyThemeToDocument(theme: UserPreferences['theme'], reducedMotion?: boolean): void {
  const root = document.documentElement;
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const resolved = theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme;
  root.setAttribute('data-theme', resolved);
  if (resolved === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.setAttribute('data-reduced-motion', reducedMotion ? 'true' : 'false');
  void syncNativeStatusBarTheme(resolved);
}

export const RollioProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const supabaseStatus = getSupabaseConfigStatus();
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(supabaseStatus.configured);
  const ownerId = user?.id ?? LOCAL_OWNER_ID;

  const [preferences, setPreferences] = useState<UserPreferences>(() =>
    defaultPreferences(LOCAL_OWNER_ID),
  );
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [classes, setClasses] = useState<ClassWithCount[]>([]);
  const [classesLoaded, setClassesLoaded] = useState(false);

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [localMigrationCounts, setLocalMigrationCounts] = useState({
    classes: 0,
    students: 0,
    sessions: 0,
  });
  const [rollMigrationConflicts, setRollMigrationConflicts] = useState<RollMigrationConflict[]>([]);

  const [toast, setToast] = useState<ToastData | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);

  const showToast = useCallback((data: Omit<ToastData, 'id'>, durationMs = 2400) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    const id = Date.now();
    setToast({ ...data, id });
    toastTimerRef.current = window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, durationMs);
  }, []);

  // Listen to online/offline status & initialize Capacitor Android lifecycle
  useEffect(() => {
    void initializeCapacitorNative();
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Initialize Supabase auth listener
  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setAuthLoading(false);
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setUser(data.session?.user ?? null);
      setAuthLoading(false);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const refreshPreferences = useCallback(async () => {
    const prefs = await getPreferences(ownerId);
    setPreferences(prefs);
    setPrefsLoaded(true);
    applyThemeToDocument(prefs.theme, prefs.reducedMotion);
  }, [ownerId]);

  const refreshClasses = useCallback(async () => {
    const migration = await migrateRegisterNumbersToShortRolls(ownerId);
    setRollMigrationConflicts(migration.conflicts);
    const list = await listClasses(ownerId, false);
    setClasses(list);
    setClassesLoaded(true);
  }, [ownerId]);

  const refreshSyncCounters = useCallback(async () => {
    const pending = await getPendingSyncCount(ownerId);
    setPendingSyncCount(pending);
    if (user) {
      const localCounts = await countLocalRecords();
      setLocalMigrationCounts(localCounts);
    } else {
      setLocalMigrationCounts({ classes: 0, students: 0, sessions: 0 });
    }
  }, [ownerId, user]);

  useEffect(() => {
    if (authLoading) return;
    void refreshPreferences();
    void refreshClasses();
    void refreshSyncCounters();
  }, [authLoading, refreshPreferences, refreshClasses, refreshSyncCounters]);

  // Listen to system dark mode changes when theme === 'system'
  useEffect(() => {
    applyThemeToDocument(preferences.theme, preferences.reducedMotion);
    if (preferences.theme !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => applyThemeToDocument('system', preferences.reducedMotion);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, [preferences.theme, preferences.reducedMotion]);

  const updatePrefs = useCallback(
    async (patch: Partial<Omit<UserPreferences, 'ownerId'>>) => {
      const next = await updatePreferences(ownerId, patch);
      setPreferences(next);
      applyThemeToDocument(next.theme, next.reducedMotion);
      await refreshSyncCounters();
    },
    [ownerId, refreshSyncCounters],
  );

  const triggerSync = useCallback(async () => {
    if (ownerId === LOCAL_OWNER_ID || !isOnline || isSyncing) return;
    setIsSyncing(true);
    setLastSyncError(null);
    try {
      const res = await runCloudSync(ownerId);
      if (res.error) {
        setLastSyncError(res.error);
      }
      await refreshClasses();
      await refreshSyncCounters();
    } catch (err) {
      setLastSyncError(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setIsSyncing(false);
    }
  }, [ownerId, isOnline, isSyncing, refreshClasses, refreshSyncCounters]);

  // Automatically sync when returning online if authenticated & enabled
  useEffect(() => {
    if (isOnline && user && preferences.cloudSyncEnabled) {
      void triggerSync();
    }
  }, [isOnline, user, preferences.cloudSyncEnabled, triggerSync]);

  // Non-blocking background update check on startup, resume, and reconnect (respects 24h cache & offline)
  const runQuietUpdateCheck = useCallback(async () => {
    if (!isOnline || !shouldRunAutoUpdateCheck()) return;
    const res = await checkForAppUpdates({ force: false });
    if (res.status === 'update-available' && !res.dismissed) {
      setAvailableUpdate(res);
    } else if (res.status === 'up-to-date') {
      setAvailableUpdate(null);
    }
  }, [isOnline]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void runQuietUpdateCheck();
    }, 1500);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runQuietUpdateCheck();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    let capListener: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) void runQuietUpdateCheck();
      }).then((h) => {
        capListener = h;
      });
    }

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      void capListener?.remove();
    };
  }, [runQuietUpdateCheck]);

  const dismissAvailableUpdate = useCallback(() => {
    if (availableUpdate?.latest) {
      dismissUpdateVersion(availableUpdate.latest.version);
      setAvailableUpdate({ ...availableUpdate, dismissed: true });
    } else {
      setAvailableUpdate(null);
    }
  }, [availableUpdate]);

  const syncStatus: SyncStatus = (() => {
    if (!isOnline) return 'offline';
    if (ownerId === LOCAL_OWNER_ID || !preferences.cloudSyncEnabled) return 'local-only';
    if (isSyncing) return 'syncing';
    if (lastSyncError) return 'failed';
    if (pendingSyncCount > 0) return 'pending';
    return 'synced';
  })();

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return { error: 'Cloud sync is not configured in environment.' };
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error?.message ?? null };
  }, []);

  const signUpWithEmail = useCallback(
    async (email: string, password: string, fullName: string) => {
      const supabase = getSupabaseClient();
      if (!supabase) return { error: 'Cloud sync is not configured.', needsConfirmation: false };
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName.trim() },
        },
      });
      if (error) return { error: error.message, needsConfirmation: false };
      const needsConfirmation = !data.session;
      return { error: null, needsConfirmation };
    },
    [],
  );

  const signOutUser = useCallback(
    async (force = false) => {
      const pending = await getPendingSyncCount(ownerId);
      if (pending > 0 && !force) {
        return { blockedByPending: true, pendingCount: pending };
      }
      const supabase = getSupabaseClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
      setUser(null);
      setLastSyncError(null);
      return { blockedByPending: false, pendingCount: 0 };
    },
    [ownerId],
  );

  const migrateLocalRecords = useCallback(async () => {
    if (!user) throw new Error('Must be signed in to migrate local records.');
    const result = await migrateLocalDataToAccount(user.id);
    await refreshClasses();
    await refreshSyncCounters();
    await triggerSync();
    return result;
  }, [user, refreshClasses, refreshSyncCounters, triggerSync]);

  return (
    <RollioContext.Provider
      value={{
        ownerId,
        user,
        authLoading,
        supabaseConfigured: supabaseStatus.configured,
        preferences,
        prefsLoaded,
        classes,
        classesLoaded,
        isOnline,
        syncStatus,
        pendingSyncCount,
        lastSyncError,
        localMigrationCounts,
        rollMigrationConflicts,
        availableUpdate,
        dismissAvailableUpdate,
        refreshClasses,
        refreshPreferences,
        updatePrefs,
        triggerSync,
        signInWithEmail,
        signUpWithEmail,
        signOutUser,
        migrateLocalRecords,
        showToast,
      }}
    >
      {children}
      <ToastBar toast={toast} onDismiss={() => setToast(null)} />
    </RollioContext.Provider>
  );
};

export function useRollio(): RollioContextValue {
  const ctx = useContext(RollioContext);
  if (!ctx) throw new Error('useRollio must be used inside RollioProvider');
  return ctx;
}
