import { TriangleAlert } from 'lucide-react';
import Card from '../components/ui/Card';

/**
 * Shown instead of the app when Supabase isn't configured (missing .env, bad URL,
 * or a secret key in a public variable). Much clearer than a blank screen.
 */
export default function ConfigErrorPage({ problem }) {
  return (
    <main className="grid min-h-[calc(100svh*var(--zoom-fix,1))] place-items-center px-4 py-10">
      <Card className="w-full max-w-xl sm:p-8">
        <span className="mb-4 grid size-12 place-items-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
          <TriangleAlert className="size-6" aria-hidden="true" />
        </span>
        <h1 className="text-2xl font-bold tracking-tight text-ink-900 dark:text-white">Supabase isn’t set up yet</h1>
        <p className="mt-2 text-sm text-ink-600 dark:text-ink-300" data-testid="config-problem">
          {problem?.message}
        </p>
        <ol className="mt-5 list-decimal space-y-2 ps-5 text-sm text-ink-600 dark:text-ink-300">
          <li>
            Copy <code className="rounded bg-ink-100 px-1.5 py-0.5 text-xs dark:bg-ink-800">.env.example</code> to{' '}
            <code className="rounded bg-ink-100 px-1.5 py-0.5 text-xs dark:bg-ink-800">.env</code>.
          </li>
          <li>
            In the Supabase dashboard open <strong>Project Settings → API Keys</strong> and copy the project URL and the{' '}
            <strong>publishable</strong> key into it.
          </li>
          <li>Stop and restart <code className="rounded bg-ink-100 px-1.5 py-0.5 text-xs dark:bg-ink-800">npm run dev</code> — Vite only reads .env on startup.</li>
        </ol>
      </Card>
    </main>
  );
}
