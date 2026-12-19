import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { ArrowRight, BookOpenText, Briefcase, Check, CheckCircle, Code, Heart, HourglassMedium, Planet, X } from '@phosphor-icons/react';
import Button from '../../components/ui/Button';
import AnimatedLogo from '../../components/ui/AnimatedLogo';
import { useLanguage } from '../../contexts/LanguageContext';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import { createTask } from '../../services/tasks.service';
import { cn } from '../../utils/cn';

/**
 * First-run experience.
 *  - <OnboardingWelcome>: a 3-step window for someone with no Spaces yet
 *    (what it is for → name the first Space → add a first task).
 *  - <GettingStarted>: a small checklist on the Dashboard that fills in from real
 *    activity and disappears once everything is done (or when dismissed).
 * Both remember per account, on this device.
 */
const doneKey = (uid) => `ms-onboarding-done:${uid}`;
const checklistKey = (uid) => `ms-getting-started-hidden:${uid}`;
const readFlag = (key) => { try { return localStorage.getItem(key) === '1'; } catch { return false; } };
const writeFlag = (key) => { try { localStorage.setItem(key, '1'); } catch { /* storage unavailable */ } };

const USES = [
  { id: 'study', icon: BookOpenText, color: 'sky', iconKey: 'book-open', en: ['Study', 'Courses, lectures and exams'], ar: ['مذاكرة', 'كورسات ومحاضرات وامتحانات'], task: ['Review this week’s lecture', 'مراجعة محاضرة الأسبوع ده'] },
  { id: 'coding', icon: Code, color: 'violet', iconKey: 'braces', en: ['Coding', 'Projects and repositories'], ar: ['برمجة', 'مشاريع ومستودعات كود'], task: ['Plan the next feature', 'تخطيط الميزة الجاية'] },
  { id: 'work', icon: Briefcase, color: 'peach', iconKey: 'briefcase', en: ['Work', 'Clients, meetings and deliverables'], ar: ['شغل', 'عملاء واجتماعات وتسليمات'], task: ['Prepare for Monday’s meeting', 'التحضير لاجتماع الاتنين'] },
  { id: 'personal', icon: Heart, color: 'mint', iconKey: 'heart', en: ['Personal', 'Habits, health and hobbies'], ar: ['شخصي', 'عادات وصحة وهوايات'], task: ['Plan this week’s workouts', 'تخطيط تمارين الأسبوع'] },
];

function tomorrowAtFive() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(17, 0, 0, 0);
  return d.toISOString();
}

export function OnboardingWelcome({ userId, firstName }) {
  const { lang } = useLanguage();
  const ar = lang === 'ar';
  const { workspaces, loading, createSpace, refreshWorkspaces } = useWorkspaces();
  const ownsNothing = !loading && workspaces.length === 0;
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [use, setUse] = useState(null);
  const [spaceName, setSpaceName] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [space, setSpace] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (userId && ownsNothing && !readFlag(doneKey(userId))) setOpen(true);
  }, [userId, ownsNothing]);

  const finish = () => { writeFlag(doneKey(userId)); setOpen(false); };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !busy) finish(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  if (!open) return null;

  const chosen = USES.find((u) => u.id === use);
  const pickUse = (u) => {
    setUse(u.id);
    setSpaceName((ar ? u.ar : u.en)[0]);
    setTaskTitle(u.task[ar ? 1 : 0]);
  };

  const makeSpace = async (e) => {
    e.preventDefault();
    if (!spaceName.trim() || busy) return;
    setBusy(true); setError('');
    const { data, error: err } = await createSpace({ name: spaceName, icon: chosen?.iconKey, color: chosen?.color, type: chosen?.id || 'custom' });
    setBusy(false);
    if (err) { setError(err.message); return; }
    setSpace(data); setStep(2);
  };

  const makeTask = async (e) => {
    e.preventDefault();
    if (!taskTitle.trim() || busy || !space) return;
    setBusy(true); setError('');
    const { error: err } = await createTask({ userId, workspaceId: space.id, title: taskTitle, deadline: tomorrowAtFive() });
    setBusy(false);
    if (err) { setError(err.message); return; }
    await refreshWorkspaces?.(true);
    setStep(3);
  };

  const steps = ar ? ['الاستخدام', 'أول مساحة', 'أول مهمة'] : ['Use', 'First Space', 'First task'];
  const input = 'h-11 w-full rounded-lg border border-ink-200 bg-white px-3.5 text-[15px] text-ink-900 outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 dark:border-ink-700 dark:bg-ink-900 dark:text-white';

  return createPortal(
    <div className="ms-onb fixed inset-0 z-[70] grid place-items-center bg-ink-950/50 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="onb-title">
      <div className="ms-onb__panel relative w-full max-w-[560px] overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-ink-900">
        {step < 3 && (
          <button type="button" onClick={finish} disabled={busy} className="absolute end-3 top-3 z-10 rounded-lg p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white" aria-label={ar ? 'تخطي' : 'Skip'}>
            <X className="size-4" weight="bold" />
          </button>
        )}

        {/* Planet header */}
        <div className="dashboard-hero relative h-[132px] overflow-hidden text-white">
          <img src={`${import.meta.env.BASE_URL}multispace-orbit.svg`} alt="" className="dashboard-orbit pointer-events-none absolute -end-28 -top-16 h-[170px] w-[360px] max-w-none opacity-80" />
          <div className="relative z-10 flex h-full flex-col justify-end px-7 pb-5">
            {step < 3 && (
              <ol className="flex items-center gap-2 text-[11.5px] font-medium text-white/70" aria-label={ar ? 'الخطوات' : 'Steps'}>
                {steps.map((label, i) => (
                  <li key={label} className="flex items-center gap-2" aria-current={i === step ? 'step' : undefined}>
                    <span className={cn('grid size-5 place-items-center rounded-full text-[10.5px] tabular-nums ring-1', i < step ? 'bg-[#dff9a8] text-[#1f2a12] ring-transparent' : i === step ? 'bg-white text-ink-950 ring-transparent' : 'ring-white/30')}>
                      {i < step ? <Check className="size-3" weight="bold" /> : i + 1}
                    </span>
                    <span className={cn(i === step && 'text-white')}>{label}</span>
                    {i < steps.length - 1 && <span className="mx-1 h-px w-5 bg-white/25" />}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>

        <div key={step} className="ms-onb__body px-7 pt-6 pb-7">
          {step === 0 && (
            <>
              <h2 id="onb-title" className="text-[22px] font-semibold tracking-[-0.02em]">
                {ar ? `أهلًا ${firstName}، ومرحبًا في MultiSpace.` : `Welcome, ${firstName}.`}
              </h2>
              <p className="mt-1.5 text-sm leading-6 text-ink-500 dark:text-ink-400">
                {ar ? 'هيكون استخدامه في إيه أكتر حاجة؟ بنجهّز أول مساحة على أساسها، وممكن إضافة غيرها بعدين.' : 'What will you mostly use it for? We’ll set up your first Space around it. You can add more later.'}
              </p>
              <div className="mt-5 grid grid-cols-2 gap-2.5">
                {USES.map((u) => {
                  const [title, hint] = ar ? u.ar : u.en;
                  const on = use === u.id;
                  return (
                    <button key={u.id} type="button" onClick={() => pickUse(u)} aria-pressed={on}
                      className={cn('group flex items-start gap-3 rounded-xl border p-3.5 text-start transition', on ? 'border-brand-500 bg-brand-50 ring-4 ring-brand-500/10 dark:bg-brand-500/10' : 'border-ink-200 hover:border-ink-300 hover:bg-ink-50 dark:border-ink-700 dark:hover:bg-ink-800')}>
                      <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg transition', on ? 'bg-brand-600 text-on-brand' : 'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300')}>
                        <u.icon className="size-[18px]" weight="regular" />
                      </span>
                      <span>
                        <span className="block text-sm font-semibold">{title}</span>
                        <span className="mt-0.5 block text-xs leading-5 text-ink-500 dark:text-ink-400">{hint}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-6 flex items-center justify-between">
                <button type="button" onClick={finish} className="text-sm font-medium text-ink-500 hover:text-ink-800 dark:hover:text-ink-200">{ar ? 'تخطي دلوقتي' : 'Skip for now'}</button>
                <Button onClick={() => setStep(1)} disabled={!use}>
                  {ar ? 'التالي' : 'Continue'} <ArrowRight className="size-4 rtl:rotate-180" weight="bold" />
                </Button>
              </div>
            </>
          )}

          {step === 1 && (
            <form onSubmit={makeSpace}>
              <h2 id="onb-title" className="text-[22px] font-semibold tracking-[-0.02em]">{ar ? 'اسم أول مساحة' : 'Name your first Space'}</h2>
              <p className="mt-1.5 text-sm leading-6 text-ink-500 dark:text-ink-400">
                {ar ? 'المساحة فيها مهامها وملفاتها وملاحظاتها ومواعيدها، منفصلة عن أي حاجة تانية.' : 'A Space keeps its own tasks, files, notes and deadlines, apart from everything else.'}
              </p>
              <label htmlFor="onb-space" className="mt-5 block text-sm font-medium">{ar ? 'اسم المساحة' : 'Space name'}</label>
              <input id="onb-space" autoFocus maxLength={60} value={spaceName} onChange={(e) => setSpaceName(e.target.value)} className={cn(input, 'mt-2')} placeholder={ar ? 'مثلًا: الترم التاني' : 'e.g. Spring semester'} />
              {error && <p role="alert" className="mt-2 text-sm text-rose-600">{error}</p>}
              <div className="mt-6 flex items-center justify-between">
                <button type="button" onClick={() => setStep(0)} className="text-sm font-medium text-ink-500 hover:text-ink-800 dark:hover:text-ink-200">{ar ? 'رجوع' : 'Back'}</button>
                <Button type="submit" loading={busy} disabled={!spaceName.trim()}>{ar ? 'إنشاء المساحة' : 'Create Space'}</Button>
              </div>
            </form>
          )}

          {step === 2 && (
            <form onSubmit={makeTask}>
              <h2 id="onb-title" className="text-[22px] font-semibold tracking-[-0.02em]">{ar ? 'أول مهمة' : 'Add a first task'}</h2>
              <p className="mt-1.5 text-sm leading-6 text-ink-500 dark:text-ink-400">
                {ar ? `حاجة صغيرة محتاجة تخلص في "${space?.name}". ميعادها بكرة الساعة 5، ويتغير في أي وقت.` : `Something small to get done in “${space?.name}”. It’s due tomorrow at 5 pm; change it any time.`}
              </p>
              <label htmlFor="onb-task" className="mt-5 block text-sm font-medium">{ar ? 'المهمة' : 'Task'}</label>
              <input id="onb-task" autoFocus maxLength={200} value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} className={cn(input, 'mt-2')} />
              {error && <p role="alert" className="mt-2 text-sm text-rose-600">{error}</p>}
              <div className="mt-6 flex items-center justify-between">
                <button type="button" onClick={() => setStep(3)} className="text-sm font-medium text-ink-500 hover:text-ink-800 dark:hover:text-ink-200">{ar ? 'بعدين' : 'Later'}</button>
                <Button type="submit" loading={busy} disabled={!taskTitle.trim()}>{ar ? 'إضافة المهمة' : 'Add task'}</Button>
              </div>
            </form>
          )}

          {step === 3 && (
            <div className="text-center">
              <div className="mx-auto -mt-1 grid place-items-center"><AnimatedLogo mode="intro" size={64} decorative /></div>
              <h2 id="onb-title" className="mt-4 text-[22px] font-semibold tracking-[-0.02em]">{ar ? 'كله جاهز!' : 'You’re all set.'}</h2>
              <p className="mx-auto mt-1.5 max-w-[380px] text-sm leading-6 text-ink-500 dark:text-ink-400">
                {ar ? 'المساحة الأولى جاهزة. جلسة تركيز قصيرة دلوقتي بداية ممتازة.' : 'Your first Space is ready. A short focus session is a great way to begin.'}
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                <Button variant="secondary" onClick={finish}>{ar ? 'فتح الرئيسية' : 'Go to dashboard'}</Button>
                <Link to="/app/focus" onClick={finish} className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-on-brand transition hover:bg-brand-700">
                  <HourglassMedium className="size-4" weight="bold" />{ar ? 'بدء جلسة تركيز' : 'Start focusing'}
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Dashboard checklist: fills in from real activity. */
export function GettingStarted({ userId, hasSpace, hasTask, hasDone, hasFocus, ready = true }) {
  const { lang } = useLanguage();
  const ar = lang === 'ar';
  const [hidden, setHidden] = useState(() => readFlag(checklistKey(userId)));
  useEffect(() => { setHidden(readFlag(checklistKey(userId))); }, [userId]);

  const items = useMemo(() => [
    { done: hasSpace, to: '/app/spaces', icon: Planet, en: 'Create a Space', ar: 'إنشاء مساحة' },
    { done: hasTask, to: '/app/tasks', icon: CheckCircle, en: 'Add a task', ar: 'إضافة مهمة' },
    { done: hasDone, to: '/app/tasks', icon: Check, en: 'Complete a task', ar: 'إنهاء مهمة' },
    { done: hasFocus, to: '/app/focus', icon: HourglassMedium, en: 'Finish a focus session', ar: 'جلسة تركيز كاملة' },
  ], [hasSpace, hasTask, hasDone, hasFocus]);
  const count = items.filter((i) => i.done).length;
  if (!ready || !userId || hidden || count === items.length) return null;
  const pct = Math.round((count / items.length) * 100);

  return (
    <section className="ms-getting-started rounded-xl border border-ink-200 bg-white p-4 sm:p-5 dark:border-ink-800 dark:bg-ink-900" aria-labelledby="gs-title">
      <div className="flex items-center gap-4">
        <span className="ms-gs-ring grid size-11 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums" style={{ '--gs': `${pct}%` }}>
          <span className="grid size-9 place-items-center rounded-full bg-white dark:bg-ink-900">{count}/{items.length}</span>
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="gs-title" className="text-[15px] font-semibold">{ar ? 'البداية مع MultiSpace' : 'Getting started'}</h2>
          <p className="text-[13px] text-ink-500 dark:text-ink-400">{ar ? 'أربع خطوات صغيرة عشان الصورة تكمل.' : 'Four small steps to see the whole thing.'}</p>
        </div>
        <button type="button" onClick={() => { writeFlag(checklistKey(userId)); setHidden(true); }} className="rounded-lg p-1.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200" aria-label={ar ? 'إخفاء' : 'Hide'}>
          <X className="size-4" weight="bold" />
        </button>
      </div>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {items.map((it) => (
          <li key={it.en}>
            <Link to={it.to} className={cn('flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-[13px] font-medium transition', it.done ? 'border-transparent bg-ink-50 text-ink-400 line-through decoration-ink-300 dark:bg-ink-800/60' : 'border-ink-200 hover:border-brand-300 hover:bg-brand-50/60 dark:border-ink-700 dark:hover:bg-brand-500/10')}>
              <span className={cn('grid size-5 shrink-0 place-items-center rounded-full', it.done ? 'bg-emerald-500 text-white' : 'ring-1 ring-ink-300 dark:ring-ink-600')}>
                {it.done && <Check className="size-3" weight="bold" />}
              </span>
              {ar ? it.ar : it.en}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
