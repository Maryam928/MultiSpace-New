import { CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { cn } from '../../utils/cn';

const TONES = {
  error: {
    icon: TriangleAlert,
    box: 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200',
    role: 'alert',
  },
  success: {
    icon: CircleCheck,
    box: 'border-mint-200 bg-mint-50 text-mint-700 dark:border-mint-500/30 dark:bg-mint-500/10 dark:text-mint-200',
    role: 'status',
  },
  info: {
    icon: Info,
    box: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200',
    role: 'status',
  },
};

/** Inline message box for form-level errors and notices. tone: 'error' | 'success' | 'info' */
export default function Alert({ tone = 'info', title, children, className }) {
  const { icon: Icon, box, role } = TONES[tone] || TONES.info;
  return (
    <div role={role} className={cn('flex items-start gap-3 rounded-2xl border p-3.5 text-sm', box, className)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'mt-0.5' : undefined}>{children}</div>}
      </div>
    </div>
  );
}
