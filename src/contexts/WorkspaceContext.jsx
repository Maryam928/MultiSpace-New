import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { useT } from './LanguageContext';

// A suspended Space is frozen: read-only for everyone (owner included) until
// it is resumed. `my_role` keeps the real role; the database enforces this too.
function withFreeze(spaces) {
  return spaces.map((space) => ({
    ...space,
    is_readonly: space.my_role === 'viewer' || Boolean(space.is_suspended),
  }));
}
import {
  getMyWorkspaces,
  createWorkspace,
  updateWorkspace,
  seedDefaultWorkspaces,
  getLocalSuspendedSpaces,
  setSpaceSuspendedLocally,
  softDeleteWorkspace,
  restoreWorkspace,
} from '../services/workspaces.service';
import {
  adjustMyTaskEstimate,
  getAllTasksForUser,
  getTaskById,
  setTaskStatusForFocus,
  saveTaskFocusCheckpoint,
  finalizeTaskFocusSession,
} from '../services/tasks.service';
import {
  applyFinalizedFocusToTask,
  applyFocusCheckpointToTask,
} from '../features/focus/focusTracking';
import { getAllFilesForUser } from '../services/files.service';
import { listMySpacePreferences, setSpacePreference, setSpaceSuspendedShared } from '../services/spacePreferences.service';
import {
  hasSharedSuspension,
  isolatedSpaceIds,
  legacySuspensionsToMigrate,
  mergeSpacePreferences,
  planningExcludedSpaceIds,
  withoutSpaces,
} from '../lib/spacePreferences';
import { hasAssignees, personalTaskView, withAssignment } from '../lib/taskAssignees';
import { applyTaskChange } from '../lib/taskSave';
import { createLoadGuard } from '../lib/loadGuard';
import {
  ensureHiddenLoaded,
  getHiddenIds,
  getTrash,
  withoutTrashed,
  migrateLocalTrashOnce,
  processStorageCleanupJobs,
} from '../services/hiddenItems.service';
import { trashedTaskIds } from '../lib/trashFilter';
import { addTaskDependency, listTaskDependencies, removeTaskDependency } from '../services/planningLinks.service';
import { openPrerequisites } from '../lib/taskPrerequisites';
import { leaveSpace, listMyInvites, respondToInvite, getLocalSpaceRole, setLocalSpaceRole } from '../services/invites.service';

const WorkspaceContext = createContext(null);

export function WorkspaceProvider({ children }) {
  const { user, session } = useAuth();
  const { toast } = useToast();
  const { t, lang } = useT();
  const isAr = lang === 'ar';
  // False until the Space rows carry the shared suspension column (freeze migration).
  const sharedSuspensionRef = useRef(false);

  const [workspaces, setWorkspaces] = useState([]);
  const [tasks, setTasks] = useState([]);
  // Tasks to treat as missing (in the Trash, or inside a trashed Space): links to them are ignored.
  const [trashedTasks, setTrashedTasks] = useState(() => new Set());
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  // Which task waits for which. `userId`: whose links these are (null until they load).
  const [taskLinks, setTaskLinks] = useState({ userId: null, available: false, list: [] });
  const taskLinksRef = useRef(taskLinks.list);
  taskLinksRef.current = taskLinks.list;
  const [files, setFiles] = useState([]);
  const [incomingInvites, setIncomingInvites] = useState([]);
  const [invitesError, setInvitesError] = useState(false);
  const [loading, setLoading] = useState(true);
  // Whose data `tasks` currently holds (the focus timer waits for its owner's tasks).
  const [dataUserId, setDataUserId] = useState(null);
  const [error, setError] = useState(null);
  // SEC-03: a load that finishes after a sign-out, an account switch or a newer
  // load must not write its (other account's / older) rows into state.
  const loadGuardRef = useRef(null);
  if (!loadGuardRef.current) loadGuardRef.current = createLoadGuard();
  const liveUserIdRef = useRef(user?.id ?? null);
  liveUserIdRef.current = user?.id ?? null;
  // Whose rows the lists hold right now (cleared before another account's load).
  const shownUserIdRef = useRef(null);

  // Load workspaces, tasks, and files for the signed-in user
  const loadData = useCallback(async (isSilent = false) => {
    const guard = loadGuardRef.current;
    const token = guard.begin(user?.id);
    const isCurrent = () => guard.isCurrent(token, liveUserIdRef.current);
    if (!user?.id) {
      shownUserIdRef.current = null;
      setWorkspaces([]);
      setTasks([]);
      setTaskLinks({ userId: null, available: false, list: [] });
      setFiles([]);
      setIncomingInvites([]);
      setInvitesError(false);
      setDataUserId(null);
      setLoading(false);
      return;
    }

    if (shownUserIdRef.current !== user.id) {
      // Never show the previous account's lists while this account loads.
      shownUserIdRef.current = user.id;
      setWorkspaces([]);
      setTasks([]);
      setTaskLinks({ userId: null, available: false, list: [] });
      setFiles([]);
      setIncomingInvites([]);
      setInvitesError(false);
      setDataUserId(null);
      isSilent = false;
    }
    if (!isSilent) setLoading(true);
    setError(null);

    try {
      // Personal trash lives in the database now. Move this device's old
      // localStorage trash first (item by item, safely), then load hidden ids.
      await migrateLocalTrashOnce(user.id);
      await ensureHiddenLoaded(user.id, { force: true });

      const [wsRes, tasksRes, filesRes, invitesRes, prefsRes, linksRes] = await Promise.all([
        getMyWorkspaces(user.id),
        getAllTasksForUser(user.id),
        getAllFilesForUser(user.id),
        listMyInvites(),
        listMySpacePreferences(),
        listTaskDependencies(),
      ]);
      if (!isCurrent()) return;
      const prefRows = prefsRes?.data || null;

      if (wsRes.error) {
        console.error('Failed to load workspaces:', wsRes.error);
        setError(wsRes.error.message);
      } else {
        const trashSpaceIds = getHiddenIds('space');
        const legacySuspended = getLocalSuspendedSpaces();
        const visibleSpaces = (wsRes.data || [])
            .filter((w) => !trashSpaceIds.has(w.id) && !w.deleted_at && !w.is_archived)
            .map((workspace) => {
              const isOwner = workspace.user_id === user.id;
              // Legacy 'member' rows predate viewer/editor and were always
              // treated as read-only by the UI, so keep that meaning.
              const dbRole = workspace.role === 'member' ? 'viewer' : workspace.role;
              const assignedRole = isOwner
                ? 'owner'
                : (dbRole || getLocalSpaceRole(workspace.id, 'viewer'));
              return {
                ...workspace,
                my_role: assignedRole,
                is_readonly: assignedRole === 'viewer',
                view_permissions: workspace.view_permissions,
              };
            });
        // Suspend / Isolate are this person's own settings (never on the shared row).
        setWorkspaces(withFreeze(mergeSpacePreferences(visibleSpaces, prefRows, legacySuspended)));
        // Suspension is shared on the Space row once the freeze migration is in.
        sharedSuspensionRef.current = hasSharedSuspension(visibleSpaces);
        // Suspensions made before they were saved in the database lived only
        // in this browser: copy them over once, then forget the local copy.
        const toMove = legacySuspensionsToMigrate(visibleSpaces, legacySuspended, user.id);
        toMove.forEach((id) => {
          setSpaceSuspendedShared(id, true).then(({ data: moved, error: moveErr }) => {
            if (moveErr) return; // keep the local copy and try again next time
            setSpaceSuspendedLocally(id, false);
            if (liveUserIdRef.current !== token.userId) return;
            setWorkspaces((prev) => withFreeze(prev.map((w) => (String(w.id) === id
              ? { ...w, is_suspended: true, suspended_at: moved?.suspended_at || w.suspended_at || null }
              : w))));
          });
        });
        if (sharedSuspensionRef.current) {
          // Already stored on the Space rows: the old browser list is not needed.
          legacySuspended.filter((id) => !toMove.includes(String(id))).forEach((id) => setSpaceSuspendedLocally(id, false));
        }
      }

      if (invitesRes.error) {
        setInvitesError(true);
      } else {
        setIncomingInvites(invitesRes.data || []);
        setInvitesError(false);
      }

      if (tasksRes.data) {
        const visibleTasks = withoutTrashed('task', tasksRes.data);
        setTasks(visibleTasks);
        // Pages that keep their own list show the same rows, without a loading state.
        if (isSilent) window.dispatchEvent(new CustomEvent('ms:tasks-reloaded', { detail: { tasks: visibleTasks } }));
        setTrashedTasks(trashedTaskIds(tasksRes.data, getTrash()));
      }
      // A failed read keeps the links already known.
      if (!linksRes.error) setTaskLinks({ userId: user.id, available: !linksRes.missing, list: linksRes.data });
      if (filesRes.data) {
        setFiles(withoutTrashed('file', filesRes.data));
      }
      // Retry any pending Storage removals in the background (durable outbox).
      processStorageCleanupJobs().catch(() => {});
    } catch (err) {
      if (!isCurrent()) return;
      console.error('Unexpected error loading space data:', err);
      setError(err.message || 'Failed to load workspaces');
    } finally {
      // A stale load leaves loading/dataUserId to the load that replaced it.
      if (isCurrent()) {
        setDataUserId(user.id);
        setLoading(false);
      }
    }
  }, [user?.id]);

  useEffect(() => {
    loadData();
  }, [loadData, session]);

  useEffect(() => {
    if (!user?.id || !supabase) return undefined;
    const announceChange = (detail) => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ms:shared-visibility-changed', { detail }));
      }
    };
    const handleItemVisibility = (payload) => {
      const row = payload.new || {};
      loadData(true);
      announceChange({
        kind: row.task_id ? 'task' : 'file',
        id: row.task_id || row.file_id,
        hidden: Boolean(row.is_hidden),
        workspaceId: row.workspace_id,
      });
    };
    // Task changes arrive in bursts (a save touches a task more than once): wait a moment,
    // then read only those tasks. More than a few at once = read the whole list.
    const pendingTasks = new Map();
    let taskTimer = null;
    let active = true;
    const flushTasks = async () => {
      taskTimer = null;
      const batch = [...pendingTasks];
      pendingTasks.clear();
      if (batch.length > 10) { loadData(true); return; }
      await Promise.all(batch.map(async ([id, deleted]) => {
        const res = deleted ? { data: null } : await getTaskById(id);
        // "No row" = deleted, moved to the Trash or no longer shared with me.
        if (!active || (res.error && res.error.code !== 'PGRST116')) return;
        const task = res.data && withoutTrashed('task', [res.data])[0];
        const detail = { id, task: task || null, deleted: !task };
        setTasks((prev) => applyTaskChange(prev, detail));
        window.dispatchEvent(new CustomEvent('ms:task-changed', { detail }));
      }));
    };
    const handleTask = (payload) => {
      const id = payload.new?.id || payload.old?.id;
      if (!id) return;
      pendingTasks.set(String(id), payload.eventType === 'DELETE');
      clearTimeout(taskTimer);
      taskTimer = setTimeout(flushTasks, 800);
    };
    // On its own channel: a database that does not send task changes yet refuses the whole
    // channel, and the ones below must keep working.
    const taskChannel = supabase
      .channel(`live-tasks:${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, handleTask)
      .subscribe();
    const channel = supabase
      .channel(`shared-visibility:${user.id}`)
      .on('postgres_changes', {
        // Deletions cannot be filtered by the server: only the key columns are sent.
        event: 'DELETE', schema: 'public', table: 'workspace_members',
      }, (payload) => {
        if (payload.old?.user_id === user.id) loadData(true);
      })
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'workspace_members',
        filter: `user_id=eq.${user.id}`,
      }, () => {
        // An owner may change this user's role or Viewer section access. Reload
        // the shared Space metadata and visible content so the new access takes
        // effect without requiring a manual refresh.
        loadData(true);
      })
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'workspace_item_visibility',
      }, handleItemVisibility)
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'workspace_item_visibility',
      }, handleItemVisibility)
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'workspaces',
      }, (payload) => {
        const row = payload.new || {};
        if (!row.id) return;
        loadData(true);
        announceChange({ kind: 'space', id: row.id, workspaceId: row.id, hidden: Boolean(row.is_archived) });
      })
      .subscribe();
    return () => { active = false; clearTimeout(taskTimer); supabase.removeChannel(taskChannel); supabase.removeChannel(channel); };
  }, [user?.id, loadData]);

  // A live message can be missed (sleep, no network): read again when the person comes back.
  const lastCatchUpRef = useRef(Date.now());
  useEffect(() => {
    if (!user?.id) return undefined;
    const catchUp = () => {
      if (document.visibilityState === 'hidden' || navigator.onLine === false) return;
      if (Date.now() - lastCatchUpRef.current < 30 * 1000) return;
      lastCatchUpRef.current = Date.now();
      loadData(true);
    };
    const onOnline = () => { lastCatchUpRef.current = 0; catchUp(); };
    window.addEventListener('focus', catchUp);
    document.addEventListener('visibilitychange', catchUp);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('focus', catchUp);
      document.removeEventListener('visibilitychange', catchUp);
      window.removeEventListener('online', onOnline);
    };
  }, [user?.id, loadData]);

  // Create a new space
  const createSpace = useCallback(
    async ({ name, description, icon, color, type }) => {
      if (!user?.id) return { data: null, error: new Error(t('ui.you_must_be_logged_in_to_create_a_space')) };

      const trimmedName = (name || '').trim();
      if (!trimmedName) {
        const err = new Error(t('ui.space_name_is_required'));
        return { data: null, error: err };
      }

      const { data, error: apiErr } = await createWorkspace({
        userId: user.id,
        name: trimmedName,
        description,
        icon,
        color,
        type,
      });

      if (apiErr) {
        toast({
          title: t('ui.could_not_create_space'),
          description: apiErr.message || (isAr ? 'راجع البيانات وحاول مرة أخرى.' : 'Please check your inputs and try again.'),
          type: 'error',
        });
        return { data: null, error: apiErr };
      }

      setWorkspaces((prev) => [...prev, { ...data, my_role: 'owner' }]);
      toast({
        title: t('ui.space_created'),
        description: isAr ? `«${data.name}» جاهزة للاستخدام.` : `“${data.name}” is ready to use.`,
        type: 'success',
      });
      return { data, error: null };
    },
    [user?.id, toast, t, isAr],
  );

  // Suspend (freeze for every member) / Resume. Owner only. Isolation is untouched.
  const setSpaceSuspended = useCallback(
    async (workspaceId, suspended) => {
      if (!user?.id) return { data: null, error: new Error(t('ui.you_must_be_logged_in')) };
      let suspendedAt = suspended ? new Date().toISOString() : null;
      if (sharedSuspensionRef.current) {
        const { data: frozen, error: prefErr } = await setSpaceSuspendedShared(workspaceId, suspended);
        suspendedAt = frozen?.suspended_at || null;
        if (prefErr) {
          toast({ title: t('spacePrefs.error'), description: prefErr.message, type: 'error' });
          return { data: null, error: prefErr };
        }
        setSpaceSuspendedLocally(workspaceId, false);
      } else {
        // Database table not there yet: keep the old browser-only behavior.
        setSpaceSuspendedLocally(workspaceId, suspended);
      }
      setWorkspaces((prev) => withFreeze(prev.map((w) => (w.id === workspaceId ? { ...w, is_suspended: suspended, suspended_at: suspended ? suspendedAt : null } : w))));
      toast({
        title: t(suspended ? 'spacePrefs.suspended' : 'spacePrefs.resumed'),
        description: t(suspended ? 'spacePrefs.suspendedHint' : 'spacePrefs.resumedHint'),
        type: 'success',
      });
      return { data: { id: workspaceId, is_suspended: suspended }, error: null };
    },
    [user?.id, toast, t],
  );

  // Isolate / Remove isolation for this person. Suspension is left as it is.
  const setSpaceIsolated = useCallback(
    async (workspaceId, isolated) => {
      if (!user?.id) return { data: null, error: new Error(t('ui.you_must_be_logged_in')) };
      const { error: prefErr } = await setSpacePreference(workspaceId, { isolated });
      if (prefErr) {
        toast({ title: t('spacePrefs.error'), description: prefErr.message, type: 'error' });
        return { data: null, error: prefErr };
      }
      setWorkspaces((prev) => prev.map((w) => (w.id === workspaceId ? { ...w, is_isolated: isolated } : w)));
      toast({
        title: t(isolated ? 'spacePrefs.isolated' : 'spacePrefs.unisolated'),
        description: t(isolated ? 'spacePrefs.isolatedHint' : 'spacePrefs.unisolatedHint'),
        type: 'success',
      });
      return { data: { id: workspaceId, is_isolated: isolated }, error: null };
    },
    [user?.id, toast, t],
  );

  // Update an existing space
  const updateSpace = useCallback(
    async (workspaceId, patch) => {
      if (!user?.id) return { data: null, error: new Error(t('ui.you_must_be_logged_in')) };

      // Suspend / Resume always goes through the shared, owner-only path.
      if (patch.is_suspended !== undefined) {
        const { is_suspended: nextSuspended, ...rest } = patch;
        const suspendRes = await setSpaceSuspended(workspaceId, Boolean(nextSuspended));
        if (suspendRes.error || Object.keys(rest).length === 0) return suspendRes;
        patch = rest;
      }

      const { data, error: apiErr } = await updateWorkspace(workspaceId, user.id, patch);

      if (apiErr) {
        toast({
          title: t('spaces.toast.updateFailed'),
          description: apiErr.message || t('spaces.toast.updateFailedHint'),
          type: 'error',
        });
        return { data: null, error: apiErr };
      }

      const updatedRecord = data ? { ...data } : {};

      setWorkspaces((prev) =>
        prev.map((w) =>
          w.id === workspaceId
            ? { ...w, ...updatedRecord, my_role: w.my_role || 'owner' }
            : w,
        ),
      );
      toast({
        title: t('spaces.toast.updated'),
        description: t('spaces.toast.updatedHint'),
        type: 'success',
      });
      return { data: { ...data, ...updatedRecord }, error: null };
    },
    [user?.id, toast, t, setSpaceSuspended],
  );

  // Soft delete a space
  const deleteSpace = useCallback(
    async (workspaceId) => {
      if (!user?.id) return { error: new Error(t('ui.you_must_be_logged_in')) };

      const target = workspaces.find((w) => w.id === workspaceId);
      const spaceName = target?.name || 'Space';

      const apiRes = await softDeleteWorkspace(target || { id: workspaceId, name: spaceName }, user.id);
      const apiErr = apiRes.error;

      if (apiErr) {
        toast({
          title: t('ui.could_not_delete_space'),
          description: apiErr.message || 'Failed to remove space.',
          type: 'error',
        });
        return { error: apiErr };
      }

      setWorkspaces((prev) => prev.filter((w) => w.id !== workspaceId));
      if (apiRes.shared) {
        setTasks((prev) => prev.filter((task) => task.workspace_id !== workspaceId));
        setFiles((prev) => prev.filter((file) => file.workspace_id !== workspaceId));
      }

      toast({
        title: t('ui.space_moved_to_trash'),
        description: apiRes.shared
          ? (isAr ? `تم إخفاء «${spaceName}» عن كل الأعضاء، ويمكن استرجاعها من سلة المهملات.` : `“${spaceName}” is hidden from all members and can be restored from your Trash.`)
          : (isAr ? `تم إخفاء «${spaceName}» من قائمتك فقط، وباقي الأعضاء ما زالوا يرونها.` : `“${spaceName}” is hidden for you. Other members still see it.`),
        type: 'info',
        action: {
          label: t('ui.undo'),
          onClick: async () => {
            await restoreWorkspace(workspaceId, user.id, { archived: Boolean(apiRes.shared) });
            await loadData(true);
            toast({ title: t('ui.space_restored'), type: 'success' });
          },
        },
      });
      return { error: null };
    },
    [user?.id, workspaces, toast, loadData, t, isAr],
  );

  const respondToSpaceInvite = useCallback(
    async (invite, accept) => {
      const { data: response, error: apiErr } = await respondToInvite(invite.id, accept);
      const isShareOnly = invite.role === 'share_only' || Boolean(response?.share_only);
      if (apiErr) {
        toast({
          title: t(accept ? 'invites.toast.acceptFailed' : 'invites.toast.declineFailed'),
          description: apiErr.message,
          type: 'error',
        });
        return { error: apiErr };
      }

      setIncomingInvites((prev) => prev.filter((item) => item.id !== invite.id));
      toast({
        title: t(accept ? 'invites.toast.accepted' : 'invites.toast.declined'),
        description: t(
          accept ? (isShareOnly ? 'invites.toast.copyReady' : 'invites.toast.canOpen') : 'invites.toast.declinedHint',
          { space: invite.space_name || '' },
        ),
        type: 'success',
      });

      if (accept && isShareOnly) {
        // A Share Only copy is the recipient's own Space: no shared role to remember.
        await loadData(true);
      } else if (accept) {
        // Retrieve role from invite metadata if present
        if (invite.role) {
          setLocalSpaceRole(invite.workspace_id, invite.role);
        } else {
          try {
            const rolesKey = `ms-invite-roles-${invite.workspace_id}`;
            const stored = JSON.parse(localStorage.getItem(rolesKey) || '{}');
            const myEmail = user?.email?.toLowerCase();
            if (myEmail && stored[myEmail]) {
              setLocalSpaceRole(invite.workspace_id, stored[myEmail]);
            }
          } catch {}
        }
        await loadData(true);
      }
      return { error: null, data: response };
    },
    [toast, t, loadData],
  );

  const leaveSharedSpace = useCallback(
    async (workspaceId) => {
      const target = workspaces.find((w) => w.id === workspaceId);
      const { error: apiErr } = await leaveSpace(workspaceId);
      if (apiErr) {
        toast({
          title: t('ui.could_not_leave_space'),
          description: apiErr.message,
          type: 'error',
        });
        return { error: apiErr };
      }

      setWorkspaces((prev) => prev.filter((w) => w.id !== workspaceId));
      setTasks((prev) => prev.filter((t) => t.workspace_id !== workspaceId));
      setFiles((prev) => prev.filter((f) => f.workspace_id !== workspaceId));
      toast({
        title: t('ui.you_left_the_space'),
        description: target?.name ? (isAr ? `لم تعد «${target.name}» في قائمتك.` : `“${target.name}” is no longer in your list.`) : (isAr ? 'تمت إزالة المساحة من قائمتك.' : 'The space was removed from your list.'),
        type: 'success',
      });
      return { error: null };
    },
    [workspaces, toast, t, isAr],
  );

  // Seed default starter spaces
  const seedStarterSpaces = useCallback(async () => {
    if (!user?.id) return { data: [], error: null };
    setLoading(true);
    const { data, error: apiErr } = await seedDefaultWorkspaces(user.id);
    if (apiErr) {
      toast({
        title: t('ui.failed_to_create_starter_spaces'),
        description: apiErr.message,
        type: 'error',
      });
      setLoading(false);
      return { data: null, error: apiErr };
    }

    setWorkspaces((data || []).map((workspace) => ({ ...workspace, my_role: 'owner' })));
    setLoading(false);
    toast({
      title: t('ui.starter_spaces_created'),
      description: t('ui.study_coding_work_and_personal_spaces_were_set_u'),
      type: 'success',
    });
    return { data, error: null };
  }, [user?.id, toast]);

  // Calculate live usage for a given space id
  const getUsageFor = useCallback(
    (spaceId) => {
      const spaceTasks = spaceId ? tasks.filter((t) => t.workspace_id === spaceId) : tasks;
      const spaceFiles = spaceId ? files.filter((f) => f.workspace_id === spaceId) : files;

      const activeTasks = spaceTasks.filter((t) => t.status !== 'cancelled');
      const todo = spaceTasks.filter((t) => t.status === 'todo').length;
      const inProgress = spaceTasks.filter((t) => t.status === 'in_progress').length;
      const done = spaceTasks.filter((t) => t.status === 'done').length;
      const cancelled = spaceTasks.filter((t) => t.status === 'cancelled').length;

      const plannedMinutes = activeTasks.reduce((s, t) => s + (t.estimated_minutes || 0), 0);
      const completedMinutes = spaceTasks
        .filter((t) => t.status === 'done')
        .reduce((s, t) => s + (t.estimated_minutes || 0), 0);

      const filesBytes = spaceFiles.reduce((s, f) => s + (f.file_size || 0), 0);
      const now = new Date();
      const overdue = spaceTasks.filter(
        (t) => t.deadline && t.status !== 'done' && t.status !== 'cancelled' && new Date(t.deadline) < now,
      ).length;

      return {
        workspace_id: spaceId,
        tasks_total: spaceTasks.length,
        todo,
        in_progress: inProgress,
        done,
        cancelled,
        planned_minutes: plannedMinutes,
        completed_minutes: completedMinutes,
        files_count: spaceFiles.length,
        files_bytes: filesBytes,
        vault_bytes: 0,
        overdue,
      };
    },
    [tasks, files],
  );

  const getSpace = useCallback(
    (spaceId) => {
      return workspaces.find((w) => w.id === spaceId) || null;
    },
    [workspaces],
  );

  const broadcastTaskFocusUpdate = useCallback((task) => {
    if (!task?.id) return;
    try {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(
          new CustomEvent('ms:task-focus-updated', {
            detail: { taskId: task.id, task },
          }),
        );
      }
    } catch {}
  }, []);

  /** Adds time to MY part of a task (or takes it off) and shows the fresh task everywhere. */
  const adjustTaskEstimate = useCallback(async (taskId, deltaMinutes) => {
    const res = await adjustMyTaskEstimate(taskId, deltaMinutes);
    if (res.data) {
      const detail = { id: res.data.id, task: res.data, deleted: false };
      setTasks((prev) => applyTaskChange(prev, detail));
      broadcastTaskFocusUpdate(res.data);
      try { window.dispatchEvent(new CustomEvent('ms:task-changed', { detail })); } catch { /* no window */ }
    }
    return res;
  }, [broadcastTaskFocusUpdate]);

  const addDependency = useCallback(async (link) => {
    const res = await addTaskDependency(link);
    if (res.data) setTaskLinks((old) => ({ ...old, list: [...old.list, res.data] }));
    return res;
  }, []);
  const removeDependency = useCallback(async (taskId, dependsOnTaskId) => {
    const res = await removeTaskDependency(taskId, dependsOnTaskId);
    if (!res.error) {
      setTaskLinks((old) => ({ ...old, list: old.list.filter((d) => !(d.task_id === taskId && d.depends_on_task_id === dependsOnTaskId)) }));
    }
    return res;
  }, []);
  /** The open tasks this one waits for: while there are any it can't be started or finished. */
  const getOpenPrerequisites = useCallback((taskId) => openPrerequisites(taskId, taskLinksRef.current, tasksRef.current), []);

  // Transition a linked To Do task to 'in_progress' when starting/resuming focus.
  const startTaskFocusSession = useCallback(
    async (taskId, focusMeta = {}) => {
      if (!taskId) return { data: null, error: null };
      const currentTask = tasksRef.current.find((t) => String(t.id) === String(taskId));
      // On a shared task only MY part counts; a task I'm not assigned to never changes.
      const mine = currentTask ? personalTaskView(currentTask, user?.id) : null;
      if (!currentTask || !mine || mine.status === 'done' || mine.status === 'cancelled' || currentTask.status === 'cancelled') {
        return { data: currentTask || null, error: null };
      }
      if (mine.status === 'in_progress') {
        return { data: currentTask, error: null };
      }

      const optimistic = hasAssignees(currentTask)
        ? withAssignment(currentTask, user?.id, { status: 'in_progress' })
        : { ...currentTask, status: 'in_progress' };
      setTasks((prev) => prev.map((t) => (t.id === currentTask.id ? optimistic : t)));
      broadcastTaskFocusUpdate(optimistic);

      const res = await setTaskStatusForFocus(currentTask.id, user?.id, 'in_progress', currentTask, focusMeta);
      if (res.error || res.skipped) {
        setTasks((prev) => prev.map((t) => (t.id === currentTask.id ? currentTask : t)));
        broadcastTaskFocusUpdate(currentTask);
        return res;
      }

      const finalTask = res.data ? { ...currentTask, ...res.data } : optimistic;
      setTasks((prev) => prev.map((t) => (t.id === currentTask.id ? finalTask : t)));
      broadcastTaskFocusUpdate(finalTask);
      return { data: finalTask, error: null };
    },
    [user?.id, broadcastTaskFocusUpdate],
  );

  // Save Pause checkpoint to focus_seconds WITHOUT deducting estimated_minutes or leaving in_progress.
  const saveFocusCheckpoint = useCallback(
    async (taskId, deltaSeconds, focusMeta = {}) => {
      const delta = Math.max(0, Math.round(Number(deltaSeconds) || 0));
      if (!taskId || delta <= 0) return { data: null, error: null, addedSeconds: 0 };

      const currentTask = tasksRef.current.find((t) => String(t.id) === String(taskId));
      if (!currentTask) return { data: null, error: null, deleted: true, addedSeconds: 0 };

      const shared = hasAssignees(currentTask) && currentTask.assignees.length > 1;
      const optimistic = shared ? currentTask : applyFocusCheckpointToTask(currentTask, delta);
      setTasks((prev) => prev.map((t) => (t.id === currentTask.id ? optimistic : t)));
      broadcastTaskFocusUpdate(optimistic);

      const res = await saveTaskFocusCheckpoint(currentTask.id, user?.id, delta, currentTask, focusMeta);
      if (res.error || res.skipped) {
        setTasks((prev) => prev.map((t) => (t.id === currentTask.id ? currentTask : t)));
        broadcastTaskFocusUpdate(currentTask);
        return res;
      }
      if (res.deleted) {
        return res;
      }

      const finalTask = res.data ? { ...currentTask, ...res.data } : optimistic;
      setTasks((prev) => prev.map((t) => (t.id === currentTask.id ? finalTask : t)));
      broadcastTaskFocusUpdate(finalTask);
      return { ...res, data: finalTask };
    },
    [user?.id, broadcastTaskFocusUpdate],
  );

  // Finalize a focus session (Stop/Complete/Skip/Reset/Switch): deduct estimated_minutes, update status, log history.
  const finalizeFocusSession = useCallback(
    async (finalizedFocus) => {
      if (!finalizedFocus?.taskId) return { data: null, error: null, recorded: false };

      const currentTask = tasksRef.current.find((t) => String(t.id) === String(finalizedFocus.taskId));
      if (!currentTask) {
        // Not in this list: deleted, hidden, or no longer shared. The database knows which;
        // a deleted task leaves no record, anything the person can still see keeps the time.
        return finalizeTaskFocusSession(finalizedFocus, user?.id);
      }

      // Shared tasks wait for the database: only it knows everyone's progress.
      const shared = hasAssignees(currentTask) && currentTask.assignees.length > 1;
      const applied = shared ? currentTask : applyFinalizedFocusToTask(currentTask, finalizedFocus).task;
      // The time counts, but it can't finish a task that still waits for another one.
      const optimisticTask = applied.status === 'done' && currentTask.status !== 'done' && getOpenPrerequisites(currentTask.id).length
        ? { ...applied, status: 'todo', completed_at: null }
        : applied;
      setTasks((prev) => prev.map((t) => (t.id === currentTask.id ? optimisticTask : t)));
      broadcastTaskFocusUpdate(optimisticTask);

      const res = await finalizeTaskFocusSession(finalizedFocus, user?.id, currentTask);
      if (res.error || res.skipped) {
        setTasks((prev) => prev.map((t) => (t.id === currentTask.id ? currentTask : t)));
        broadcastTaskFocusUpdate(currentTask);
        return res;
      }
      if (res.deleted) {
        return res;
      }

      const finalTask = res.data ? { ...optimisticTask, ...res.data } : optimisticTask;
      setTasks((prev) => prev.map((t) => (t.id === currentTask.id ? finalTask : t)));
      broadcastTaskFocusUpdate(finalTask);
      return { ...res, data: finalTask };
    },
    [user?.id, broadcastTaskFocusUpdate, getOpenPrerequisites],
  );

  // Global views (not the Space pages) leave out this person's isolated
  // Spaces; global planning also leaves out suspended ones.
  const isolatedIds = useMemo(() => isolatedSpaceIds(workspaces), [workspaces]);
  const planningExcludedIds = useMemo(() => planningExcludedSpaceIds(workspaces), [workspaces]);
  const globalTasks = useMemo(() => withoutSpaces(tasks, isolatedIds), [tasks, isolatedIds]);
  const planningTasks = useMemo(() => withoutSpaces(tasks, planningExcludedIds), [tasks, planningExcludedIds]);

  const value = useMemo(
    () => ({
      workspaces,
      loading,
      error,
      refreshWorkspaces: loadData,
      createSpace,
      updateSpace,
      deleteSpace,
      seedStarterSpaces,
      getSpace,
      getUsageFor,
      tasks,
      trashedTasks,
      globalTasks,
      planningTasks,
      isolatedIds,
      planningExcludedIds,
      setSpaceSuspended,
      setSpaceIsolated,
      files,
      incomingInvites,
      invitesError,
      respondToSpaceInvite,
      leaveSharedSpace,
      startTaskFocusSession,
      saveFocusCheckpoint,
      finalizeFocusSession,
      dataUserId,
      taskLinks,
      addDependency,
      removeDependency,
      getOpenPrerequisites,
      adjustTaskEstimate,
    }),
    [workspaces, loading, error, loadData, createSpace, updateSpace, deleteSpace, seedStarterSpaces, getSpace, getUsageFor, tasks, trashedTasks, globalTasks, planningTasks, isolatedIds, planningExcludedIds, setSpaceSuspended, setSpaceIsolated, files, incomingInvites, invitesError, respondToSpaceInvite, leaveSharedSpace, startTaskFocusSession, saveFocusCheckpoint, finalizeFocusSession, dataUserId, taskLinks, addDependency, removeDependency, getOpenPrerequisites, adjustTaskEstimate],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspaces() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspaces must be used within a WorkspaceProvider');
  }
  return ctx;
}
