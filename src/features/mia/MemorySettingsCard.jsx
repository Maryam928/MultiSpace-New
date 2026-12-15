import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Brain, Download, Eraser, Pause, Play } from 'lucide-react';
import Card, { CardHeader } from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import { Select } from '../../components/ui/FormControls';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useT } from '../../contexts/LanguageContext';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import { workspaceChoiceLabel } from '../../lib/workspaceLabels';
import {
  MEMORY_CONSENT_TEXT_AR,
  MEMORY_CONSENT_TEXT_EN,
  enableMemory,
  forgetMemory,
  getMemorySettings,
  getMemoryStats,
  importMemoryHistory,
  pauseMemory,
  resumeMemory,
} from '../../services/memory.service';
import { formatRelative } from '../../utils/format';
import MemoryInsightsPanel from './MemoryInsightsPanel';

const PERIODS = [
  { value: '7', days: 7 },
  { value: '30', days: 30 },
  { value: '90', days: 90 },
  { value: 'all', days: null },
];

/** Consent + settings for MIA Personal Memory (opt-in). */
export default function MemorySettingsCard() {
  const { user } = useAuth();
  const { toast } = useToast();
  const { lang } = useT();
  const { workspaces } = useWorkspaces();
  const isAr = lang === 'ar';
  const tr = (en, ar) => (isAr ? ar : en);
  const C = isAr ? MEMORY_CONSENT_TEXT_AR : MEMORY_CONSENT_TEXT_EN;

  const [settings, setSettings] = useState(null);
  const [stats, setStats] = useState({ captured: 0, imported: 0 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [period, setPeriod] = useState('30');
  const [space, setSpace] = useState('');
  const [confirmForget, setConfirmForget] = useState(false);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    const s = await getMemorySettings(user.id);
    setSettings(s.data);
    setLoadError(s.error);
    if (s.data) {
      const st = await getMemoryStats();
      setStats(st.data);
    }
    setLoading(false);
  }, [user?.id]);

  useEffect(() => { load(); }, [load]);

  const run = async (key, fn, okTitle) => {
    setBusy(key);
    const { data, error } = await fn();
    setBusy(null);
    if (error) {
      toast({ type: 'error', title: tr('Could not update MIA memory', 'تعذّر تحديث ذاكرة MIA'), description: error.message });
      return null;
    }
    if (okTitle) toast({ type: 'success', title: okTitle });
    await load();
    return data ?? true;
  };

  const handleImport = async () => {
    const data = await run('import', importMemoryHistory);
    if (data) {
      toast({
        type: 'success',
        title: tr(`Imported ${data.imported ?? 0} completed task(s)`, `اتستوردت ${data.imported ?? 0} مهمة مكتملة`),
        description: tr('Marked as “observed”: who completed them is unknown.', 'متعلّمة "متلاحظة": مين اللي خلّصها مش معروف.'),
      });
    }
  };

  const handleForget = async () => {
    const p = PERIODS.find((x) => x.value === period);
    const from = p?.days ? new Date(Date.now() - p.days * 86400000).toISOString() : null;
    const removed = await run('forget', () => forgetMemory({ from, workspaceId: space || null }));
    setConfirmForget(false);
    if (removed !== null) {
      toast({ type: 'success', title: tr(`${removed} event(s) removed from your memory`, `اتمسح ${removed} حدث من ذاكرتك`) });
    }
  };

  const periodLabel = {
    7: tr('Last 7 days', 'آخر 7 أيام'),
    30: tr('Last 30 days', 'آخر 30 يوم'),
    90: tr('Last 90 days', 'آخر 90 يوم'),
    all: tr('All time', 'كل التاريخ'),
  };

  if (loading) {
    return <Card><CardHeader title={C.title} icon={Brain} /><p className="text-xs text-ink-400">{tr('Loading…', 'بيحمّل…')}</p></Card>;
  }

  if (loadError) {
    return (
      <Card>
        <CardHeader title={C.title} icon={Brain} />
        <p className="text-xs text-rose-600">
          {tr('MIA memory is not available yet on this server.', 'ذاكرة MIA مش متاحة لسه على السيرفر ده.')} ({loadError.message})
        </p>
      </Card>
    );
  }

  // ── Not consented: show the approved consent text (in the site language) ──────────────────
  if (!settings) {
    return (
      <Card>
        <CardHeader title={C.title} icon={Brain} />
        <div className="space-y-3 text-sm leading-relaxed text-ink-700 dark:text-ink-200">
          <p>{C.intro}</p>
          <p>{C.recorded}</p>
          <ul className="list-disc space-y-1 ps-5">
            {C.points.map((p) => <li key={p}>{p}</li>)}
          </ul>
          <p className="font-medium">{C.agreement}</p>
          <Button icon={Brain} loading={busy === 'enable'} onClick={() => run('enable', enableMemory, tr('MIA memory is on', 'ذاكرة MIA اتفعّلت'))}>
            {C.button}
          </Button>
        </div>
      </Card>
    );
  }

  const active = settings.status === 'active';

  return (
    <Card>
      <CardHeader
        title={C.title}
        icon={Brain}
        subtitle={active
          ? tr('Recording is on', 'التسجيل شغّال')
          : tr(`Paused ${settings.paused_at ? formatRelative(settings.paused_at) : ''} — nothing is recorded`, `متوقفة مؤقتًا ${settings.paused_at ? formatRelative(settings.paused_at) : ''} — مفيش أي تسجيل`)}
      />
      <div className="space-y-5 text-sm">
        <div className="rounded-xl bg-ink-50 p-3 text-xs text-ink-600 dark:bg-ink-850 dark:text-ink-300">
          <p className="font-semibold text-ink-900 dark:text-white">{tr('What is recorded', 'إيه اللي بيتسجل')}</p>
          <p className="mt-1">{tr(
            'Task created, completed, status and estimate changes in your spaces, and your own focus sessions. Titles and numbers only.',
            'إنشاء المهام وإكمالها وتغيير حالتها وتقديرها في مساحاتك، وجلسات التركيز بتاعتك. العناوين والأرقام بس.',
          )}</p>
          <p className="mt-2 font-semibold text-ink-900 dark:text-white">{tr('What is never recorded', 'إيه اللي عمره ما بيتسجل')}</p>
          <p className="mt-1">{tr('File contents, source code, messages.', 'محتوى الملفات، الكود، الرسايل.')}</p>
          <p className="mt-2">{tr(
            `${stats.captured} event(s) recorded since you turned it on · ${stats.imported} imported from older history (who completed those is unknown).`,
            `${stats.captured} حدث اتسجل من ساعة التفعيل · ${stats.imported} مستورد من التاريخ القديم (مين اللي خلّصها مش معروف).`,
          )}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {active ? (
            <Button variant="secondary" icon={Pause} loading={busy === 'pause'} onClick={() => run('pause', pauseMemory, tr('Recording paused', 'التسجيل وقف مؤقتًا'))}>
              {tr('Pause recording', 'إيقاف مؤقت')}
            </Button>
          ) : (
            <Button icon={Play} loading={busy === 'resume'} onClick={() => run('resume', resumeMemory, tr('Recording resumed', 'التسجيل رجع'))}>
              {tr('Resume recording', 'استئناف التسجيل')}
            </Button>
          )}
          <Button variant="secondary" icon={Download} disabled={!active} loading={busy === 'import'} onClick={handleImport}>
            {tr('Import completed tasks', 'استيراد المهام المكتملة القديمة')}
          </Button>
        </div>
        {settings.last_import_at && (
          <p className="text-xs text-ink-400">{tr('Last import', 'آخر استيراد')}: {formatRelative(settings.last_import_at)}</p>
        )}

        <MemoryInsightsPanel />

        <div className="space-y-2 rounded-xl border border-ink-200 p-3 dark:border-ink-700">
          <p className="font-semibold text-ink-900 dark:text-white">{tr('Forget part of your history', 'مسح جزء من تاريخك')}</p>
          <div className="flex flex-wrap gap-2">
            <Select
              aria-label={tr('Period', 'الفترة')}
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              options={PERIODS.map((p) => ({ value: p.value, label: periodLabel[p.value] }))}
              className="w-auto"
            />
            <Select
              aria-label={tr('Space', 'المساحة')}
              value={space}
              onChange={(e) => setSpace(e.target.value)}
              options={[{ value: '', label: tr('All spaces', 'كل المساحات') }, ...workspaces.map((w) => ({ value: w.id, label: workspaceChoiceLabel(w, tr('Shared', 'مشتركة')) }))]}
              className="w-auto"
            />
            <Button variant="danger" icon={Eraser} onClick={() => setConfirmForget(true)}>
              {tr('Forget', 'مسح')}
            </Button>
          </div>
          <p className="text-xs text-ink-400">{tr('Only your memory is affected. Tasks and files are not deleted.', 'ده بيمسح من ذاكرتك بس. المهام والملفات مش هتتحذف.')}</p>
        </div>
      </div>

      <Modal
        open={confirmForget}
        onClose={() => busy !== 'forget' && setConfirmForget(false)}
        title={tr('Forget this history?', 'مسح التاريخ ده؟')}
        size="sm"
        footer={(
          <>
            <Button variant="ghost" onClick={() => setConfirmForget(false)} disabled={busy === 'forget'}>{tr('Cancel', 'إلغاء')}</Button>
            <Button variant="danger" icon={Eraser} loading={busy === 'forget'} onClick={handleForget}>{tr('Forget permanently', 'مسح نهائي')}</Button>
          </>
        )}
      >
        <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/70 p-3 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-200">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" />
          <span>
            {periodLabel[period]} · {space ? workspaceChoiceLabel(workspaces.find((w) => w.id === space), tr('Shared', 'مشتركة')) : tr('All spaces', 'كل المساحات')}.{' '}
            {tr('These memory events will be deleted and cannot be recovered.', 'الأحداث دي هتتمسح من ذاكرتك ومش هينفع ترجع.')}
          </span>
        </div>
      </Modal>
    </Card>
  );
}
