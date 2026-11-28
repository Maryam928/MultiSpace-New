import { useMemo, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  Target,
  Flame,
  Coffee,
  Sparkles,
  CheckCircle2,
  Clock,
  ListTodo,
} from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Card, { CardHeader } from '../components/ui/Card';
import Button from '../components/ui/Button';
import Badge, { PriorityBadge } from '../components/ui/Badge';
import { Input } from '../components/ui/FormControls';
import { useFocus, FOCUS_PRESETS } from '../contexts/FocusContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { useSpaceScope } from '../features/workspaces/useSpaceScope';
import { useT } from '../contexts/LanguageContext';
import { formatMinutes } from '../utils/format';
import { cn } from '../utils/cn';

function formatClock(totalSeconds) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const QUOTES_EN = [
  'Small focused blocks compound into remarkable results.',
  'One task at a time. Momentum follows clarity.',
  'Protect your attention — it is your most valuable resource.',
  'Progress, not perfection. Keep the streak alive.',
];

const QUOTES_AR = [
  'جلسات التركيز الصغيرة تصنع نتائج استثنائية مع الاستمرار.',
  'مهمة واحدة في كل مرة — الوضوح يصنع الزخم.',
  'احمِ تركيزك؛ فهو أثمن ما تملك لإنجاز أهدافك.',
  'التقدم المستمر أهم من الكمال. حافظ على وتيرتك.',
];

export default function FocusPage() {
  const { workspaceId, workspace, scoped } = useSpaceScope();
  const { tasks, workspaces } = useWorkspaces();
  const { lang } = useT();
  const isAr = lang === 'ar';

  const {
    preset,
    phase,
    customMinutes,
    durationSec,
    secondsLeft,
    running,
    activeTask,
    sessionGoal,
    stats,
    selectPreset,
    toggleRunning,
    resetTimer,
    skipPhase,
    setActiveTask,
    setSessionGoal,
  } = useFocus();

  const [customInput, setCustomInput] = useState(String(customMinutes || 25));

  const openTasks = useMemo(() => {
    return tasks
      .filter((tk) => tk.status !== 'done' && tk.status !== 'cancelled')
      .filter((tk) => !scoped || tk.workspace_id === workspaceId)
      .sort((a, b) => (a.priority || 3) - (b.priority || 3));
  }, [tasks, scoped, workspaceId]);

  const spaceMap = useMemo(() => new Map(workspaces.map((w) => [w.id, w.name])), [workspaces]);

  const progress = durationSec > 0 ? Math.max(0, Math.min(1, (durationSec - secondsLeft) / durationSec)) : 0;
  const radius = 108;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  const quoteList = isAr ? QUOTES_AR : QUOTES_EN;
  const quote = quoteList[new Date().getDate() % quoteList.length];

  return (
    <div className="space-y-6">
      {!scoped ? (
        <PageHeader
          eyebrow={isAr ? 'الإنتاجية والتركيز' : 'Deep Work'}
          title={isAr ? 'مؤقت التركيز' : 'Focus Timer'}
          description={
            isAr
              ? 'جلسات بومودورو وعمل عميق مع ربط المهام وتتبع دقائق تركيزك اليومية.'
              : 'Pomodoro and deep-work sessions linked to your real tasks with daily streak tracking.'
          }
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-ink-900 dark:text-white">
              {workspace?.name} · {isAr ? 'جلسة التركيز' : 'Focus Mode'}
            </h2>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              {isAr ? 'اختر مهمة وابدأ مؤقت التركيز الخاص بهذه المساحة' : 'Pick a task and start a distraction-free focus session'}
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        {/* Main Timer Card */}
        <Card className="relative overflow-hidden xl:col-span-2">
          <div className="pointer-events-none absolute -end-20 -top-20 size-64 rounded-full bg-brand-400/15 blur-3xl" />

          {/* Mode & Presets */}
          <div className="relative flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 pb-4 dark:border-ink-800">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'pomodoro', label: isAr ? 'بومودورو (25د)' : 'Pomodoro · 25m' },
                { id: 'deep',     label: isAr ? 'عمل عميق (50د)' : 'Deep Work · 50m' },
                { id: 'sprint',   label: isAr ? 'سريع (15د)' : 'Sprint · 15m' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectPreset(p.id)}
                  className={cn(
                    'rounded-xl px-3 py-1.5 text-xs font-semibold transition',
                    preset === p.id
                      ? 'bg-brand-500 text-white shadow-soft'
                      : 'bg-ink-100 text-ink-600 hover:bg-ink-200 dark:bg-ink-800 dark:text-ink-300',
                  )}
                >
                  {p.label}
                </button>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  selectPreset('custom', Number(customInput) || 25);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  aria-label={isAr ? 'مدة مخصصة بالدقائق' : 'Custom minutes'}
                  className="h-8 w-16 rounded-xl border border-ink-200 bg-white px-2 text-center text-xs font-semibold text-ink-800 focus:border-brand-400 focus:outline-none dark:border-ink-700 dark:bg-ink-850 dark:text-white"
                />
                <Button type="submit" size="sm" variant={preset === 'custom' ? 'primary' : 'secondary'}>
                  {isAr ? 'تعيين' : 'Set'}
                </Button>
              </form>
            </div>

            <Badge tone={phase === 'focus' ? 'brand' : 'mint'} icon={phase === 'focus' ? Target : Coffee}>
              {phase === 'focus'
                ? (isAr ? 'وضع التركيز' : 'Focus Phase')
                : (isAr ? 'استراحة قصيرة' : 'Break Phase')}
            </Badge>
          </div>

          {/* Circular Timer */}
          <div className="relative my-8 flex flex-col items-center justify-center">
            <div className="relative grid place-items-center">
              <svg width="260" height="260" className="-rotate-90" dir="ltr">
                <circle
                  cx="130"
                  cy="130"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="12"
                  className="text-ink-100 dark:text-ink-800"
                />
                <circle
                  cx="130"
                  cy="130"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className={cn(
                    'transition-[stroke-dashoffset] duration-700 ease-linear',
                    phase === 'focus' ? 'text-brand-500' : 'text-mint-500',
                  )}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-mono text-5xl font-extrabold tracking-tight text-ink-900 tabular-nums dark:text-white" dir="ltr">
                  {formatClock(secondsLeft)}
                </span>
                <span className="mt-2 max-w-44 truncate text-xs font-medium text-ink-500 dark:text-ink-400">
                  {activeTask
                    ? activeTask.title
                    : sessionGoal || (isAr ? 'جاهز للبدء' : 'Ready to focus')}
                </span>
              </div>
            </div>

            {/* Controls */}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Button
                size="lg"
                icon={running ? Pause : Play}
                onClick={toggleRunning}
                className="min-w-36"
              >
                {running
                  ? (isAr ? 'إيقاف مؤقت' : 'Pause')
                  : (isAr ? 'ابدأ التركيز' : 'Start')}
              </Button>
              <Button size="lg" variant="secondary" icon={RotateCcw} onClick={resetTimer}>
                {isAr ? 'إعادة' : 'Reset'}
              </Button>
              <Button size="lg" variant="ghost" icon={SkipForward} onClick={skipPhase}>
                {phase === 'focus'
                  ? (isAr ? 'تخطي للاستراحة' : 'Skip to break')
                  : (isAr ? 'تخطي للتركيز' : 'Back to focus')}
              </Button>
            </div>
          </div>

          {/* Session Goal Input */}
          <div className="rounded-2xl border border-ink-100 bg-ink-50/70 p-4 dark:border-ink-800 dark:bg-ink-950/40">
            <label className="mb-1.5 block text-xs font-semibold text-ink-600 dark:text-ink-300">
              {isAr ? 'هدف هذه الجلسة (اختياري)' : 'Session intention (optional)'}
            </label>
            <Input
              value={sessionGoal}
              onChange={(e) => setSessionGoal(e.target.value)}
              placeholder={isAr ? 'ما الذي تريد إنجازه في هذه الجلسة؟' : 'What is your single goal for this session?'}
            />
          </div>
        </Card>

        {/* Right column: Daily Stats + Task Linker */}
        <div className="space-y-6">
          {/* Today's Focus Stats */}
          <Card className="bg-gradient-to-br from-brand-50/80 via-white to-lavender-50/60 dark:from-brand-500/10 dark:via-ink-900 dark:to-ink-900">
            <CardHeader
              title={isAr ? 'إنجاز اليوم' : "Today's Focus"}
              subtitle={isAr ? 'محفوظ تلقائياً' : 'Tracked automatically'}
              icon={Flame}
            />
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-brand-100 bg-white p-3.5 dark:border-brand-500/20 dark:bg-ink-900">
                <p className="text-xs text-ink-500 dark:text-ink-400">{isAr ? 'الجلسات' : 'Sessions'}</p>
                <p className="mt-1 text-2xl font-extrabold text-brand-600 dark:text-brand-300">{stats.sessions}</p>
              </div>
              <div className="rounded-2xl border border-brand-100 bg-white p-3.5 dark:border-brand-500/20 dark:bg-ink-900">
                <p className="text-xs text-ink-500 dark:text-ink-400">{isAr ? 'الدقائق' : 'Focus Time'}</p>
                <p className="mt-1 text-2xl font-extrabold text-ink-900 dark:text-white">{formatMinutes(stats.minutes)}</p>
              </div>
            </div>
            <p className="mt-4 flex items-start gap-2 rounded-xl bg-white/80 p-3 text-xs text-ink-600 dark:bg-ink-850 dark:text-ink-300">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-brand-500" />
              <span>{quote}</span>
            </p>
          </Card>

          {/* Pick a Task to Focus On */}
          <Card>
            <CardHeader
              title={isAr ? 'ربط بمهمة' : 'Focus on a Task'}
              subtitle={isAr ? 'اختر مهمة للتركيز عليها' : 'Link an open task to this timer'}
              icon={ListTodo}
              action={
                activeTask && (
                  <button
                    type="button"
                    onClick={() => setActiveTask(null)}
                    className="text-xs font-semibold text-ink-400 hover:text-ink-700 dark:hover:text-ink-200"
                  >
                    {isAr ? 'مسح' : 'Clear'}
                  </button>
                )
              }
            />
            {openTasks.length === 0 ? (
              <p className="py-4 text-center text-xs text-ink-400">
                {isAr ? 'لا توجد مهام مفتوحة حالياً.' : 'No open tasks to link right now.'}
              </p>
            ) : (
              <ul className="max-h-72 space-y-2 overflow-y-auto pe-1">
                {openTasks.slice(0, 10).map((tk) => {
                  const selected = activeTask?.id === tk.id;
                  return (
                    <li key={tk.id}>
                      <button
                        type="button"
                        onClick={() => setActiveTask(selected ? null : tk)}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 rounded-xl border p-2.5 text-start transition',
                          selected
                            ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-500/15'
                            : 'border-ink-100 hover:border-brand-200 dark:border-ink-800 dark:hover:border-brand-500/30',
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-ink-900 dark:text-white">{tk.title}</p>
                          <p className="mt-0.5 flex items-center gap-2 text-[11px] text-ink-400">
                            <span>{spaceMap.get(tk.workspace_id) || 'Space'}</span>
                            {tk.estimated_minutes > 0 && (
                              <span className="inline-flex items-center gap-0.5">
                                <Clock className="size-3" /> {formatMinutes(tk.estimated_minutes)}
                              </span>
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <PriorityBadge priority={tk.priority} compact />
                          {selected && <CheckCircle2 className="size-4 text-brand-500" />}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
