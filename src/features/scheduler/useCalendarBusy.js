import { useMemo } from 'react';
import { useIntegrations } from '../../contexts/IntegrationsContext';
import { calendarViewToBusy } from '../../lib/planning';

/**
 * The connected Google Calendar as busy time, for the schedule and its notifications
 * alike. Uses the feed the app already keeps in sync, so it asks for nothing new.
 * While a sync fails, the last good copy stays in use.
 */
export function useCalendarBusy() {
  const { accounts, feeds, ready } = useIntegrations();
  const connected = Boolean(accounts['google-calendar']);
  const view = feeds['google-calendar']?.data?.view || null;
  // Everything there is to know for now: not connected, loaded, or it can't be reached.
  const settled = ready && (!connected || Boolean(view) || Boolean(feeds['google-calendar']?.error));
  return useMemo(() => {
    const busy = connected ? calendarViewToBusy(view, { status: view ? 'connected' : 'not_loaded' }) : calendarViewToBusy(null);
    return { ...busy, settled };
  }, [connected, view, settled]);
}
