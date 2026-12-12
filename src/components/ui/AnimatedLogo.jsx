import { cn } from '../../utils/cn';

/**
 * MultiSpace "spaces" mark: four rounded squares (one per space) start stacked on
 * top of each other, spread out into a 2×2 formation, and get connected by a line.
 *
 * mode:
 *  - "brand"  → the site logo: still; on hover the squares open up and connect, and
 *               (with `active`) the square for the space you're in lights up
 *  - "loop"   → plays continuously (loading indicator)
 *  - "intro"  → plays once and stays on the connected formation
 *  - "static" → the final connected formation, no motion
 * With prefers-reduced-motion every mode shows the static formation.
 */
const SQUARES = [
  { cls: 'a', x: 10, y: 10 },
  { cls: 'b', x: 36, y: 10 },
  { cls: 'c', x: 36, y: 36 },
  { cls: 'd', x: 10, y: 36 },
];

export default function AnimatedLogo({ mode = 'loop', size = 64, className, label = 'MultiSpace', active = null, decorative = false }) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={cn('ms-logo', `ms-logo--${mode}`, active && 'ms-logo--has-active', className)}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative || undefined}
    >
      {/* The connection between the four spaces, drawn behind them. */}
      <path className="ms-logo__link" d="M19 19H45V45H19Z" pathLength="100" />
      {SQUARES.map((sq, i) => {
        const isActive = active && active.index === i;
        return (
          <rect
            // Re-keying the lit square replays its "light up" pulse when you change space.
            key={isActive ? `${sq.cls}-${active.key}` : sq.cls}
            className={cn('ms-logo__sq', `ms-logo__sq--${sq.cls}`, isActive && 'is-active')}
            style={isActive ? { fill: active.color } : undefined}
            x={sq.x}
            y={sq.y}
            width="18"
            height="18"
            rx="5"
          />
        );
      })}
    </svg>
  );
}
