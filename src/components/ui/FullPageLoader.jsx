import Spinner from './Spinner';

/** Branded full-screen OS loading state with 3D floating Hyper-Layers. */
export default function FullPageLoader({ label = 'Initializing MultiSpace…' }) {
  return (
    <div className="relative grid min-h-screen place-items-center overflow-hidden bg-ink-50 px-4 dark:bg-ink-950">
      {/* Background radial ambient lights */}
      <div className="pointer-events-none absolute -top-24 size-96 rounded-full bg-brand-500/10 blur-3xl dark:bg-brand-500/15" />
      <div className="pointer-events-none absolute -bottom-24 size-96 rounded-full bg-sky-500/10 blur-3xl dark:bg-sky-500/15" />

      <div role="status" aria-live="polite" className="relative flex flex-col items-center gap-6">
        {/* Animated HyperLayers 3D Mark */}
        <div className="relative flex size-20 items-center justify-center rounded-3xl border border-white/20 bg-white/60 p-3 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-ink-900/80">
          <div className="pointer-events-none absolute inset-0 rounded-3xl bg-gradient-to-br from-brand-500/10 to-sky-500/10 blur-md" />
          <Spinner className="size-14 text-brand-500" />
        </div>

        {/* Brand Title */}
        <div className="text-center">
          <h2 className="text-xl font-black tracking-tight text-ink-900 dark:text-white">
            Multi<span className="bg-gradient-to-r from-brand-500 to-sky-500 bg-clip-text text-transparent">Space</span>
          </h2>
          <p className="mt-1.5 flex items-center justify-center gap-2 text-xs font-medium text-ink-500 dark:text-ink-400">
            <span className="size-1.5 animate-ping rounded-full bg-brand-500" />
            {label}
          </p>
        </div>

        {/* Glowing progress line */}
        <div className="h-1 w-44 overflow-hidden rounded-full bg-ink-200/70 dark:bg-ink-800">
          <div className="h-full w-full -translate-x-full rounded-full bg-gradient-to-r from-transparent via-brand-500 to-sky-400 animate-[slide-in_1.5s_ease-in-out_infinite]" />
        </div>
      </div>
    </div>
  );
}
