import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../../contexts/AuthContext';
import FullPageLoader from '../../../components/ui/FullPageLoader';

/**
 * Only lets signed-in users through. Everyone else is sent to /login, and we
 * remember where they were going so login can take them back there.
 */
export function ProtectedRoute() {
  const { loading, session, profileReady } = useAuth();
  const location = useLocation();

  if (loading) return <FullPageLoader label="Restoring your session…" />;
  if (!session) {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  // Wait for the first profile fetch so the header/greeting never show a wrong name.
  if (!profileReady) return <FullPageLoader label="Loading your profile…" />;
  return <Outlet />;
}

/** Only accept in-app paths, so a crafted link can't redirect people to another site. */
function safeReturnPath(from) {
  return typeof from === 'string' && /^\/app(\/|\?|$)/.test(from) ? from : '/app';
}

/** For Login / Register / Forgot password: signed-in users go straight to the Dashboard. */
export function PublicOnlyRoute() {
  const { loading, session } = useAuth();
  const location = useLocation();

  if (loading) return <FullPageLoader />;
  if (session) return <Navigate to={safeReturnPath(location.state?.from)} replace />;
  return <Outlet />;
}

/**
 * "/" sends people to the right place: signed in → Dashboard; a first visit on this
 * browser → the product page (/welcome, which marks itself as seen); otherwise → log in.
 */
export function RootRedirect() {
  const { loading, session } = useAuth();
  if (loading) return <FullPageLoader />;
  if (session) return <Navigate to="/app" replace />;
  let seen = false;
  try { seen = localStorage.getItem('ms-welcome-seen') === '1'; } catch { /* storage unavailable */ }
  return <Navigate to={seen ? '/login' : '/welcome'} replace />;
}
