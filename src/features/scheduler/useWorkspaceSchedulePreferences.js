import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getWorkspaceSchedulePreferences,
  saveWorkspaceSchedulePreferences,
  subscribeWorkspaceSchedulePreferences,
} from '../../services/workspaceSchedulePreferences.service';

// Values the shared table accepts. No screen uses them: each person's way of working is their own.
const PLAN_STYLES = ['balanced', 'priority', 'deadline', 'spread'];

const DEFAULTS = Object.freeze({ plan_style: 'balanced', view_mode: 'week' });

function normalize(row, fallbackStyle = DEFAULTS.plan_style) {
  return {
    plan_style: PLAN_STYLES.includes(row?.plan_style) ? row.plan_style : fallbackStyle,
    view_mode: row?.view_mode === 'day' ? 'day' : 'week',
  };
}

/** Shared, read-only-to-members display preferences for a Space scheduler. */
export function useWorkspaceSchedulePreferences({ workspaceId, userId, enabled, canWrite, fallbackStyle }) {
  const key = enabled && workspaceId ? String(workspaceId) : null;
  const fallbackStyleRef = useRef(fallbackStyle);
  fallbackStyleRef.current = fallbackStyle;
  const [state, setState] = useState({ key: null, status: 'idle', value: DEFAULTS });
  const valueRef = useRef(DEFAULTS);
  const saveQueueRef = useRef(Promise.resolve());

  useEffect(() => {
    if (!key || !userId) {
      valueRef.current = DEFAULTS;
      setState({ key, status: 'idle', value: DEFAULTS });
      return undefined;
    }

    let active = true;
    let receivedRealtime = false;
    const fallback = () => normalize({ plan_style: canWrite ? fallbackStyleRef.current : DEFAULTS.plan_style });
    valueRef.current = fallback();
    setState({ key, status: 'loading', value: valueRef.current });

    const unsubscribe = subscribeWorkspaceSchedulePreferences(key, (row) => {
      receivedRealtime = true;
      if (row) {
        valueRef.current = normalize(row, fallbackStyleRef.current);
        setState({ key, status: 'ready', value: valueRef.current });
      }
    });

    (async () => {
      const result = await getWorkspaceSchedulePreferences(key);
      if (!active || receivedRealtime) return;
      if (result.data) {
        valueRef.current = normalize(result.data, fallbackStyleRef.current);
        setState({ key, status: 'ready', value: valueRef.current });
        return;
      }
      if (result.missing) {
        valueRef.current = fallback();
        setState({ key, status: 'missing', value: valueRef.current });
        return;
      }
      if (result.error) {
        valueRef.current = fallback();
        setState({ key, status: 'error', value: valueRef.current });
        return;
      }
      if (!canWrite) {
        valueRef.current = DEFAULTS;
        setState({ key, status: 'ready', value: DEFAULTS });
        return;
      }

      // Seed the shared row from the Space writer's existing algorithm choice.
      const initial = fallback();
      const saved = await saveWorkspaceSchedulePreferences(key, userId, initial);
      if (!active || receivedRealtime) return;
      if (saved.data) {
        valueRef.current = normalize(saved.data, initial.plan_style);
        setState({ key, status: 'ready', value: valueRef.current });
      } else {
        valueRef.current = initial;
        setState({ key, status: saved.missing ? 'missing' : 'error', value: initial });
      }
    })();

    return () => {
      active = false;
      unsubscribe();
    };
  }, [key, userId, canWrite]);

  const current = state.key === key ? state.value : (canWrite ? normalize({ plan_style: fallbackStyle }) : DEFAULTS);
  if (state.key !== key) valueRef.current = current;
  const update = useCallback(async (patch) => {
    if (!key || !userId || !canWrite) return { error: null };
    const before = valueRef.current;
    const next = normalize({ ...before, ...patch }, fallbackStyleRef.current);
    valueRef.current = next;
    setState((previous) => ({ key, status: previous.key === key ? previous.status : 'loading', value: next }));
    if (state.status === 'missing') return { error: null, missing: true };

    const pending = saveQueueRef.current.then(() => saveWorkspaceSchedulePreferences(key, userId, valueRef.current));
    saveQueueRef.current = pending.catch(() => {});
    const saved = await pending;
    if (saved.data) {
      if (valueRef.current === next) {
        valueRef.current = normalize(saved.data, next.plan_style);
        setState({ key, status: 'ready', value: valueRef.current });
      }
      return { error: null };
    }
    if (saved.missing) {
      if (valueRef.current === next) setState({ key, status: 'missing', value: next });
      return { error: null, missing: true };
    }
    if (valueRef.current === next) {
      valueRef.current = before;
      setState({ key, status: 'error', value: before });
    }
    return { error: saved.error };
  }, [key, userId, canWrite, state.status]);

  return {
    value: current,
    status: state.key === key ? state.status : 'loading',
    update,
  };
}
