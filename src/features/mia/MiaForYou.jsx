import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Brain, ChevronRight, Lightbulb, Rocket } from 'lucide-react';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import { useAuth } from '../../contexts/AuthContext';
import { useT } from '../../contexts/LanguageContext';
import { getMemorySettings, getMemorySummary, getMiaIdeas, getWorkPatterns } from '../../services/memory.service';
import { buildMemoryInsights, buildWorkStyleInsights } from '../../../supabase/functions/_shared/memoryInsights.js';

const IDEAS_TTL_MS = 12 * 60 * 60 * 1000;

function readIdeasCache(userId, lang) {
  try {
    const c = JSON.parse(localStorage.getItem(`mia-ideas:${userId}`) || 'null');
    return c && c.lang === lang && Date.now() - c.at < IDEAS_TTL_MS ? c : null;
  } catch {
    return null;
  }
}

/**
 * "For you": suggestions built from the user's own Personal Memory.
 *  - Work-style and progress suggestions are computed by fixed rules (no AI) and
 *    only appear when there is enough history; each shows its evidence.
 *  - Project ideas come from MIA only when the user asks (one AI call, cached 12 h).
 */
/**
 * `inline`: shown under the empty chat as a row of cards (no side padding).
 * Otherwise: the compact side-column version.
 */
export default function MiaForYou({ onAsk, disabled, inline = false }) {
  const { user } = useAuth();
  const { lang } = useT();
  const isAr = lang === 'ar';
  const tr = (en, ar) => (isAr ? ar : en);

  const [state, setState] = useState({ loading: true, enabled: false, error: null, style: null, progress: null });
  const [open, setOpen] = useState(false);
  const [ideas, setIdeas] = useState(null); // { ideas, insufficient?, completed?, at }
  const [ideasBusy, setIdeasBusy] = useState(false);
  const [ideasError, setIdeasError] = useState(null);

  const load = useCallback(async () => {
    if (!user?.id) return;
    const s = await getMemorySettings(user.id);
    if (s.error || !s.data) {
      setState({ loading: false, enabled: false, error: s.error, style: null, progress: null });
      return;
    }
    const [p, sum] = await Promise.all([getWorkPatterns(3), getMemorySummary(6)]);
    const code = isAr ? 'ar' : 'en';
    setState({
      loading: false,
      enabled: true,
      error: p.error || sum.error,
      style: p.error ? null : buildWorkStyleInsights(p.data, { lang: code }),
      progress: sum.error ? null : buildMemoryInsights(sum.data, { lang: code }),
    });
    setIdeas(readIdeasCache(user.id, code));
  }, [user?.id, isAr]);

  useEffect(() => { load(); }, [load]);

  const items = useMemo(() => [
    ...(state.style?.suggestions || []),
    ...(state.progress?.recommendations || []),
  ], [state.style, state.progress]);
  const limits = [...(state.style?.limits || []), ...(state.progress?.limits || [])];

  const askIdeas = async () => {
    setIdeasBusy(true);
    setIdeasError(null);
    const { data, error } = await getMiaIdeas(isAr ? 'ar' : 'en');
    setIdeasBusy(false);
    if (error) {
      setIdeasError(error.code);
      return;
    }
    const value = { ...data, at: Date.now(), lang: isAr ? 'ar' : 'en' };
    setIdeas(value);
    if (!data.insufficient) {
      try { localStorage.setItem(`mia-ideas:${user.id}`, JSON.stringify(value)); } catch { /* ignore */ }
    }
  };

  const ideasErrorText = {
    memory_unavailable: tr('Memory analysis is not available on this server yet.', 'تحليل الذاكرة مش متاح على السيرفر لسه.'),
    not_deployed: tr('MIA is not updated on this server yet.', 'MIA لسه ماتحدّثتش على السيرفر.'),
    rate_limited: tr('Too many requests — try again in a minute.', 'طلبات كتير — المحاولة تاني بعد دقيقة.'),
  };

  if (state.loading) return null;

  // Memory off: explain, link to the consent screen. Nothing is suggested.
  if (!state.enabled) {
    return (
      <div className={inline ? 'space-y-2 text-start' : 'space-y-2 px-4 pt-4'}>
        <p className="text-[10px] font-semibold tracking-[0.14em] text-ink-500 uppercase">{tr('For you', 'اقتراحات مخصصة')}</p>
        <Link
          to="/app/settings?tab=memory"
          className="flex items-start gap-2 rounded-lg border border-dashed border-ink-300 px-2.5 py-2 text-xs text-ink-600 hover:border-brand-300 hover:text-brand-700 dark:border-ink-700 dark:text-ink-300"
        >
          <Brain className="mt-0.5 size-3.5 shrink-0 text-brand-600 dark:text-brand-300" />
          <span>{tr('Turn on MIA memory to get suggestions based on how you work.', 'تفعيل ذاكرة MIA بيطلّع اقتراحات مبنية على طريقة الشغل.')}</span>
        </Link>
      </div>
    );
  }

  const Item = ({ it, compact }) => (
    <li className="rounded-e-xl border border-s-[3px] border-ink-200 border-s-brand-500 bg-white px-3 py-2.5 dark:border-ink-800 dark:border-s-brand-400 dark:bg-ink-900">
      <p className="text-xs font-medium text-ink-800 dark:text-ink-100">{it.text}</p>
      <p className={compact ? 'mt-0.5 line-clamp-2 text-[11px] text-ink-400' : 'mt-0.5 text-[11px] text-ink-400'}>
        {tr('Because', 'السبب')}: {it.evidence}
      </p>
    </li>
  );

  return (
    <div className={inline ? 'space-y-2 text-start' : 'space-y-2 px-4 pt-4'}>
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-semibold tracking-[0.14em] text-ink-500 uppercase">{tr('For you', 'اقتراحات مخصصة')}</p>
        <button type="button" onClick={() => setOpen(true)} className="flex items-center text-[11px] font-semibold text-brand-600 dark:text-brand-300">
          {tr('See all', 'الكل')} <ChevronRight className="size-3 rtl:rotate-180" />
        </button>
      </div>
      {items.length ? (
        <ul className={inline ? 'grid gap-2 sm:grid-cols-2' : 'space-y-1.5'}>{items.slice(0, 2).map((it) => <Item key={it.text} it={it} compact />)}</ul>
      ) : (
        <p className="rounded-lg bg-ink-50 px-2.5 py-2 text-[11px] text-ink-500 dark:bg-ink-850 dark:text-ink-400">
          {state.error
            ? tr('Suggestions are not available on this server yet.', 'الاقتراحات مش متاحة على السيرفر لسه.')
            : tr('Not enough history yet for personal suggestions. Keep working — they appear on their own.', 'لسه مفيش تاريخ كفاية لاقتراحات شخصية، ومع استمرار الشغل هتظهر لوحدها.')}
        </p>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={tr('Suggestions for you', 'اقتراحات مخصصة')} size="lg"
        description={tr('Built only from your own MIA memory. Each suggestion shows the history behind it.', 'مبنية من ذاكرة MIA بتاعتك بس. كل اقتراح معاه التاريخ اللي بيستند عليه.')}>
        <div className="space-y-5 text-sm">
          <section className="space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
              <Lightbulb className="size-3.5" /> {tr('How you work best', 'أنسب طريقة للشغل')}
            </p>
            {items.length
              ? <ul className="space-y-1.5">{items.map((it) => <Item key={it.text} it={it} />)}</ul>
              : <p className="text-xs text-ink-400">{tr('Nothing to suggest yet.', 'مفيش اقتراحات لسه.')}</p>}
            {limits.length > 0 && (
              <details className="text-[11px] text-ink-400">
                <summary className="cursor-pointer">{tr('What MIA cannot tell yet', 'اللي MIA لسه ماتقدرش تقوله')}</summary>
                <ul className="mt-1 list-disc space-y-0.5 ps-5">{limits.map((l) => <li key={l}>{l}</li>)}</ul>
              </details>
            )}
          </section>

          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-brand-700 dark:text-brand-200">
                <Rocket className="size-3.5" /> {tr('Project ideas', 'أفكار مشاريع')}
              </p>
              <Button size="sm" variant="secondary" loading={ideasBusy} disabled={disabled} onClick={askIdeas}>
                {ideas?.ideas?.length ? tr('New ideas', 'أفكار جديدة') : tr('Suggest ideas', 'اقتراح أفكار')}
              </Button>
            </div>
            <p className="text-[11px] text-ink-400">{tr(
              'MIA reads your own completed and open tasks and suggests what could come next. Ideas are suggestions, not facts.',
              'MIA بتقرا مهامك المكتملة والمفتوحة وبتقترح الخطوة الجاية. دي أفكار مش حقائق.',
            )}</p>
            {ideasError && <p className="text-xs text-rose-600">{ideasErrorText[ideasError] || tr('Could not get ideas right now.', 'ماقدرتش أجيب أفكار دلوقتي.')}</p>}
            {ideas?.insufficient && (
              <p className="text-xs text-ink-500">{tr(
                `Not enough of your history yet: ideas need at least ${ideas.needed} completed tasks in your memory (you have ${ideas.completed}).`,
                `تاريخك لسه مش كفاية: الأفكار محتاجة ${ideas.needed} مهام مكتملة على الأقل في ذاكرتك (عندك ${ideas.completed}).`,
              )}</p>
            )}
            {ideas?.ideas?.length > 0 && (
              <ul className="space-y-2">
                {ideas.ideas.map((idea) => (
                  <li key={idea.title} className="space-y-1 rounded-lg border border-ink-200 p-3 dark:border-ink-800">
                    <p className="font-semibold text-ink-900 dark:text-white">{idea.title}</p>
                    <p className="text-xs text-ink-500">{tr('Why', 'ليه')}: {idea.why}</p>
                    {idea.first_step && <p className="text-xs text-ink-600 dark:text-ink-300">{tr('First step', 'أول خطوة')}: {idea.first_step}</p>}
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => { setOpen(false); onAsk?.(tr(`Help me start: ${idea.title}. ${idea.first_step || ''}`, `ساعديني أبدأ: ${idea.title}. ${idea.first_step || ''}`)); }}
                      className="text-xs font-semibold text-brand-600 disabled:opacity-50 dark:text-brand-300"
                    >
                      {tr('Ask MIA about it', 'سؤال MIA عنها')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </Modal>
    </div>
  );
}
