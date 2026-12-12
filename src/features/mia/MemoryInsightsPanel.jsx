import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Info, Lightbulb, ListChecks, RefreshCw } from 'lucide-react';
import Button from '../../components/ui/Button';
import { Select } from '../../components/ui/FormControls';
import { useT } from '../../contexts/LanguageContext';
import { getMemorySummary } from '../../services/memory.service';
import { buildMemoryInsights } from '../../../supabase/functions/_shared/memoryInsights.js';

/**
 * "What MIA sees from your memory": the same bounded summary and rules MIA uses,
 * split into Facts / Observations / Suggestions / Limits, each with its evidence.
 */
export default function MemoryInsightsPanel() {
  const { lang } = useT();
  const isAr = lang === 'ar';
  const tr = (en, ar) => (isAr ? ar : en);
  const [months, setMonths] = useState('6');
  const [state, setState] = useState({ loading: true, error: null, insights: null });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    const { data, error } = await getMemorySummary(Number(months));
    setState({ loading: false, error, insights: error ? null : buildMemoryInsights(data, { lang: isAr ? 'ar' : 'en' }) });
  }, [months, isAr]);

  useEffect(() => { load(); }, [load]);

  const { loading, error, insights } = state;

  const Section = ({ icon: Icon, title, children, tone }) => (
    <div className="space-y-1.5">
      <p className={`flex items-center gap-1.5 text-xs font-semibold ${tone}`}>
        <Icon className="size-3.5" />
        {title}
      </p>
      {children}
    </div>
  );

  return (
    <div className="space-y-3 rounded-xl border border-ink-200 p-3 text-xs dark:border-ink-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-ink-900 dark:text-white">{tr('What MIA sees from your memory', 'اللي MIA شايفاه من ذاكرتك')}</p>
        <div className="flex items-center gap-2">
          <Select
            aria-label={tr('Period', 'الفترة')}
            value={months}
            onChange={(e) => setMonths(e.target.value)}
            options={[
              { value: '3', label: tr('3 months', '3 شهور') },
              { value: '6', label: tr('6 months', '6 شهور') },
              { value: '12', label: tr('12 months', '12 شهر') },
            ]}
            className="w-auto"
          />
          <Button size="sm" variant="ghost" icon={RefreshCw} loading={loading} onClick={load}>{tr('Refresh', 'تحديث')}</Button>
        </div>
      </div>

      {error && (
        <p className="text-rose-600">{tr('Analysis is not available on this server yet.', 'التحليل مش متاح على السيرفر لسه.')} ({error.message})</p>
      )}

      {insights && (
        <div className="space-y-3">
          <Section icon={BarChart3} title={tr('Facts', 'حقائق')} tone="text-ink-700 dark:text-ink-200">
            {insights.facts.length
              ? <ul className="list-disc space-y-1 ps-5 text-ink-600 dark:text-ink-300">{insights.facts.map((f) => <li key={f}>{f}</li>)}</ul>
              : <p className="text-ink-400">{tr('Nothing recorded in this period.', 'مفيش حاجة اتسجلت في الفترة دي.')}</p>}
          </Section>

          {insights.observations.length > 0 && (
            <Section icon={ListChecks} title={tr('Observations', 'ملاحظات')} tone="text-brand-700 dark:text-brand-200">
              <ul className="space-y-1.5">
                {insights.observations.map((o) => (
                  <li key={o.text}>
                    <p className="text-ink-800 dark:text-ink-100">{o.text}</p>
                    <p className="text-ink-400">{tr('Evidence', 'الدليل')}: {o.evidence}</p>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {insights.recommendations.length > 0 && (
            <Section icon={Lightbulb} title={tr('Suggestions', 'اقتراحات')} tone="text-amber-700 dark:text-amber-300">
              <ul className="space-y-1.5">
                {insights.recommendations.map((r) => (
                  <li key={r.text}>
                    <p className="text-ink-800 dark:text-ink-100">{r.text}</p>
                    <p className="text-ink-400">{tr('Because', 'السبب')}: {r.evidence}</p>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {insights.limits.length > 0 && (
            <Section icon={Info} title={tr('Not enough data to say', 'مفيش بيانات كفاية عشان نقول')} tone="text-ink-500">
              <ul className="list-disc space-y-1 ps-5 text-ink-400">{insights.limits.map((l) => <li key={l}>{l}</li>)}</ul>
            </Section>
          )}
        </div>
      )}
    </div>
  );
}
