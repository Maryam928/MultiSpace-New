/** Fetches every app page in the background once the first screen is up, so later clicks are instant. */
export function preloadAppPages() {
  const loaders = [
    () => import('../pages/DashboardPage'), () => import('../pages/MySpacesPage'), () => import('../pages/SpaceLayout'),
    () => import('../pages/SpaceOverviewPage'), () => import('../pages/TasksPage'), () => import('../pages/SchedulePage'), () => import('../pages/FilesPage'),
    () => import('../pages/FocusPage'), () => import('../pages/JourneyPage'), () => import('../pages/SettingsPage'),
    () => import('../pages/ResourcesPage'), () => import('../pages/ConnectedAppsPage'), () => import('../pages/CodeVaultPage'),
    () => import('../pages/SpaceExtrasPages'), () => import('../pages/ChatPage'), () => import('../pages/MiaPage'),
  ];
  const run = () => loaders.forEach((load) => load().catch(() => {}));
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 4000 });
  else window.setTimeout(run, 1500);
}
