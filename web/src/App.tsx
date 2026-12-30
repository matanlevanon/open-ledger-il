import { Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import type { Me } from './api/client';
import { PageLoading } from './app/lazyPage';
import { PreferencesProvider } from './app/preferences';
import { PageErrorBoundary } from './components/ErrorBoundary';
import { featureRoutes } from './features';
import { AppShell } from './layout/AppShell';
import { allNavPaths } from './layout/nav';
import { NotFound, Placeholder } from './pages/Placeholder';

interface AppProps {
  loadMe?: () => Promise<Me>;
}

export function App({ loadMe }: AppProps) {
  const registered = new Set(featureRoutes.map((r) => r.path.replace(/\/\*$/, '')));
  const placeholders = allNavPaths().filter((item) => !registered.has(item.path));

  return (
    <PreferencesProvider>
      <AppShell loadMe={loadMe}>
        <PageErrorBoundary>
          <Suspense fallback={<PageLoading />}>
          <Routes>
            {featureRoutes.map(({ path, component: Screen }) => (
              <Route key={path} path={path} element={<Screen />} />
            ))}
            {placeholders.map((item) => (
              <Route key={item.path} path={item.path} element={<Placeholder titleKey={item.label} run={item.run} />} />
            ))}
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
        </PageErrorBoundary>
      </AppShell>
    </PreferencesProvider>
  );
}
