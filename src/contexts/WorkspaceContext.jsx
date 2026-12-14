import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import {
  getMyWorkspaces,
  createWorkspace,
  updateWorkspace,
  seedDefaultWorkspaces,
  isSpaceSuspendedLocally,
  setSpaceSuspendedLocally,
  softDeleteWorkspace,
  restoreWorkspace,
} from '../services/workspaces.service';
import {
  getAllTasksForUser,
  setTaskStatusForFocus,
  saveTaskFocusCheckpoint,
  finalizeTaskFocusSession,
} from '../services/tasks.service';
import {
  applyFinalizedFocusToTask,
  applyFocusCheckpointToTask,
} from '../features/focus/focusTracking';
import { getAllFilesForUser } from '../services/files.service';
import { hasAssignees, personalTaskView, withAssignment } from '../lib/taskAssignees';
import {
  ensureHiddenLoaded,
  getHiddenIds,
  migrateLocalTrashOnce,
  processStorageCleanupJobs,
} from '../services/hiddenItems.service';
import { leaveSpace, listMyInvites, respondToInvite, getLocalSpaceRole, setLocalSpaceRole } from '../services/invites.service';

const WorkspaceContext = createContext(null);

export function WorkspaceProvider({ children }) {
  const { user, session } = useAuth();
  const { toast } = useToast();

  const [workspaces, setWorkspaces] = useState([]);
  const [tasks, setTasks] = useState([]);
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const [files, setFiles] = useState([]);
  const [incomingInvites, setIncomingInvites] = useState([]);
  const [invitesError, setInvitesError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Load workspaces, tasks, and files for the signed-in user
  const loadData = useCallback(async (isSilent = false) => {
    if (!user?.id) {
      setWorkspaces([]);
      setTasks([]);
      setFiles([]);
      setIncomingInvites([]);
      setInvitesError(false);
      setLoading(false);
      return;
    }

    if (!isSilent) setLoading(true);
    setError(null);

    try {
      // Personal trash lives in the database now. Move this device's old
      // localStorage trash first (item by item, safely), then load hidden ids.
      await migrateLocalTrashOnce(user.id);
      await ensureHiddenLoaded(user.id, { force: true });

      const [wsRes, tasksRes, filesRes, invitesRes] = await Promise.all([
        getMyWorkspaces(user.id),
        getAllTasksForUser(user.id),
        getAllFilesForUser(user.id),
        listMyInvites(),
      ]);

      if (wsRes.error) {
        console.error('Failed to load workspaces:', wsRes.error);
        setError(wsRes.error.message);
      } else {
        const trashSpaceIds = getHiddenIds('space');
        setWorkspaces(
          (wsRes.data || [])
            .filter((w) => !trashSpaceIds.has(w.id) && !w.deleted_at && !w.is_archived)
            .map((workspace) => {
              const isOwner = workspace.user_id === user.id;
              // Legacy 'member' rows predate viewer/editor and were always
              // treated as read-only by the UI, so keep that meaning.
              const dbRole = workspace.role === 'member' ? 'viewer' : workspace.role;
              const assignedRole = isOwner
                ? 'owner'
                : (dbRole || getLocalSpaceRole(workspace.id, 'viewer'));
              const isSuspended = workspace.is_suspended || isSpaceSuspendedLocally(workspace.id);
              return {
                ...workspace,
                is_suspended: Boolean(isSuspended),
                my_role: assignedRole,
                is_readonly: assignedRole === 'viewer',
                view_permissions: workspace.view_permissions,
              };
            }),
        );
      }

      if (invitesRes.error) {
        setInvitesError(true);
      } else {
        setIncomingInvites(invitesRes.data || []);
        setInvitesError(false);
      }

      if (tasksRes.data) {
        const trashTaskIds = getHiddenIds('task');
        setTasks(tasksRes.data.filter((t) => !trashTaskIds.has(t.id)));
      }
      if (filesRes.data) {
        const trashFileIds = getHiddenIds('file');
        setFiles(filesRes.data.filter((f) => !trashFileIds.has(f.id)));
      }
      // Retry any pending Storage removals in the background (durable outbox).
      processStorageCleanupJobs().catch(() => {});
    } catch (err) {
      console.error('Unexpected error loading space data:', err);
      setError(err.message || 'Failed to load workspaces');
    } finally {
      setLoading(false);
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
    const channel = supabase
      .channel(`shared-visibility:${user.id}`)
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
    return () => { supabase.removeChannel(channel); };
  }, [user?.id, loadData]);

  // Create a new space
  const createSpace = useCallback(
    async ({ name, description, icon, color, type }) => {
      if (!user?.id) return { data: null, error: new Error('You must be logged in to create a space') };

      const trimmedName = (name || '').trim();
      if (!trimmedName) {
        const err = new Error('Space name is required');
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
          title: 'Could not create space',
          description: apiErr.message || 'Please check your inputs and try again.',
          type: 'error',
        });
        return { data: null, error: apiErr };
      }

      setWorkspaces((prev) => [...prev, { ...data, my_role: 'owner' }]);
      toast({
        title: 'Space created',
        description: `“${data.name}” is ready to use.`,
        type: 'success',
      });
      return { data, error: null };
    },
    [user?.id, toast],
  );

  // Update an existing space
  const updateSpace = useCallback(
    async (workspaceId, patch) => {
      if (!user?.id) return { data: null, error: new Error('You must be logged in') };

      const { data, error: apiErr } = await updateWorkspace(workspaceId, user.id, patch);

      if (apiErr) {
        toast({
          title: 'Could not update space',
          description: apiErr.message || 'Failed to save changes.',
          type: 'error',
        });
        return { data: null, error: apiErr };
      }

      const updatedRecord = data ? { ...data } : {};
      if (patch.is_suspended !== undefined) {
        updatedRecord.is_suspended = Boolean(patch.is_suspended);
        setSpaceSuspendedLocally(workspaceId, Boolean(patch.is_suspended));
      }

      setWorkspaces((prev) =>
        prev.map((w) =>
          w.id === workspaceId
            ? { ...w, ...updatedRecord, my_role: w.my_role || 'owner' }
            : w,
        ),
      );
      toast({
        title: patch.is_suspended !== undefined
          ? (patch.is_suspended ? 'Space suspended' : 'Space resumed')
          : 'Space updated',
        description: patch.is_suspended !== undefined
          ? (patch.is_suspended
              ? 'This space has been suspended (Process State: Suspended).'
              : 'This space is active and ready for focus.')
          : 'Your changes have been saved.',
        type: 'success',
      });
      return { data: { ...data, ...updatedRecord }, error: null };
    },
    [user?.id, toast],
  );

  // Soft delete a space
  const deleteSpace = useCallback(
    async (workspaceId) => {
      if (!user?.id) return { error: new Error('You must be logged in') };

      const target = workspaces.find((w) => w.id === workspaceId);
      const spaceName = target?.name || 'Space';

      const apiRes = await softDeleteWorkspace(target || { id: workspaceId, name: spaceName }, user.id);
      const apiErr = apiRes.error;

      if (apiErr) {
        toast({
          title: 'Could not delete space',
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
        title: 'Space moved to trash',
        description: apiRes.shared
          ? `“${spaceName}” is hidden from all members and can be restored from your Trash.`
          : `“${spaceName}” is hidden for you. Other members still see it.`,
        type: 'info',
        action: {
          label: 'Undo',
          onClick: async () => {
            await restoreWorkspace(workspaceId, user.id, { archived: Boolean(apiRes.shared) });
            await loadData(true);
            toast({ title: 'Space restored', type: 'success' });
          },
        },
      });
      return { error: null };
    },
    [user?.id, workspaces, toast, loadData],
  );

  const respondToSpaceInvite = useCallback(
    async (invite, accept) => {
      const { error: apiErr } = await respondToInvite(invite.id, accept);
      if (apiErr) {
        toast({
          title: accept ? 'Could not accept invite' : 'Could not decline invite',
          description: apiErr.message,
          type: 'error',
        });
        return { error: apiErr };
      }

      setIncomingInvites((prev) => prev.filter((item) => item.id !== invite.id));
      toast({
        title: accept ? 'Invite accepted' : 'Invite declined',
        description: accept
          ? `You can now open “${invite.space_name}”.`
          : `You declined the invite to “${invite.space_name}”.`,
        type: 'success',
      });

      if (accept) {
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
      return { error: null };
    },
    [toast, loadData],
  );

  const leaveSharedSpace = useCallback(
    async (workspaceId) => {
      const target = workspaces.find((w) => w.id === workspaceId);
      const { error: apiErr } = await leaveSpace(workspaceId);
      if (apiErr) {
        toast({
          title: 'Could not leave space',
          description: apiErr.message,
          type: 'error',
        });
        return { error: apiErr };
      }

      setWorkspaces((prev) => prev.filter((w) => w.id !== workspaceId));
      setTasks((prev) => prev.filter((t) => t.workspace_id !== workspaceId));
      setFiles((prev) => prev.filter((f) => f.workspace_id !== workspaceId));
      toast({
        title: 'You left the space',
        description: target?.name ? `“${target.name}” is no longer in your list.` : 'The space was removed from your list.',
        type: 'success',
      });
      return { error: null };
    },
    [workspaces, toast],
  );

  // Seed default starter spaces
  const seedStarterSpaces = useCallback(async () => {
    if (!user?.id) return { data: [], error: null };
    setLoading(true);
    const { data, error: apiErr } = await seedDefaultWorkspaces(user.id);
    if (apiErr) {
      toast({
        title: 'Failed to create starter spaces',
        description: apiErr.message,
        type: 'error',
      });
      setLoading(false);
      return { data: null, error: apiErr };
    }

    setWorkspaces((data || []).map((workspace) => ({ ...workspace, my_role: 'owner' })));
    setLoading(false);
    toast({
      title: 'Starter spaces created',
      description: 'Study, Coding, Work, and Personal spaces were set up for you.',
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

  // Transition a linked To Do task to 'in_progress' when starting/resuming focus.
  const startTaskFocusSession = useCallback(
    async (taskId) => {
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

      const res = await setTaskStatusForFocus(currentTask.id, user?.id, 'in_progress', currentTask);
      if (res.error) {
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
    async (taskId, deltaSeconds) => {
      const delta = Math.max(0, Math.round(Number(deltaSeconds) || 0));
      if (!taskId || delta <= 0) return { data: null, error: null, addedSeconds: 0 };

      const currentTask = tasksRef.current.find((t) => String(t.id) === String(taskId));
      if (!currentTask) return { data: null, error: null, deleted: true, addedSeconds: 0 };

      const shared = hasAssignees(currentTask) && currentTask.assignees.length > 1;
      const optimistic = shared ? currentTask : applyFocusCheckpointToTask(currentTask, delta);
      setTasks((prev) => prev.map((t) => (t.id === currentTask.id ? optimistic : t)));
      broadcastTaskFocusUpdate(optimistic);

      const res = await saveTaskFocusCheckpoint(currentTask.id, user?.id, delta, currentTask);
      if (res.error) {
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
        // Task was deleted while session was active — clean up safely without creating orphaned records.
        return { data: null, error: null, deleted: true, recorded: false };
      }

      // Shared tasks wait for the database: only it knows everyone's progress.
      const shared = hasAssignees(currentTask) && currentTask.assignees.length > 1;
      const optimisticTask = shared ? currentTask : applyFinalizedFocusToTask(currentTask, finalizedFocus).task;
      setTasks((prev) => prev.map((t) => (t.id === currentTask.id ? optimisticTask : t)));
      broadcastTaskFocusUpdate(optimisticTask);

      const res = await finalizeTaskFocusSession(finalizedFocus, user?.id, currentTask);
      if (res.error) {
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
    [user?.id, broadcastTaskFocusUpdate],
  );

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
      files,
      incomingInvites,
      invitesError,
      respondToSpaceInvite,
      leaveSharedSpace,
      startTaskFocusSession,
      saveFocusCheckpoint,
      finalizeFocusSession,
    }),
    [workspaces, loading, error, loadData, createSpace, updateSpace, deleteSpace, seedStarterSpaces, getSpace, getUsageFor, tasks, files, incomingInvites, invitesError, respondToSpaceInvite, leaveSharedSpace, startTaskFocusSession, saveFocusCheckpoint, finalizeFocusSession],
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
