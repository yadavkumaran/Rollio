import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { RollioProvider, useRollio } from './context/RollioContext';
import { AppShell } from './components/AppShell';
import { WebUpdateBanner } from './components/WebUpdateBanner';
import { OnboardingPage } from './pages/OnboardingPage';
import { HomePage } from './pages/HomePage';
import { AttendancePage } from './pages/AttendancePage';

// Lazy-load non-critical routes to minimize initial bundle size
const ClassDetailPage = lazy(() =>
  import('./pages/ClassDetailPage').then((m) => ({ default: m.ClassDetailPage })),
);
const RecordsPage = lazy(() =>
  import('./pages/RecordsPage').then((m) => ({ default: m.RecordsPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const SoftwareUpdatePage = lazy(() =>
  import('./pages/SoftwareUpdatePage').then((m) => ({ default: m.SoftwareUpdatePage })),
);
const DownloadPage = lazy(() =>
  import('./pages/DownloadPage').then((m) => ({ default: m.DownloadPage })),
);

const RouteFallback: React.FC = () => (
  <div className="p-8 text-center text-sm text-[var(--text-secondary)]">Loading…</div>
);

const AppRoutes: React.FC = () => {
  const { prefsLoaded, preferences } = useRollio();

  if (!prefsLoaded) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[var(--bg-app)] text-sm text-[var(--text-secondary)]">
        Loading Rollio…
      </div>
    );
  }

  if (!preferences.onboardingCompleted) {
    return <OnboardingPage />;
  }

  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/attendance" element={<AttendancePage />} />
          <Route path="/classes/:classId" element={<ClassDetailPage />} />
          <Route path="/records" element={<RecordsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/settings/update" element={<SoftwareUpdatePage />} />
          <Route path="/download" element={<DownloadPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      <WebUpdateBanner />
    </Suspense>
  );
};

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <RollioProvider>
        <AppRoutes />
      </RollioProvider>
    </BrowserRouter>
  );
};

export default App;
