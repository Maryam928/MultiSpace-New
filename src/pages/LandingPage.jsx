import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Brain, ChatsTeardrop, CheckCircle, CheckSquareOffset, FolderSimpleStar, HourglassMedium, LockKey, Planet, ShieldCheck, UsersThree,
} from '@phosphor-icons/react';
import PublicFrame, { PUBLIC_BTN } from '../components/layout/PublicFrame';
import PromoFilm from '../components/landing/PromoFilm';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import { cn } from '../utils/cn';

/** localStorage flag: the landing page opens by itself only on the first visit. */
export const WELCOME_SEEN_KEY = 'ms-welcome-seen';

const FEATURES = [
  {
    icon: Planet,
    en: ['Spaces for every part of your work', 'Keep study, projects, clients and teams apart. Each Space has its own tasks, files, notes and deadlines.'],
    ar: ['مساحة لكل جزء من شغلك', 'الدراسة والمشاريع والعملاء والفرق، كل واحد في مكانه. لكل مساحة مهامها وملفاتها وملاحظاتها ومواعيدها.'],
  },
  {
    icon: CheckSquareOffset,
    en: ['Tasks that plan themselves', 'Board, list, table and calendar views, priorities, shared assignees and smart scheduling across every Space.'],
    ar: ['مهام بتترتب لوحدها', 'عرض لوحة وقائمة وجدول وتقويم، أولويات، أكتر من مسؤول عن المهمة، وجدولة ذكية لكل المساحات.'],
  },
  {
    icon: HourglassMedium,
    en: ['Focus, measured', 'A focus timer linked to your tasks, daily goals and a clear record of where your time went.'],
    ar: ['تركيز بأرقام واضحة', 'مؤقت تركيز مربوط بالمهام، أهداف يومية، وسجل واضح للوقت راح فين.'],
  },
  {
    icon: FolderSimpleStar,
    en: ['Files and code in one place', 'Organised files per Space, plus a Code Vault with version history for your projects.'],
    ar: ['الملفات والكود في مكان واحد', 'ملفات منظمة لكل مساحة، وخزنة كود فيها تاريخ الإصدارات للمشاريع.'],
  },
  {
    icon: Brain,
    en: ['MIA, an assistant that knows your context', 'Ask what is overdue, what to do next or whether deadlines clash. MIA reads your Spaces and never changes anything.'],
    ar: ['MIA، مساعد فاهم سياق شغلك', 'إيه المتأخر؟ إيه الخطوة الجاية؟ فيه مواعيد متضاربة؟ MIA بيقرا المساحات ومش بيغيّر أي حاجة.'],
  },
  {
    icon: UsersThree,
    en: ['Built for sharing', 'Invite editors and viewers, chat inside the workspace, and share a read-only copy when that is all someone needs.'],
    ar: ['معمول للمشاركة', 'دعوة أعضاء للتعديل أو للمشاهدة، محادثات جوه مساحة العمل، ومشاركة نسخة للقراءة بس لما يكون ده المطلوب.'],
  },
];

const STEPS = [
  { en: ['Create your Spaces', 'One for each project, course, client or team.'], ar: ['إنشاء المساحات', 'مساحة لكل مشروع أو مادة أو عميل أو فريق.'] },
  { en: ['Add tasks and files', 'Set priorities and deadlines; MultiSpace lays out your day.'], ar: ['إضافة المهام والملفات', 'تحديد الأولويات والمواعيد، وMultiSpace يرتب اليوم.'] },
  { en: ['Focus and follow progress', 'Work in focus sessions and watch every Space move forward.'], ar: ['تركيز ومتابعة', 'جلسات تركيز، ومتابعة كل مساحة وهي بتتقدم.'] },
];

/**
 * Public product page. "/" opens it by itself only on someone's first visit (RootRedirect);
 * afterwards it stays reachable at /welcome and from the log-in page.
 */
export default function LandingPage() {
  const { lang } = useLanguage();
  const { resolved } = useTheme();
  const ar = lang === 'ar';
  const base = import.meta.env.BASE_URL;

  const rootRef = useRef(null);

  useEffect(() => {
    try { localStorage.setItem(WELCOME_SEEN_KEY, '1'); } catch { /* storage unavailable */ }
  }, []);

  // Scroll reveal: anything marked .lp-reveal / .lp-shot / .lp-steps gets .is-in once it is in view.
  useEffect(() => {
    const nodes = rootRef.current?.querySelectorAll('.lp-reveal, .lp-shot, .lp-steps') || [];
    if (!('IntersectionObserver' in window)) { nodes.forEach((n) => n.classList.add('is-in')); return undefined; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.12 });
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [lang]);

  return (
    <PublicFrame sectionLinks>
      <main ref={rootRef}>
        {/* Hero: the dark "planet" card, same language as the dashboard. */}
        <section className="mx-auto max-w-[1160px] px-5 pt-8 sm:px-8 sm:pt-12">
          <div className="dashboard-hero relative isolate overflow-hidden rounded-2xl px-6 py-12 text-white sm:px-12 sm:py-16">
            <span className="lp-glow" aria-hidden="true" />
            <img
              src={`${base}multispace-orbit.svg`}
              alt=""
              className="dashboard-orbit pointer-events-none absolute -end-24 top-4 h-[220px] w-[460px] max-w-none opacity-40 sm:end-0 sm:top-8 sm:h-[250px] sm:w-[530px] sm:opacity-60 lg:opacity-100"
            />
            {/* Floating product chips around the planet (large screens). */}
            <div className="pointer-events-none absolute inset-0 hidden lg:block" aria-hidden="true">
              <div className="lp-chip end-[34%] top-[16%]">
                <CheckCircle className="size-5 text-emerald-300" weight="fill" />
                <span>{ar ? 'تقرير المعمل' : 'Lab report'}<small>{ar ? 'اتعمل · قبل الميعاد بيومين' : 'Done · 2 days early'}</small></span>
              </div>
              <div className="lp-chip lp-chip--b end-[6%] bottom-[14%]">
                <span className="lp-ring" />
                <span>{ar ? 'جلسة تركيز' : 'Focus session'}<small className="tabular-nums">18:42 {ar ? 'متبقي' : 'left'}</small></span>
              </div>
              <div className="lp-chip lp-chip--c end-[30%] bottom-[10%]">
                <Brain className="size-5 text-[#dff9a8]" weight="regular" />
                <span>MIA<small>{ar ? 'مهمتين محتاجين اهتمام النهارده' : '2 tasks need attention today'}</small></span>
              </div>
            </div>
            <div className="ms-stagger relative z-10 max-w-[520px]">
              <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/85 ring-1 ring-white/15">
                <span className="size-1.5 rounded-full bg-emerald-400" />
                {ar ? 'مساحة عمل واحدة لكل حاجة' : 'One workspace for everything'}
              </p>
              <h1 className="mt-5 text-[34px] leading-[1.1] font-semibold tracking-[-0.03em] sm:text-[52px]">
                {ar ? <>كل شغلك، <span className="lp-shine">في مكانه الصح.</span></> : <>All your work, <span className="lp-shine">in the right place.</span></>}
              </h1>
              <p className="mt-5 max-w-[480px] text-[15px] leading-7 text-white/75 sm:text-base">
                {ar
                  ? 'MultiSpace بيجمع المساحات والمهام والتركيز والملفات ومساعد ذكي في مكان واحد هادي، عشان التركيز يكون دايمًا على الحاجة الصح.'
                  : 'MultiSpace brings your Spaces, tasks, focus time, files and an AI assistant into one calm place, so you always work on the right thing.'}
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link to="/register" className={PUBLIC_BTN.light}>
                  {ar ? 'يلا نبدأ' : 'Get started'}
                  <ArrowRight className="size-4 rtl:rotate-180" weight="bold" />
                </Link>
                <Link to="/login" className={PUBLIC_BTN.ghostDark}>{ar ? 'عندي حساب بالفعل' : 'I already have an account'}</Link>
              </div>
            </div>
          </div>
        </section>

        {/* Product preview: the real dashboard, in the visitor's language, theme and light/dark. */}
        <section className="mx-auto max-w-[1160px] px-5 pt-10 sm:px-8 sm:pt-14" aria-label={ar ? 'شكل البرنامج' : 'Product preview'}>
          <div className="lp-shot-wrap"><div className="lp-shot overflow-hidden rounded-2xl border border-ink-200 bg-white p-2 shadow-[0_30px_80px_-40px_rgb(27_23_40/0.35)] dark:border-ink-800 dark:bg-ink-900">
            {/* One shot per language x theme x light/dark (local-test/shoot-landing.mjs). */}
            <img src={`${base}landing/dashboard-${lang}-lavender-haze-${resolved}.jpg`} alt={ar ? 'لوحة التحكم في MultiSpace' : 'The MultiSpace dashboard'} width={2160} height={1350} className="block h-auto w-full rounded-xl" loading="lazy" />
          </div></div>
        </section>

        {/* Promo film: logo intro, one quick scene per feature, logo + call to action. */}
        <PromoFilm lang={lang} mode={resolved} />

        {/* Features */}
        <section id="features" className="mx-auto max-w-[1160px] scroll-mt-20 px-5 pt-20 sm:px-8 sm:pt-24">
          <div className="lp-reveal max-w-[620px]">
            <h2 className="text-[28px] leading-tight font-semibold tracking-[-0.02em] sm:text-[36px]">
              {ar ? 'كل اللي يلزم، من غير زحمة.' : 'Everything you need, nothing in the way.'}
            </h2>
            <p className="mt-3 text-[15px] leading-7 text-ink-500 dark:text-ink-400">
              {ar ? 'أدوات الشغل اليومية متجمعة في برنامج واحد بتصميم واحد، بدل التنقل بين خمس برامج.' : 'Your everyday tools in one product with one design, instead of switching between five apps.'}
            </p>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, en, ar: arText }, i) => {
              const [title, body] = ar ? arText : en;
              return (
                <article key={en[0]} data-delay={(i % 3) + 1} className="lp-reveal lp-card rounded-xl border border-ink-200 bg-white p-6 dark:border-ink-800 dark:bg-ink-900">
                  <span className="lp-icon grid size-10 place-items-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
                    <Icon className="size-5" weight="regular" />
                  </span>
                  <h3 className="mt-5 text-base font-semibold">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-ink-500 dark:text-ink-400">{body}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="mx-auto max-w-[1160px] scroll-mt-20 px-5 pt-20 sm:px-8 sm:pt-24">
          <h2 className="lp-reveal text-[28px] leading-tight font-semibold tracking-[-0.02em] sm:text-[36px]">
            {ar ? 'البداية في دقايق.' : 'Up and running in minutes.'}
          </h2>
          <ol className="lp-steps mt-10 grid gap-4 md:grid-cols-3">
            {STEPS.map((step, i) => {
              const [title, body] = ar ? step.ar : step.en;
              return (
                <li key={step.en[0]} data-delay={i + 1} className="lp-reveal lp-card relative rounded-xl border border-ink-200 bg-white p-6 dark:border-ink-800 dark:bg-ink-900">
                  <span className="grid size-8 place-items-center rounded-full bg-ink-900 text-sm font-semibold text-white tabular-nums dark:bg-white dark:text-ink-950">{i + 1}</span>
                  <h3 className="mt-5 text-base font-semibold">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-ink-500 dark:text-ink-400">{body}</p>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Trust */}
        <section className="mx-auto max-w-[1160px] px-5 pt-20 sm:px-8 sm:pt-24">
          <div className="grid gap-4 md:grid-cols-3">
            {[
              { icon: LockKey, en: ['Private by default', 'Each Space is visible only to you until you invite someone.'], ar: ['خاص من الأول', 'كل مساحة ظاهرة لصاحبها بس، لحد ما يدعو حد.'] },
              { icon: ShieldCheck, en: ['You control access', 'Editor, viewer or read-only copy: pick exactly what each person can do.'], ar: ['التحكم في إيدك', 'تعديل أو مشاهدة أو نسخة للقراءة: تحديد دقيق لصلاحيات كل شخص.'] },
              { icon: ChatsTeardrop, en: ['English and Arabic', 'A full right-to-left Arabic interface, not a translation added at the end.'], ar: ['عربي وإنجليزي', 'واجهة عربي كاملة من اليمين للشمال، مش ترجمة متضافة في الآخر.'] },
            ].map(({ icon: Icon, en, ar: arText }) => {
              const [title, body] = ar ? arText : en;
              return (
                <div key={en[0]} className="lp-reveal flex gap-4 rounded-xl p-2">
                  <Icon className="mt-0.5 size-6 shrink-0 text-brand-600 dark:text-brand-300" weight="regular" />
                  <div>
                    <h3 className="font-semibold">{title}</h3>
                    <p className="mt-1 text-sm leading-6 text-ink-500 dark:text-ink-400">{body}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Final call to action */}
        <section className="mx-auto max-w-[1160px] px-5 py-20 sm:px-8 sm:py-24">
          <div className={cn('lp-reveal dashboard-hero relative overflow-hidden rounded-2xl px-6 py-12 text-center text-white sm:px-12')}>
            <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.02em] sm:text-[34px]">
              {ar ? 'وقت ترتيب الشغل.' : 'Ready to bring order to your work?'}
            </h2>
            <p className="mx-auto mt-3 max-w-[460px] text-[15px] text-white/75">
              {ar ? 'إنشاء الحساب وأول مساحة في دقايق.' : 'Create your account and set up your first Space.'}
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link to="/register" className={PUBLIC_BTN.light}>{ar ? 'إنشاء حساب' : 'Create account'}</Link>
              <Link to="/login" className={PUBLIC_BTN.ghostDark}>{ar ? 'تسجيل الدخول' : 'Log in'}</Link>
            </div>
          </div>
        </section>
      </main>
    </PublicFrame>
  );
}
