import { useCallback, useMemo } from 'react';
import { useAccountPreferences } from '../../contexts/AccountPreferences';
import { normalizePlanPreferences, readPlanPreferences, savePlanPreferences } from './planPreferences';

/**
 * How the signed-in person likes to work. The account's copy wins; this device's copy is
 * used until the account has one. Another account's choices are never read.
 */
export function usePlanPreferences(userId) {
  const { schedule, setSchedule } = useAccountPreferences();
  const preferences = useMemo(() => (schedule ? normalizePlanPreferences(schedule) : readPlanPreferences(userId)), [schedule, userId]);
  const save = useCallback(async (next) => {
    const value = normalizePlanPreferences(next);
    const res = await setSchedule(value);
    if (!res.error) savePlanPreferences(userId, value);
    return res;
  }, [setSchedule, userId]);
  return [preferences, save];
}
