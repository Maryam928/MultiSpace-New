import { Link } from 'react-router-dom';
import { cn } from '../../utils/cn';

/**
 * Hyper-Layers 3D Isometric Logo Icon.
 * Concept 01: Translucent stacked glass planes with a glowing central OS kernel nucleus.
 */
export function HyperLayersIcon({ className = 'size-9', tone = 'default' }) {
  const onDark = tone === 'onDark';
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('shrink-0 transition-transform duration-300 group-hover:scale-105', className)}
      aria-hidden="true"
    >
      <defs>
        {/* Layer 1 - Bottom / Base Layer */}
        <linearGradient id="hl-layer-1" x1="6" y1="21" x2="30" y2="33" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4F46E5" stopOpacity={onDark ? '0.7' : '0.85'} />
          <stop offset="100%" stopColor="#7C3AED" stopOpacity={onDark ? '0.5' : '0.65'} />
        </linearGradient>

        {/* Layer 2 - Middle Floating Plane */}
        <linearGradient id="hl-layer-2" x1="6" y1="13" x2="30" y2="25" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.8" />
          <stop offset="60%" stopColor="#8B5CF6" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#C084FC" stopOpacity="0.9" />
        </linearGradient>

        {/* Layer 3 - Top Frosted Glass Plane */}
        <linearGradient id="hl-layer-3" x1="6" y1="5" x2="30" y2="17" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#C4B5FD" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#E0E7FF" stopOpacity="0.9" />
        </linearGradient>

        {/* Nucleus Glowing Kernel */}
        <radialGradient id="hl-kernel" cx="18" cy="17" r="5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="45%" stopColor="#A855F7" />
          <stop offset="100%" stopColor="#6366F1" stopOpacity="0" />
        </radialGradient>

        {/* Outer ambient blur */}
        <filter id="hl-glow" x="10" y="9" width="16" height="16" filterUnits="userSpaceOnUse">
          <feGaussianBlur stdDeviation="1.5" />
        </filter>
      </defs>

      {/* Layer 1 (Bottom Plane) */}
      <path
        d="M18 31.5L6.5 25.5L18 19.5L29.5 25.5L18 31.5Z"
        fill="url(#hl-layer-1)"
        stroke={onDark ? 'rgba(255,255,255,0.25)' : 'rgba(99,102,241,0.4)'}
        strokeWidth="1"
        strokeLinejoin="round"
      />

      {/* Layer 2 (Middle Plane) */}
      <path
        d="M18 24L6.5 18L18 12L29.5 18L18 24Z"
        fill="url(#hl-layer-2)"
        stroke={onDark ? 'rgba(255,255,255,0.45)' : 'rgba(139,92,246,0.6)'}
        strokeWidth="1"
        strokeLinejoin="round"
      />

      {/* Ambient Kernel Glow between layers */}
      <circle cx="18" cy="17" r="4.5" fill="url(#hl-kernel)" filter="url(#hl-glow)" opacity="0.9" />

      {/* Layer 3 (Top Frosted Plane) */}
      <path
        d="M18 16.5L6.5 10.5L18 4.5L29.5 10.5L18 16.5Z"
        fill="url(#hl-layer-3)"
        stroke="rgba(255,255,255,0.95)"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />

      {/* Radiant Kernel Core in the Top Layer center */}
      <circle cx="18" cy="10.5" r="2.2" fill="#FFFFFF" />
      <circle cx="18" cy="10.5" r="1.3" fill="#6366F1" />
    </svg>
  );
}

/**
 * Brand mark. `to` sets where it links; `asStatic` renders it without a link;
 * `tone="onDark"` is the white version for coloured backgrounds.
 */
export function Logo({ to = '/app', tone = 'default', asStatic = false, compact = false, tight = false }) {
  const onDark = tone === 'onDark';
  const content = (
    <>
      <span
        className={cn(
          'relative flex size-9.5 items-center justify-center rounded-2xl p-1 shadow-lift transition duration-300 group-hover:shadow-glow',
          onDark
            ? 'bg-white/10 ring-1 ring-white/20 backdrop-blur-md'
            : 'bg-gradient-to-br from-ink-900/90 via-ink-850 to-brand-950 ring-1 ring-white/10 dark:from-ink-800/80 dark:to-ink-950',
        )}
      >
        <HyperLayersIcon tone={tone} className="size-8" />
      </span>
      <span
        className={cn(
          'whitespace-nowrap text-lg font-black tracking-tight transition-opacity duration-200',
          compact ? 'opacity-0' : 'opacity-100 delay-100',
          onDark ? 'text-white' : 'text-ink-900 dark:text-white',
        )}
      >
        Multi<span className={onDark ? 'text-white/80' : 'bg-gradient-to-r from-brand-600 via-brand-500 to-sky-500 bg-clip-text text-transparent dark:from-brand-400 dark:to-sky-400'}>Space</span>
      </span>
    </>
  );
  const className = cn('group flex items-center gap-2.5 rounded-2xl py-1 transition', tight ? 'px-[5px]' : 'px-2');
  if (asStatic) return <div className={className}>{content}</div>;
  return (
    <Link to={to} className={className}>
      {content}
    </Link>
  );
}
