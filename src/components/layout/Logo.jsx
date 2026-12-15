import { Link } from 'react-router-dom';
import { cn } from '../../utils/cn';
import AnimatedLogo from '../ui/AnimatedLogo';

/**
 * Brand mark: the "spaces" logo. It stays still (so it never reads as a loader):
 * on hover the four squares open up and get connected, and inside a space the
 * square for that space lights up in its color. `tone="onDark"` uses light squares for purple/dark surfaces.
 */
export function HyperLayersIcon({ className = 'size-9', tone = 'default', active = null }) {
  return (
    <AnimatedLogo
      mode="brand"
      size={36}
      label="MultiSpace"
      active={active}
      className={cn('shrink-0', tone === 'onDark' && 'ms-logo--ondark', className)}
    />
  );
}

/** Logo mark and wordmark pair. `tone="onDark"` selects the dark-surface colors. */
export function Logo({ to = '/app', tone = 'default', asStatic = false, compact = false, tight = false, active = null }) {
  const onDark = tone === 'onDark';
  // Mark + live text wordmark (Figma: 34px mark, 21px semibold "MultiSpace").
  const content = (
    <span className="flex h-10 shrink-0 items-center gap-2.5 overflow-hidden">
      <HyperLayersIcon tone={tone} active={active} className="size-[34px]" />
      <span
        className={cn(
          'ms-wordmark text-[21px] leading-none font-bold tracking-[-0.03em] whitespace-nowrap transition-opacity duration-200',
          onDark ? 'text-white' : 'text-ink-900 dark:text-white',
          compact ? 'pointer-events-none opacity-0' : 'opacity-100',
        )}
      >
        Multi<span className={cn('ms-wordmark-accent', onDark && 'ms-wordmark-accent--ondark')}>Space</span>
      </span>
    </span>
  );
  const className = cn('group flex items-center rounded-lg py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500', tight ? 'px-[5px]' : 'px-2');
  if (asStatic) return <div className={className} role="img" aria-label="MultiSpace">{content}</div>;
  return <Link to={to} className={className} aria-label="MultiSpace">{content}</Link>;
}
