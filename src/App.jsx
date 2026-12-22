import { BrowserRouter } from 'react-router-dom';
import { ThemeProvider } from './contexts/ThemeContext';
import { ToastProvider } from './contexts/ToastContext';
import { AuthProvider } from './contexts/AuthContext';
import { AccountPreferencesProvider } from './contexts/AccountPreferences';
import { LanguageProvider } from './contexts/LanguageContext';
import { FocusProvider } from './contexts/FocusContext';
import { FocusScheduleProvider } from './contexts/FocusScheduleContext';
import { WorkspaceProvider } from './contexts/WorkspaceContext';
import { ChatNotificationsProvider } from './contexts/ChatNotificationsContext';
import { IntegrationsProvider } from './contexts/IntegrationsContext';
import { isSupabaseConfigured, supabaseConfigProblem } from './lib/supabase';
import ConfigErrorPage from './pages/ConfigErrorPage';
import AppRoutes from './app/router';

/**
 * Global providers + router.
 *
 * Provider order (outermost → innermost):
 *   ThemeProvider     – dark/light/system class on <html>
 *   ToastProvider     – global toast queue
 *   BrowserRouter     – URL history
 *   AuthProvider      – Supabase session + profile
 *   LanguageProvider  – i18n (lang, t(), RTL) — must be inside Auth so it can
 *                       sync language preference to the user's profile row
 *   WorkspaceProvider – spaces, tasks, files
 *   IntegrationsProvider – real connected accounts (Gmail/GitHub/Drive) + their notifications
 */
export default function App() {
  if (!isSupabaseConfigured) {
    return (
      <ThemeProvider>
        <LanguageProvider>
          <ConfigErrorPage problem={supabaseConfigProblem} />
        </LanguageProvider>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <ToastProvider>
        <BrowserRouter basename={import.meta.env.BASE_URL || '/'}>
          <AuthProvider>
            <AccountPreferencesProvider>
            <LanguageProvider>
              <ChatNotificationsProvider>
                <WorkspaceProvider>
                  <FocusProvider>
                    <FocusScheduleProvider>
                      <IntegrationsProvider>
                        <AppRoutes />
                      </IntegrationsProvider>
                    </FocusScheduleProvider>
                  </FocusProvider>
                </WorkspaceProvider>
              </ChatNotificationsProvider>
            </LanguageProvider>
            </AccountPreferencesProvider>
          </AuthProvider>
        </BrowserRouter>
      </ToastProvider>
    </ThemeProvider>
  );
}
