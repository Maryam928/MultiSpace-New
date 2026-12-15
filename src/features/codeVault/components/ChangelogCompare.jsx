import { useState, useEffect } from 'react';
import { ArrowLeftRight, GitCompare, Calendar } from 'lucide-react';
import Card, { CardHeader } from '../../../components/ui/Card';
import { Select } from '../../../components/ui/FormControls';
import { formatShortDate, formatRelative } from '../../../utils/format';
import { useT } from '../../../contexts/LanguageContext';

/** Pick two versions and read their changelogs side by side. */
export default function ChangelogCompare({ versions = [] }) {
  const { t } = useT();
  const [a, setA] = useState('');
  const [b, setB] = useState('');

  useEffect(() => {
    if (versions.length >= 2) {
      setA(versions[1]?.id || '');
      setB(versions[0]?.id || '');
    } else if (versions.length === 1) {
      setA(versions[0]?.id || '');
      setB(versions[0]?.id || '');
    }
  }, [versions]);

  if (versions.length < 2) return null;

  const options = versions.map((v) => ({
    value: v.id,
    label: v.version_label || v.version_name || 'Version',
  }));

  const left = versions.find((v) => v.id === a) || versions[1];
  const right = versions.find((v) => v.id === b) || versions[0];

  return (
    <Card>
      <CardHeader
        title={t('ui.compare_changelogs')}
        subtitle={t('ui.sidebyside_release_notes_comparison_across_proje')}
        icon={ArrowLeftRight}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {[
          [left, a, setA, 'From (Older)', 'peach'],
          [right, b, setB, 'To (Newer)', 'brand'],
        ].map(([v, value, setValue, label]) => (
          <div
            key={label}
            className="rounded-2xl border border-ink-100 bg-ink-50/70 p-4 dark:border-ink-800 dark:bg-ink-850"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="text-xs font-bold tracking-wider text-ink-400 uppercase">
                {label}
              </span>
              <Select
                aria-label={`${label} version`}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                options={options}
                className="h-8 w-auto text-xs font-mono"
              />
            </div>
            {v ? (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs text-ink-400">
                  <Calendar className="size-3" />
                  <span>
                    {formatShortDate(v.created_at)} ({formatRelative(v.created_at)})
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-ink-700 dark:text-ink-200 whitespace-pre-line">
                  {v.changelog || v.version_notes || 'No changelog recorded.'}
                </p>
              </div>
            ) : (
              <p className="text-xs text-ink-400">{t('ui.select_a_version_above_to_view_notes')}</p>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
