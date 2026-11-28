import { Layers, ListTodo, FolderOpen } from 'lucide-react';
import { Logo } from '../../../components/layout/Logo';
import ThemeToggle from '../../../components/layout/ThemeToggle';
import Card from '../../../components/ui/Card';

const HIGHLIGHTS = [
  { icon: Layers, text: 'Separate spaces for study, coding, work and life' },
  { icon: ListTodo, text: 'Plan tasks with an OS-style scheduler' },
  { icon: FolderOpen, text: 'Keep files and code versions in one place' },
];

/**
 * Shared frame for Login, Register, Forgot / Reset password and the e-mail
 * link pages. Brand panel on large screens, a single centred card on small ones.
 * Uses the same colors, gradients and cards as the rest of the app.
 */
export default function AuthLayout({ title, subtitle, icon: Icon, children, footer }) {
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-brand-600 via-brand-500 to-lavender-500 p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">
        <div className="pointer-events-none absolute -end-20 -top-24 size-96 rounded-full bg-sky-300/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 start-1/4 size-96 rounded-full bg-peach-300/25 blur-3xl" />
        <div className="relative">
          <Logo to="/login" tone="onDark" />
        </div>
        <div className="relative max-w-md">
          <h2 className="text-4xl leading-tight font-bold tracking-tight">All your spaces, one calm place.</h2>
          <p className="mt-4 text-lg text-white/80">A smart workspace manager with an OS-style task scheduler.</p>
          <ul className="mt-8 space-y-4">
            {HIGHLIGHTS.map(({ icon: HIcon, text }) => (
              <li key={text} className="flex items-center gap-3 text-white/90">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/15 backdrop-blur">
                  <HIcon className="size-[18px]" aria-hidden="true" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-white/60">MultiSpace</p>
      </aside>

      <main className="flex min-h-screen flex-col px-4 py-5 sm:px-8">
        <div className="flex items-center justify-between lg:justify-end">
          <div className="lg:hidden">
            <Logo to="/login" />
          </div>
          <ThemeToggle />
        </div>

        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-8">
          <Card className="animate-pop-in sm:p-8">
            <div className="mb-6">
              {Icon && (
                <span className="mb-4 grid size-12 place-items-center rounded-2xl bg-gradient-to-br from-brand-50 to-lavender-100 text-brand-600 dark:from-brand-500/15 dark:to-lavender-500/10 dark:text-brand-300">
                  <Icon className="size-6" aria-hidden="true" />
                </span>
              )}
              <h1 className="text-2xl font-bold tracking-tight text-ink-900 dark:text-white">{title}</h1>
              {subtitle && <p className="mt-1.5 text-sm text-ink-500 dark:text-ink-400">{subtitle}</p>}
            </div>
            {children}
          </Card>
          {footer && <div className="mt-6 text-center text-sm text-ink-500 dark:text-ink-400">{footer}</div>}
        </div>
      </main>
    </div>
  );
}
