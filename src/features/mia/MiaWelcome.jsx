import { useMemo } from 'react';
import {
  Alarm,
  Brain,
  CalendarCheck,
  CheckCircle,
  ClockCountdown,
  ClockCounterClockwise,
  HourglassMedium,
  Intersect,
  ListChecks,
  Target,
  WarningCircle,
} from '@phosphor-icons/react';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import { useAuth } from '../../contexts/AuthContext';
import { useT } from '../../contexts/LanguageContext';
import { personalTaskView } from '../../lib/taskAssignees';
import { formatMinutes } from '../../utils/format';
import { cn } from '../../utils/cn';

/** MIA's mark: a brain in the theme color with two soft rings. `thinking` makes the rings breathe. */
export function MiaOrb({ size = 56, thinking = false }) {
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }} aria-hidden="true">
      <span className={cn('absolute inset-0 scale-[1.28] rounded-full bg-brand-500/10', thinking && 'animate-ping [animation-duration:2.4s]')} />
      <span className="absolute inset-0 scale-[1.1] rounded-full bg-brand-500/20" />
      <span className="relative grid size-full place-items-center rounded-full bg-brand-600 text-white shadow-soft dark:bg-brand-500">
        <Brain weight="duotone" style={{ width: size * 0.46, height: size * 0.46 }} />
      </span>
    </span>
  );
}

// Prompt cards: different icons, one theme tint, so the suggestions read apart without a rainbow.
const PROMPT_LOOKS = [
  { icon: CalendarCheck, tint: 'bg-brand-500/12 text-brand-600 dark:text-brand-300' },
  { icon: Target, tint: 'bg-brand-500/12 text-brand-600 dark:text-brand-300' },
  { icon: ClockCountdown, tint: 'bg-brand-500/12 text-brand-600 dark:text-brand-300' },
  { icon: Intersect, tint: 'bg-brand-500/12 text-brand-600 dark:text-brand-300' },
];

function greetingKey() {
  const h = new Date().getHours();
  if (h < 12) return 'dashboard.greeting.morning';
  if (h < 18) return 'dashboard.greeting.afternoon';
  return 'dashboard.greeting.evening';
}

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Today's numbers for this person: their own view of each task (multi-assignee aware). */
function useDayStats(workspaceId, allMode) {
  const { tasks, globalTasks } = useWorkspaces();
  const { user } = useAuth();
  return useMemo(() => {
    const source = allMode ? globalTasks : tasks.filter((task) => String(task.workspace_id) === String(workspaceId));
    const now = new Date();
    const weekAgo = now.getTime() - 7 * 24 * 3600 * 1000;
    const stats = { overdue: 0, dueToday: 0, open: 0, plannedToday: 0, doneWeek: 0 };
    for (const raw of source) {
      const task = personalTaskView(raw, user?.id);
      if (!task) continue;
      const open = task.status === 'todo' || task.status === 'in_progress';
      const dueRaw = task.deadline || task.due_at;
      const due = dueRaw ? new Date(dueRaw) : null;
      if (open) {
        stats.open += 1;
        if (due && due < now) stats.overdue += 1;
        if (due && sameDay(due, now)) {
          stats.dueToday += 1;
          stats.plannedToday += Number(task.estimated_minutes) || 0;
        }
      } else if (task.status === 'done' && task.completed_at && new Date(task.completed_at).getTime() >= weekAgo) {
        stats.doneWeek += 1;
      }
    }
    return stats;
  }, [allMode, globalTasks, tasks, workspaceId, user?.id]);
}

function Chip({ icon: Icon, tone, children }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-ink-200 bg-white px-3 py-1.5 text-xs font-medium text-ink-800 dark:border-ink-800 dark:bg-ink-900 dark:text-ink-100">
      <Icon weight="duotone" className={cn('size-4 shrink-0', tone)} aria-hidden="true" />
      {children}
    </span>
  );
}

/**
 * MIA's start screen: a greeting with today's numbers, the composer up front, colored
 * prompt cards, "For you" insights and the latest conversations as small pills.
 */
export default function MiaWelcome({
  workspace,
  allMode,
  prompts,
  onAsk,
  disabled,
  composer,
  forYou,
  conversations,
  onOpenConversation,
  onShowHistory,
  timeLabel,
}) {
  const { t } = useT();
  const { displayName } = useAuth();
  const firstName = String(displayName || '').split(' ')[0];
  const stats = useDayStats(workspace.id, allMode);
  const recent = conversations.slice(0, 3);

  return (
    <div className="mx-auto w-full max-w-3xl pt-2 sm:pt-6">
      <div className="flex items-center gap-4">
        <MiaOrb />
        <div className="min-w-0">
          <h2 className="text-xl font-bold tracking-tight text-ink-900 sm:text-2xl dark:text-white">
            {firstName ? t('mia.welcome.greeting', { greeting: t(greetingKey()), name: firstName }) : t(greetingKey())}
          </h2>
          <p className="mt-0.5 text-sm text-ink-500 dark:text-ink-400">
            {allMode ? t('mia.welcome.sub.all') : t('mia.welcome.sub', { space: workspace.name })}
          </p>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        {stats.overdue > 0
          ? <Chip icon={WarningCircle} tone="text-rose-600 dark:text-rose-300">{t('mia.chip.overdue', { n: stats.overdue })}</Chip>
          : <Chip icon={CheckCircle} tone="text-emerald-600 dark:text-emerald-300">{t('mia.chip.noOverdue')}</Chip>}
        {stats.dueToday > 0 && <Chip icon={Alarm} tone="text-amber-600 dark:text-amber-300">{t('mia.chip.dueToday', { n: stats.dueToday })}</Chip>}
        {stats.plannedToday > 0 && <Chip icon={HourglassMedium} tone="ms-nav-icon">{t('mia.chip.planned', { time: formatMinutes(stats.plannedToday) })}</Chip>}
        <Chip icon={ListChecks} tone="ms-nav-icon">{t('mia.chip.open', { n: stats.open })}</Chip>
        {stats.doneWeek > 0 && <Chip icon={CheckCircle} tone="text-emerald-600 dark:text-emerald-300">{t('mia.chip.doneWeek', { n: stats.doneWeek })}</Chip>}
      </div>

      <div className="mt-5">{composer}</div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {prompts.map((p, i) => {
          const look = PROMPT_LOOKS[i % PROMPT_LOOKS.length];
          const Icon = look.icon;
          return (
            <button
              key={p}
              type="button"
              disabled={disabled}
              onClick={() => onAsk(p)}
              className="ms-lift group flex items-center gap-3 rounded-2xl border border-ink-200 bg-white p-3 text-start transition hover:border-brand-300 disabled:opacity-50 dark:border-ink-800 dark:bg-ink-900 dark:hover:border-brand-500/50"
            >
              <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl', look.tint)}>
                <Icon weight="duotone" className="size-5" aria-hidden="true" />
              </span>
              <span dir="auto" className="text-sm font-medium text-ink-800 group-hover:text-brand-700 dark:text-ink-100 dark:group-hover:text-brand-200">{p}</span>
            </button>
          );
        })}
      </div>

      {forYou && <div className="mt-6">{forYou}</div>}

      {conversations.length > 0 && (
        <div className="mt-6 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold tracking-wide text-ink-500 uppercase">{t('mia.welcome.recent')}</span>
          {recent.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onOpenConversation(c.id)}
              className="inline-flex max-w-[16rem] items-center gap-1.5 rounded-full border border-dashed border-ink-300 bg-white px-3 py-1.5 text-xs text-ink-700 transition hover:border-brand-400 hover:text-brand-700 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-300 dark:hover:text-brand-200"
            >
              <ClockCounterClockwise weight="duotone" className="ms-nav-icon size-3.5 shrink-0" aria-hidden="true" />
              <span dir="auto" className="truncate">{c.title}</span>
              <span className="shrink-0 text-ink-400">· {timeLabel(c.last_message_at)}</span>
            </button>
          ))}
          {conversations.length > recent.length && (
            <button type="button" onClick={onShowHistory} className="text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300">
              {t('mia.welcome.allChats', { n: conversations.length })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
