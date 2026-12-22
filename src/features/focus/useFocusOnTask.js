import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useFocus } from '../../contexts/FocusContext';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import { isTaskAssignee, personalTaskView } from '../../lib/taskAssignees';

/** "Focus on it", from anywhere: links the task to the timer and opens the timer, ready to start. */
export function useFocusOnTask() {
  const { user } = useAuth();
  const { getSpace } = useWorkspaces();
  const { setActiveTask } = useFocus();
  const navigate = useNavigate();
  const canFocus = useCallback((task) => {
    if (!task || !isTaskAssignee(task, user?.id)) return false;
    const status = (personalTaskView(task, user?.id) || task).status;
    if (['done', 'cancelled', 'canceled'].includes(status) || ['cancelled', 'canceled'].includes(task.status)) return false;
    if (!task.workspace_id) return true;
    const space = getSpace(task.workspace_id);
    return Boolean(space && !space.is_readonly && space.my_role !== 'viewer');
  }, [user?.id, getSpace]);
  const focusOn = useCallback((task) => {
    // Refused (it waits for another task): the reason is already on screen, so stay here.
    if (setActiveTask(task) !== false) navigate('/app/focus');
  }, [setActiveTask, navigate]);
  return { canFocus, focusOn };
}
