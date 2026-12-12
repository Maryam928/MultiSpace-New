import { useLocation } from 'react-router-dom';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import { getAccent } from '../../lib/constants';

/**
 * Which logo square stands for the space you're in. Each of the four squares maps to
 * a space by its order (5th space → square 1 again), lit in that space's own color.
 * Returns null outside a space, so the logo shows its normal colors.
 */
export default function useActiveSpaceMark() {
  const location = useLocation();
  const { workspaces } = useWorkspaces();
  const spaceId = location.pathname.match(/^\/app\/w\/([^/]+)/)?.[1];
  if (!spaceId) return null;
  const position = workspaces.findIndex((w) => w.id === spaceId);
  if (position < 0) return null;
  return { index: position % 4, color: getAccent(workspaces[position].color).hex, key: spaceId };
}
