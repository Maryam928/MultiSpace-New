import MiaChat from '../features/mia/MiaChat';
import { useSpaceScope } from '../features/workspaces/useSpaceScope';

/**
 * /app/w/:workspaceId/mia — MIA for the current space.
 * Lives inside SpaceLayout, so every existing and future space gets it automatically.
 * `key` resets all chat state when switching spaces, keeping each space independent.
 */
export default function SpaceMiaPage() {
  const { workspace } = useSpaceScope();
  if (!workspace) return null; // SpaceLayout already shows loading / not-found states
  // Same width and height as the main MIA page (/app/mia), so MIA looks the same everywhere.
  return (
    <div className="mx-auto w-full max-w-6xl">
      <MiaChat key={workspace.id} workspace={workspace} belowHeader />
    </div>
  );
}
