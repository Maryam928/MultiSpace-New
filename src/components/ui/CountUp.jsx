import { useEffect, useRef, useState } from 'react';

const PATTERN = /^(\d+)(\/\d+)?$/;

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Counts a whole number up from 0 the first time it is shown ("06", 42, "1/3" all work).
 * Anything that is not a plain count (e.g. "1h 20m", "2.6 MB") is rendered as-is.
 * Later value changes appear immediately, so live data is never held back.
 */
export default function CountUp({ value, duration = 700 }) {
  const text = String(value ?? '');
  const match = text.match(PATTERN);
  const target = match ? Number(match[1]) : null;
  const pad = match && match[1].length > 1 && match[1].startsWith('0') ? match[1].length : 0;
  const animatedOnce = useRef(false);
  const [shown, setShown] = useState(() => (target !== null && !prefersReducedMotion() ? 0 : target));

  useEffect(() => {
    if (target === null) return undefined;
    if (animatedOnce.current || prefersReducedMotion() || target === 0) {
      animatedOnce.current = true;
      setShown(target);
      return undefined;
    }
    let frame;
    let finished = false;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - t) ** 3;
      setShown(Math.round(target * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
      else { finished = true; animatedOnce.current = true; }
    };
    frame = requestAnimationFrame(tick);
    // An interrupted run (StrictMode re-mount, fast re-render) may start again; a finished one never does.
    return () => {
      cancelAnimationFrame(frame);
      if (!finished) setShown(target);
    };
  }, [target, duration]);

  if (target === null) return text;
  const number = pad ? String(shown ?? target).padStart(pad, '0') : String(shown ?? target);
  return (
    <span className="tabular-nums" aria-label={text}>
      <span aria-hidden="true">{number}{match[2] || ''}</span>
    </span>
  );
}
