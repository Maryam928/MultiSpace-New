import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Brain, CalendarCheck, ChartDonut, ChatsTeardrop, CheckSquareOffset, FolderSimpleStar, HourglassMedium, Path, Pause, Planet, Play,
  PlugsConnected, Vault,
} from '@phosphor-icons/react';
import { PUBLIC_BTN } from '../layout/PublicFrame';
import { cn } from '../../utils/cn';
import { ORBIT_MARKUP } from './orbitMarkup';

/**
 * The landing page's promo "film": a self-running showcase built from real product shots
 * (public/landing/promo/<feature>-<lang>-<light|dark>.webp, made by local-test/shoot-promo.mjs, in the
 * violet theme the public pages always use).
 * Logo intro, one calm scene per feature (soft cross-fades), logo + call to action.
 * Plays only while on screen, loops, can be paused, and stays still for reduced motion.
 */

// One scene per feature: icon, title, one line, a floating chip, and `origin`, the part of the shot
// the camera eases toward (in %, left-to-right layout; mirrored for Arabic).
const SCENES = [
  { key: 'spaces', icon: Planet, origin: [50, 43], chip: ['4 active Spaces', '4 مساحات شغّالة'],
    en: ['Spaces', 'A Space for every part of your work.'], ar: ['مساحاتي', 'مساحة لكل جزء من الشغل.'] },
  { key: 'tasks', icon: CheckSquareOffset, origin: [46, 55], chip: ['Board · List · Table · Calendar', 'لوحة · قائمة · جدول · تقويم'],
    en: ['Tasks', 'Board, list, table and calendar, with shared assignees.'], ar: ['المهام', 'لوحة وقائمة وجدول وتقويم، وأكتر من مسؤول للمهمة.'] },
  { key: 'schedule', icon: CalendarCheck, origin: [62, 55], chip: ['Placed in your work hours', 'اتحطّت في ساعات الشغل'],
    en: ['Smart schedule', 'Tasks land in your working hours by themselves.'], ar: ['الجدول الذكي', 'المهام بتتحط في ساعات الشغل لوحدها.'] },
  { key: 'focus', icon: HourglassMedium, origin: [32, 43], chip: ['25:00 of deep work', '25 دقيقة تركيز'],
    en: ['Focus Timer', 'Deep work, measured to the minute.'], ar: ['مؤقت التركيز', 'تركيز عميق بأرقام واضحة.'] },
  { key: 'journey', icon: Path, origin: [74, 16], chip: ['50% of the way there', 'نص الطريق خلص'],
    en: ['My Journey', 'Milestones that show real progress.'], ar: ['رحلتي', 'محطات بتوضّح التقدّم الحقيقي.'] },
  { key: 'files', icon: FolderSimpleStar, origin: [58, 40], chip: ['Every file in its place', 'كل ملف في مكانه'],
    en: ['Files', 'Every file, inside its Space.'], ar: ['الملفات', 'كل ملف جوه مساحته.'] },
  { key: 'vault', icon: Vault, origin: [55, 30], chip: ['Every version saved', 'كل الإصدارات محفوظة'],
    en: ['Code Vault', 'Every version of your code, with its history.'], ar: ['خزنة الكود', 'كل إصدار من الكود محفوظ بتاريخه.'] },
  { key: 'mia', icon: Brain, origin: [50, 40], chip: ['Answers in seconds', 'إجابة في ثواني'],
    en: ['MIA Assistant', 'Questions about the day, answered from your Spaces.'], ar: ['مساعد MIA', 'إجابات عن اليوم من قلب المساحات.'] },
  { key: 'chat', icon: ChatsTeardrop, origin: [50, 37], chip: ['Messages beside the work', 'الرسايل جنب الشغل'],
    en: ['Chat', 'The conversation stays next to the work.'], ar: ['المحادثات', 'الكلام بيفضل جنب الشغل.'] },
  { key: 'apps', icon: PlugsConnected, origin: [50, 50], chip: ['One click to connect', 'ضغطة واحدة للربط'],
    en: ['Connected Apps', 'The tools you already use, one click away.'], ar: ['التطبيقات المتصلة', 'الأدوات اللي بتستخدمها، على بعد ضغطة.'] },
  { key: 'resources', icon: ChartDonut, origin: [50, 45], chip: ['Storage at a glance', 'المساحة في نظرة'],
    en: ['Resources', 'Storage and progress, at a glance.'], ar: ['الموارد', 'المساحة والتقدّم في نظرة واحدة.'] },
];

const INTRO_MS = 3000;
const SCENE_MS = 3400;
const OUTRO_MS = 5000;
// Timeline: 0 = intro, 1..8 = features, 9 = outro.
const STEPS = [INTRO_MS, ...SCENES.map(() => SCENE_MS), OUTRO_MS];
const LAST = STEPS.length - 1;
// Where the soft light sits on each step: it drifts across the stage from cut to cut.
const GLOW = [[50, 45], [78, 30], [22, 70], [70, 75], [30, 25], [80, 55], [25, 40], [65, 20], [35, 75], [75, 45], [20, 25], [60, 65], [50, 45]];

function useReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return undefined;
    const on = () => setReduced(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return reduced;
}

export default function PromoFilm({ lang, mode }) {
  const ar = lang === 'ar';
  const base = import.meta.env.BASE_URL;
  const reduced = useReducedMotion();
  const stageRef = useRef(null);

  const [step, setStep] = useState(0);
  const [prev, setPrev] = useState(null); // the scene being wiped away
  const [inView, setInView] = useState(false);
  const [near, setNear] = useState(false); // load the shots only once the film is close
  const [userPaused, setUserPaused] = useState(null); // null = not chosen yet
  const [pageHidden, setPageHidden] = useState(false);
  const [started, setStarted] = useState(false); // first time on screen: the film starts from its first frame
  useEffect(() => { if (inView) setStarted(true); }, [inView]);

  // Reduced motion: still until someone presses play.
  const paused = userPaused ?? reduced;
  const playing = inView && !paused && !pageHidden;
  // Reduced motion plays slower, with fades only.
  const slow = reduced ? 1.7 : 1;

  useEffect(() => {
    const el = stageRef.current;
    if (!el || !('IntersectionObserver' in window)) { setInView(true); setNear(true); return undefined; }
    const nearIo = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); nearIo.disconnect(); } }, { rootMargin: '600px 0px' });
    const viewIo = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.45 });
    nearIo.observe(el); viewIo.observe(el);
    return () => { nearIo.disconnect(); viewIo.disconnect(); };
  }, []);

  useEffect(() => {
    const on = () => setPageHidden(document.hidden);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  const goTo = useCallback((next) => {
    setStep((cur) => {
      if (cur === next) return cur;
      setPrev(cur);
      return next;
    });
  }, []);

  // Clear the outgoing scene once the wipe is over.
  useEffect(() => {
    if (prev === null) return undefined;
    const t = setTimeout(() => setPrev(null), 700);
    return () => clearTimeout(t);
  }, [prev, step]);

  // The clock: counts only while playing, so a pause resumes where it stopped.
  const elapsedRef = useRef(0);
  useEffect(() => { elapsedRef.current = 0; }, [step]);
  useEffect(() => {
    if (!playing) return undefined;
    const duration = STEPS[step] * slow;
    const startedAt = performance.now() - elapsedRef.current;
    const t = setTimeout(() => goTo(step === LAST ? 0 : step + 1), Math.max(0, duration - elapsedRef.current));
    return () => { clearTimeout(t); elapsedRef.current = Math.min(duration, performance.now() - startedAt); };
  }, [playing, step, slow, goTo]);

  const shot = (key) => `${base}landing/promo/${key}-${lang}-${mode}.webp`;
  const togglePlay = () => setUserPaused(!paused);

  const renderScene = (i, role) => {
    const common = { 'aria-hidden': role === 'out' ? true : undefined };
    const cls = cn('pf-scene', role === 'out' ? 'pf-scene--out' : 'pf-scene--in', i === 0 && 'pf-scene--intro');
    if (i === 0 || i === LAST) {
      const outro = i === LAST;
      return (
        <div key={`s${i}`} className={cn(cls, 'pf-scene--brand')} {...common}>
          <div className="pf-brand">
            {/* The same planet as the dashboard, centred, in the theme's colors. */}
            <div className="pf-orbit-box" aria-hidden="true">
              <span className="pf-pulse" />
              <span className="pf-pulse pf-pulse--late" />
              <div className="pf-orbit-wrap" dangerouslySetInnerHTML={{ __html: ORBIT_MARKUP }} />
            </div>
            <p className="pf-wordmark" dir="ltr">Multi<span>Space</span></p>
            <p className="pf-tagline">
              {outro
                ? (ar ? 'مكان واحد هادي لكل حاجة.' : 'One calm place for everything.')
                : (ar ? 'كل شغلك، في مكانه الصح.' : 'All your work, in the right place.')}
            </p>
            {outro && (
              <div className="pf-cta">
                <Link to="/register" className={PUBLIC_BTN.light} tabIndex={role === 'out' ? -1 : undefined}>
                  {ar ? 'يلا نبدأ' : 'Get started'}
                  <ArrowRight className="size-4 rtl:rotate-180" weight="bold" />
                </Link>
              </div>
            )}
          </div>
        </div>
      );
    }
    const s = SCENES[i - 1];
    const [title, line] = ar ? s.ar : s.en;
    const Icon = s.icon;
    const [ox, oy] = s.origin;
    const fx = ar ? 100 - ox : ox; // the shots are mirrored in Arabic
    const num = String(i).padStart(2, '0');
    return (
      <div key={`s${i}`} className={cls} {...common}>
        <div className="pf-copy">
          <div className="pf-meta">
            <span className="pf-icon" aria-hidden="true"><Icon weight="duotone" /></span>
            <span className="pf-index tabular-nums" dir="ltr">{num} / {String(SCENES.length).padStart(2, '0')}</span>
          </div>
          <h3 className="pf-title">
            <span className="sr-only">{title}</span>
            <span aria-hidden="true">
              {title.split(' ').map((w, k) => (
                <span key={k} className="pf-word"><span style={{ animationDelay: `${200 + k * 90}ms` }}>{w}</span></span>
              ))}
            </span>
          </h3>
          <p className="pf-line">{line}</p>
        </div>
        <div className="pf-stack">
          <div className="pf-glass">
            <div className="pf-glass-view">
              {near && (
                <img
                  src={shot(s.key)}
                  alt={ar ? `شاشة ${title} في MultiSpace` : `The ${title} screen in MultiSpace`}
                  width={1600}
                  height={999}
                  className="pf-shot"
                  style={{ transformOrigin: `${fx}% ${oy}%` }}
                  decoding="async"
                />
              )}
              <span className="pf-shine" aria-hidden="true" />
            </div>
          </div>
          {/* A small glass chip floats over the corner of the screen. */}
          <div className="pf-chip" aria-hidden="true">
            <span className="pf-chip-icon"><Icon weight="fill" /></span>
            <span>{ar ? s.chip[1] : s.chip[0]}</span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <section className="mx-auto max-w-[1160px] px-5 pt-20 sm:px-8 sm:pt-24" aria-labelledby="promo-film-title">
      <div className="lp-reveal max-w-[620px]">
        <h2 id="promo-film-title" className="text-[28px] leading-tight font-semibold tracking-[-0.02em] sm:text-[36px]">
          {ar ? 'جولة سريعة في MultiSpace.' : 'MultiSpace in motion.'}
        </h2>
        <p className="mt-3 text-[15px] leading-7 text-ink-500 dark:text-ink-400">
          {ar ? 'كل أجزاء البرنامج في أقل من دقيقة.' : 'Every part of the app in under a minute.'}
        </p>
      </div>

      <div className="lp-reveal mt-8">
        <div
          ref={stageRef}
          className={cn('pf-stage dashboard-hero', reduced && 'pf-stage--calm', !playing && 'pf-stage--paused', !started && !reduced && 'pf-stage--idle')}
          style={{ '--pf-scene': `${SCENE_MS * slow}ms`, '--pf-intro': `${INTRO_MS * slow}ms`, '--pf-outro': `${OUTRO_MS * slow}ms`, '--pf-now': `${STEPS[step] * slow}ms`, '--gx': `${ar ? 100 - GLOW[step % GLOW.length][0] : GLOW[step % GLOW.length][0]}%`, '--gy': `${GLOW[step % GLOW.length][1]}%` }}
          role="region"
          aria-roledescription={ar ? 'فيديو تعريفي' : 'promo video'}
          aria-label={ar ? 'فيديو تعريفي عن MultiSpace' : 'MultiSpace promo video'}
        >
          <span className="pf-glow" aria-hidden="true" />
          <span className="pf-glow pf-glow--two" aria-hidden="true" />
          {/* Announced only while paused, so a screen reader is not interrupted every two seconds. */}
          <div className="pf-scenes" aria-live={paused ? 'polite' : 'off'}>
            {prev !== null && prev !== step && renderScene(prev, 'out')}
            {renderScene(step, 'in')}
          </div>

          <div className="pf-controls">
            <div className="pf-dots">
              {STEPS.map((_, i) => (
                <button
                  key={i === step ? `on-${step}` : i}
                  type="button"
                  className="pf-dot"
                  aria-current={i === step ? 'true' : undefined}
                  aria-label={i === 0 ? (ar ? 'البداية' : 'Start') : i === LAST ? (ar ? 'النهاية' : 'End') : (ar ? SCENES[i - 1].ar[0] : SCENES[i - 1].en[0])}
                  onClick={() => goTo(i)}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={togglePlay}
              className="pf-play"
              aria-label={paused ? (ar ? 'تشغيل الفيديو التعريفي' : 'Play the promo video') : (ar ? 'إيقاف الفيديو التعريفي مؤقتًا' : 'Pause the promo video')}
            >
              {paused ? <Play className="size-4" weight="fill" /> : <Pause className="size-4" weight="fill" />}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
