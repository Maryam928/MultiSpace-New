import { Folder } from 'lucide-react';
import { WORKSPACE_ICONS, getAccent } from '../../../lib/constants';
import { cn } from '../../../utils/cn';

/** Soft tinted tile with the workspace's icon in its accent color (Figma style). */
export default function WorkspaceIcon({ workspace, size = 'md', className, plain = false }) {
  const Icon = WORKSPACE_ICONS[workspace.icon] || Folder;
  const accent = getAccent(workspace.color);
  const sizes = {
    xs: 'size-6 rounded-md [&>svg]:size-3.5',
    sm: 'size-8 rounded-lg [&>svg]:size-4',
    md: 'size-11 rounded-xl [&>svg]:size-5',
    lg: 'size-14 rounded-2xl [&>svg]:size-7',
  };
  return (
    <span
      className={cn('grid shrink-0 place-items-center [&>svg]:stroke-[1.75]', !plain && accent.soft, accent.text, sizes[size], className)}
      aria-hidden="true"
    >
      <Icon />
    </span>
  );
}
