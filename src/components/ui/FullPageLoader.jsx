import AnimatedLogo from './AnimatedLogo';

const LABELS = {
  'Initializing MultiSpace…': 'جاري تجهيز MultiSpace…',
  'Restoring your session…': 'جاري استرجاع الجلسة…',
  'Loading your profile…': 'جاري تحميل الحساب…',
};

/**
 * Branded full-screen loading state. The animated "spaces" logo IS the loader:
 * the four squares gather, spread out and connect, with a soft theme-colored halo
 * behind them. The text is quiet and appears only if loading takes a moment, so a
 * fast load shows just the logo (no flash of words).
 */
export default function FullPageLoader({ label = 'Initializing MultiSpace…' }) {
  let ar = false;
  try { ar = (localStorage.getItem('ms-lang') || document.documentElement.lang) === 'ar'; } catch { /* storage unavailable */ }
  const text = ar ? (LABELS[label] || label) : label;

  return (
    <div className="ms-loader relative grid min-h-[calc(100svh*var(--zoom-fix,1))] place-items-center overflow-hidden px-4">
      <div role="status" aria-live="polite" className="relative flex flex-col items-center">
        <span className="ms-loader__halo" aria-hidden="true" />
        <AnimatedLogo mode="loop" size={84} label={text} />
        <p className="ms-loader__text mt-7 text-[13px] font-medium tracking-[0.01em] text-ink-500 dark:text-ink-400">
          Multi<span className="text-brand-600 dark:text-brand-300">Space</span>
          <span className="mx-2 text-ink-300 dark:text-ink-600">·</span>
          {text}
        </p>
      </div>
    </div>
  );
}
