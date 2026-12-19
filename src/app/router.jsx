import { lazy, Suspense } from 'react';
import { Routes, Route } from 'react-router-dom';
import AppShell from '../components/layout/AppShell';
const DashboardPage = lazy(() => import('../pages/DashboardPage'));
const MySpacesPage = lazy(() => import('../pages/MySpacesPage'));
const SpaceLayout = lazy(() => import('../pages/SpaceLayout'));
const SpaceOverviewPage = lazy(() => import('../pages/SpaceOverviewPage'));
const TasksPage = lazy(() => import('../pages/TasksPage'));
const FilesPage = lazy(() => import('../pages/FilesPage'));
const CodeVaultPage = lazy(() => import('../pages/CodeVaultPage'));
const ConnectedAppsPage = lazy(() => import('../pages/ConnectedAppsPage'));
const ResourcesPage = lazy(() => import('../pages/ResourcesPage'));
const FocusPage = lazy(() => import('../pages/FocusPage'));
const SchedulePage = lazy(() => import('../pages/SchedulePage'));
const SpaceNotesPage = lazy(() => import('../pages/SpaceExtrasPages').then((m) => ({ default: m.SpaceNotesPage })));
const SpaceDeadlinesPage = lazy(() => import('../pages/SpaceExtrasPages').then((m) => ({ default: m.SpaceDeadlinesPage })));
const SettingsPage = lazy(() => import('../pages/SettingsPage'));
const JourneyPage = lazy(() => import('../pages/JourneyPage'));
import NotFoundPage from '../pages/NotFoundPage';
import AnimatedLogo from '../components/ui/AnimatedLogo';
import SpaceContentGate from '../features/workspaces/components/SpaceContentGate';

// MIA is loaded only when a space's MIA tab is opened.
const SpaceMiaPage = lazy(() => import('../pages/SpaceMiaPage'));
const MiaPage = lazy(() => import('../pages/MiaPage'));
const ChatPage = lazy(() => import('../pages/ChatPage'));
import LoginPage from '../pages/LoginPage';
import RegisterPage from '../pages/RegisterPage';
import ForgotPasswordPage from '../pages/ForgotPasswordPage';
import ResetPasswordPage from '../pages/ResetPasswordPage';
import AuthCallbackPage from '../pages/AuthCallbackPage';
const LandingPage = lazy(() => import('../pages/LandingPage'));
const PrivacyPage = lazy(() => import('../pages/LegalPages').then((m) => ({ default: m.PrivacyPage })));
const TermsPage = lazy(() => import('../pages/LegalPages').then((m) => ({ default: m.TermsPage })));
const ContactPage = lazy(() => import('../pages/ContactPage'));
import { ProtectedRoute, PublicOnlyRoute, RootRedirect } from '../features/auth/components/routeGuards';

/**
 * All routes in one place.
 * Pages load on first visit (each is its own small file), so the site opens faster;
 * the rest are fetched quietly in the background right after (see app/preload.js).
 * Feature pages (Tasks, Files, Vault, Apps, Resources) are mounted twice:
 * globally under /app/… and scoped to one space under /app/w/:workspaceId/….
 *
 * Access rules:
 *  - /app/**            → signed-in users only (ProtectedRoute), otherwise → /login
 *  - /login, /register, /forgot-password → signed-out users only, otherwise → Dashboard
 *  - /reset-password, /auth/callback     → reachable in any state (they finish e-mail links)
 *  - /welcome, /privacy, /terms, /contact → public pages, any state ("/" opens /welcome on a first visit)
 */
export default function AppRoutes() {
  return (
    <Suspense fallback={null}>
    <Routes>
      <Route path="/" element={<RootRedirect />} />

      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      </Route>
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      {/* Public pages, reachable signed in or out. */}
      <Route path="/welcome" element={<LandingPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/contact" element={<ContactPage />} />

      <Route element={<ProtectedRoute />}>
      <Route path="/app" element={<AppShell />}>
        <Route index element={<DashboardPage />} />
        <Route path="spaces" element={<MySpacesPage />} />
        {/* Contacts are a tab of the Chat page; both paths render the same page. */}
        {['contacts', 'chat/:conversationId?'].map((path) => (
          <Route
            key={path}
            path={path}
            element={(
              <Suspense fallback={<div className="flex min-h-64 items-center justify-center"><AnimatedLogo mode="loop" size={48} label={document.documentElement.lang === 'ar' ? 'جارٍ التحميل…' : 'Loading…'} /></div>}>
                <ChatPage />
              </Suspense>
            )}
          />
        ))}
        <Route path="tasks" element={<TasksPage />} />
        <Route path="schedule/:section?" element={<SchedulePage />} />
        <Route path="journey" element={<JourneyPage />} />
        <Route path="focus" element={<FocusPage />} />
        <Route path="files" element={<FilesPage />} />
        <Route path="vault" element={<CodeVaultPage />} />
        <Route path="apps" element={<ConnectedAppsPage />} />
        <Route path="resources" element={<ResourcesPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route
          path="mia"
          element={
            <Suspense fallback={<div className="flex min-h-64 items-center justify-center"><AnimatedLogo mode="loop" size={48} label={document.documentElement.lang === 'ar' ? 'جارٍ التحميل…' : 'Loading…'} /></div>}>
              <MiaPage />
            </Suspense>
          }
        />
        <Route path="w/:workspaceId" element={<SpaceLayout />}>
          <Route index element={<SpaceOverviewPage />} />
          <Route
            path="mia"
            element={
              <Suspense fallback={<div className="flex min-h-64 items-center justify-center"><AnimatedLogo mode="loop" size={48} label={document.documentElement.lang === 'ar' ? 'جارٍ التحميل…' : 'Loading…'} /></div>}>
                <SpaceMiaPage />
              </Suspense>
            }
          />
          <Route path="tasks" element={<SpaceContentGate area="tasks"><TasksPage /></SpaceContentGate>} />
          <Route path="focus" element={<SpaceContentGate area="tasks"><FocusPage /></SpaceContentGate>} />
          <Route path="files" element={<SpaceContentGate area="files"><FilesPage /></SpaceContentGate>} />
          <Route path="vault" element={<SpaceContentGate area="code_vault"><CodeVaultPage /></SpaceContentGate>} />
          <Route path="apps" element={<SpaceContentGate area="connected_apps"><ConnectedAppsPage /></SpaceContentGate>} />
          <Route path="resources" element={<ResourcesPage />} />
          <Route path="scheduler/:section?" element={<SpaceContentGate area="smart_scheduling"><SchedulePage /></SpaceContentGate>} />
          <Route path="notes" element={<SpaceContentGate area="notes"><SpaceNotesPage /></SpaceContentGate>} />
          <Route path="deadlines" element={<SpaceContentGate area="tasks"><SpaceDeadlinesPage /></SpaceContentGate>} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      </Route>

      <Route path="*" element={<NotFoundPage standalone />} />
    </Routes>
    </Suspense>
  );
}

