import { useEffect, useRef } from 'react';
import { applyTaskChange } from '../../lib/taskSave';

/**
 * Keeps a page's own task list up to date with what WorkspaceContext receives, without a
 * loading state, so an open form is never closed. `workspaceId` limits it to one Space.
 * - ms:tasks-reloaded  { tasks }              the full list was read again
 * - ms:task-changed    { id, task, deleted }  one task changed
 */
export function useLiveTasks({ workspaceId = null, setTasks, setSelected }) {
  const ref = useRef({});
  ref.current = { workspaceId, setTasks, setSelected };
  useEffect(() => {
    const belongs = (task) => !ref.current.workspaceId || String(task.workspace_id) === String(ref.current.workspaceId);
    const onReload = (event) => ref.current.setTasks((event.detail?.tasks || []).filter(belongs));
    const onChange = (event) => {
      const detail = event.detail || {};
      ref.current.setTasks((prev) => applyTaskChange(prev, detail, belongs));
      ref.current.setSelected?.((current) => {
        if (!current || String(current.id) !== String(detail.id)) return current;
        return detail.deleted ? null : { ...current, ...detail.task };
      });
    };
    window.addEventListener('ms:tasks-reloaded', onReload);
    window.addEventListener('ms:task-changed', onChange);
    return () => {
      window.removeEventListener('ms:tasks-reloaded', onReload);
      window.removeEventListener('ms:task-changed', onChange);
    };
  }, []);
}
