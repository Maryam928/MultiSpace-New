import { useParams } from 'react-router-dom';
import { useWorkspaces } from '../../contexts/WorkspaceContext';

/**
 * Pages like Tasks, Files, and Overview are used in two places:
 *  - globally (/app/tasks) → all spaces
 *  - inside a space (/app/w/:workspaceId/tasks) → that space only
 * This hook tells a page whether it is scoped and provides the active space.
 */
export function useSpaceScope() {
  const { workspaceId } = useParams();
  const { getSpace, workspaces, loading } = useWorkspaces();

  const workspace = workspaceId ? getSpace(workspaceId) : null;

  return {
    workspaceId: workspace ? workspace.id : workspaceId || null,
    workspace,
    scoped: Boolean(workspaceId),
    loading,
    workspaces,
  };
}
