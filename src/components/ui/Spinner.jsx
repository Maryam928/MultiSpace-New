import { cn } from '../../utils/cn';
import AnimatedLogo from './AnimatedLogo';

/**
 * Small loading indicator used in buttons, lists and page sections.
 * It is the MultiSpace logo's loading loop (four squares gather → spread → connect),
 * drawn in `currentColor` so it takes the color of wherever it sits
 * (white inside a primary button, brand color when given `text-brand-500`, etc.).
 */
export default function Spinner({ className }) {
  const hasSize = className && (className.includes('size-') || className.includes('w-') || className.includes('h-'));
  return (
    <AnimatedLogo
      mode="loop"
      decorative
      className={cn('ms-logo--mono inline-block shrink-0', hasSize ? '' : 'size-5', className)}
    />
  );
}
