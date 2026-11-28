import { Folder } from 'lucide-react';
import { WORKSPACE_ICONS, getAccent } from '../../../lib/constants';
import { cn } from '../../../utils/cn';

/** Gradient tile with the workspace's icon in its accent color. */
export default function WorkspaceIcon({ workspace, size = 'md', className }) {
  const Icon = WORKSPACE_ICONS[workspace.icon] || Folder;
  const accent = getAccent(workspace.color);
  const sizes = {
    xs: 'size-6 rounded-lg [&>svg]:size-3.5',
    sm: 'size-8 rounded-xl [&>svg]:size-4',
    md: 'size-11 rounded-2xl [&>svg]:size-5',
    lg: 'size-14 rounded-2xl [&>svg]:size-7',
  };
  return (
    <span
      className={cn('grid shrink-0 place-items-center bg-gradient-to-br text-white shadow-soft', accent.gradient, sizes[size], className)}
      aria-hidden="true"
    >
      <Icon />
    </span>
  );
}
