import { useEffect, useState } from 'react';
import { cn } from '../../utils/cn';

/**
 * User avatar: renders `src` image when available, falling back cleanly
 * to a brand-gradient initials badge if `src` is absent or fails to load.
 */
export default function Avatar({ name = '', src = '', size = 'md', className }) {
  const [imgError, setImgError] = useState(false);

  // Reset error state whenever src changes so a newly uploaded image renders immediately
  useEffect(() => {
    setImgError(false);
  }, [src]);

  const initials = (name || '?')
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const sizes = {
    sm: 'size-8 text-xs',
    md: 'size-10 text-sm',
    lg: 'size-16 text-xl',
  };

  if (src && !imgError) {
    return (
      <img
        src={src}
        alt={name || 'User avatar'}
        onError={() => setImgError(true)}
        className={cn(
          'shrink-0 rounded-full object-cover ring-2 ring-white dark:ring-ink-900',
          sizes[size],
          className,
        )}
      />
    );
  }

  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-400 via-lavender-500 to-sky-400 font-bold text-white ring-2 ring-white dark:ring-ink-900',
        sizes[size],
        className,
      )}
      aria-hidden="true"
    >
      {initials || '?'}
    </span>
  );
}
