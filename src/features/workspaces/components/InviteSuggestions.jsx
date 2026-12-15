import { useEffect, useMemo, useState } from 'react';
import { Check, Users, X } from 'lucide-react';
import Avatar from '../../../components/ui/Avatar';
import Button from '../../../components/ui/Button';
import Spinner from '../../../components/ui/Spinner';
import { listInviteSuggestions } from '../../../services/invites.service';

/**
 * Quick pick of people the owner already deals with (chat, contacts, shared
 * Spaces, accepted invites). Only names and avatars are shown, never emails:
 * the server resolves the email when the invite is sent.
 */
export default function InviteSuggestions({ open, selected, onChange, excludeIds, t }) {
  const [expanded, setExpanded] = useState(false);
  const [people, setPeople] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) {
      setExpanded(false);
      setQuery('');
      return;
    }
    if (!expanded || people) return;
    let cancelled = false;
    setLoading(true);
    listInviteSuggestions().then(({ data, error: apiErr }) => {
      if (cancelled) return;
      setLoading(false);
      if (apiErr) {
        setError(apiErr.message);
        return;
      }
      setPeople(data);
    });
    return () => {
      cancelled = true;
    };
  }, [open, expanded, people]);

  const visible = useMemo(() => {
    const hidden = new Set(excludeIds || []);
    const q = query.trim().toLowerCase();
    return (people || []).filter((p) => !hidden.has(p.id)
      && (!q || String(p.display_name || '').toLowerCase().includes(q)));
  }, [people, excludeIds, query]);

  const selectedIds = new Set(selected.map((p) => p.id));

  function toggle(person) {
    onChange(selectedIds.has(person.id)
      ? selected.filter((p) => p.id !== person.id)
      : [...selected, person]);
  }

  return (
    <div className="space-y-2">
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((p) => (
            <span key={p.id} className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 py-0.5 ps-0.5 pe-2 text-xs font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-200">
              <Avatar name={p.display_name || ''} src={p.avatar_url || ''} size="sm" className="size-6 text-[10px] ring-0" />
              {p.display_name || t('invites.someone')}
              <button
                type="button"
                onClick={() => toggle(p)}
                className="rounded-full p-0.5 hover:bg-brand-100 dark:hover:bg-brand-500/25"
                aria-label={t('invites.known.remove', { name: p.display_name || '' })}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <Button type="button" size="sm" variant="secondary" icon={Users} onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
        {expanded ? t('invites.known.hide') : t('invites.known.open')}
      </Button>

      {expanded && (
        <div className="rounded-xl border border-ink-100 p-2 dark:border-ink-800">
          {loading ? (
            <div className="flex items-center gap-2 p-2 text-sm text-ink-500"><Spinner className="size-4" />{t('invites.loading')}</div>
          ) : error ? (
            <p className="p-2 text-sm text-rose-600 dark:text-rose-300">{error}</p>
          ) : (people || []).length === 0 ? (
            <p className="p-2 text-sm text-ink-500 dark:text-ink-400">{t('invites.known.empty')}</p>
          ) : (
            <>
              {(people || []).length > 6 && (
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('invites.known.search')}
                  aria-label={t('invites.known.search')}
                  className="mb-2 w-full rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-sm dark:border-ink-700 dark:bg-ink-900"
                />
              )}
              <ul className="max-h-48 space-y-1 overflow-y-auto">
                {visible.map((p) => {
                  const on = selectedIds.has(p.id);
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggle(p)}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-start text-sm transition ${
                          on ? 'bg-brand-50 dark:bg-brand-500/15' : 'hover:bg-ink-50 dark:hover:bg-ink-800/60'
                        }`}
                      >
                        <Avatar name={p.display_name || ''} src={p.avatar_url || ''} size="sm" className="ring-0" />
                        <span className="min-w-0 flex-1 truncate font-medium text-ink-900 dark:text-white">
                          {p.display_name || t('invites.someone')}
                        </span>
                        {on && <Check className="size-4 shrink-0 text-brand-600 dark:text-brand-300" />}
                      </button>
                    </li>
                  );
                })}
                {visible.length === 0 && (
                  <li className="p-2 text-sm text-ink-500 dark:text-ink-400">{t('invites.known.none')}</li>
                )}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
