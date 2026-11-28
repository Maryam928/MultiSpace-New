import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, ListTodo, FileText, Braces, Plug, CornerDownLeft, Layers } from 'lucide-react';
import { tasks, files, codeProjects, shortcuts } from '../../data/sampleData';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import { MAIN_NAV, SECONDARY_NAV } from '../../lib/navigation';
import { useT } from '../../contexts/LanguageContext';
import { cn } from '../../utils/cn';

/** Builds the searchable index from user spaces and sample data. */
function buildIndex(userSpaces = []) {
  const pages = [...MAIN_NAV, ...SECONDARY_NAV].map((n) => ({ id: `page-${n.to}`, group: 'Pages', icon: n.icon, title: n.label, to: n.to }));
  const spaces = userSpaces.map((w) => ({ id: w.id, group: 'Spaces', icon: Layers, title: w.name, subtitle: w.description, to: `/app/w/${w.id}` }));
  const spaceMap = new Map(userSpaces.map((w) => [w.id, w.name]));
  const taskItems = tasks.map((t) => ({ id: t.id, group: 'Tasks', icon: ListTodo, title: t.title, subtitle: spaceMap.get(t.workspace_id) || 'Space', to: `/app/w/${t.workspace_id}/tasks` }));
  const fileItems = files.map((f) => ({ id: f.id, group: 'Files', icon: FileText, title: f.name, subtitle: spaceMap.get(f.workspace_id) || 'Space', to: `/app/w/${f.workspace_id}/files` }));
  const projectItems = codeProjects.map((p) => ({ id: p.id, group: 'Code Vault', icon: Braces, title: p.name, subtitle: p.language, to: `/app/w/${p.workspace_id}/vault` }));
  const appItems = shortcuts.map((s) => ({ id: s.id, group: 'Connected Apps', icon: Plug, title: s.name, subtitle: spaceMap.get(s.workspace_id) || 'Space', to: `/app/w/${s.workspace_id}/apps` }));
  return [...pages, ...spaces, ...taskItems, ...fileItems, ...projectItems, ...appItems];
}

/**
 * Search box in the top bar. Opens a command-palette style dialog
 * (also with Ctrl/⌘ + K) that searches sample data and navigates on select.
 */
export default function GlobalSearch() {
  const { workspaces } = useWorkspaces();
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const navigate = useNavigate();
  const index = useMemo(() => buildIndex(workspaces), [workspaces]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return index.filter((i) => i.group === 'Pages' || i.group === 'Spaces');
    return index.filter((i) => `${i.title} ${i.subtitle || ''}`.toLowerCase().includes(q)).slice(0, 30);
  }, [query, index]);

  useEffect(() => {
    function onKey(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => setActiveIndex(0), [query]);

  function select(item) {
    setOpen(false);
    navigate(item.to);
  }

  function onInputKey(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && results[activeIndex]) {
      select(results[activeIndex]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  // Group results while keeping one flat index for keyboard navigation.
  let flat = -1;
  const groups = results.reduce((acc, item) => {
    (acc[item.group] ||= []).push(item);
    return acc;
  }, {});

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-10 w-full max-w-md items-center gap-2 rounded-xl border border-ink-200 bg-white px-3 text-sm text-ink-400 transition hover:border-brand-300 hover:text-ink-600 dark:border-ink-700 dark:bg-ink-850 dark:hover:border-brand-500/50 dark:hover:text-ink-200"
      >
        <Search className="size-4" />
        <span className="flex-1 truncate text-start">{t('topbar.search')}</span>
        <kbd className="hidden rounded-md border border-ink-200 bg-ink-50 px-1.5 py-0.5 font-sans text-[11px] font-semibold text-ink-500 sm:inline dark:border-ink-700 dark:bg-ink-800 dark:text-ink-400" dir="ltr">
          Ctrl K
        </kbd>
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[10vh]" role="dialog" aria-modal="true" aria-label="Search">
          <div className="absolute inset-0 animate-fade-in bg-ink-950/40 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <div className="relative w-full max-w-xl animate-pop-in overflow-hidden rounded-3xl border border-ink-200 bg-white shadow-lift dark:border-ink-700 dark:bg-ink-900">
            <div className="flex items-center gap-3 border-b border-ink-100 px-5 dark:border-ink-800">
              <Search className="size-5 text-brand-500" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onInputKey}
                placeholder={t('topbar.search')}
                aria-label={t('topbar.search')}
                className="h-14 flex-1 bg-transparent text-base text-ink-900 placeholder:text-ink-400 focus:outline-none dark:text-white"
              />
              <kbd className="rounded-md border border-ink-200 px-1.5 py-0.5 text-[11px] font-semibold text-ink-400 dark:border-ink-700">Esc</kbd>
            </div>
            <div className="max-h-[55vh] overflow-y-auto p-2">
              {results.length === 0 && <p className="px-4 py-10 text-center text-sm text-ink-500">No results for “{query}”.</p>}
              {Object.entries(groups).map(([group, items]) => (
                <div key={group} className="mb-1">
                  <p className="px-3 pt-2 pb-1 text-[11px] font-bold tracking-wider text-ink-400 uppercase">{group}</p>
                  {items.map((item) => {
                    flat += 1;
                    const i = flat;
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setActiveIndex(i)}
                        onClick={() => select(item)}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start transition',
                          i === activeIndex ? 'bg-brand-50 dark:bg-brand-500/15' : 'hover:bg-ink-50 dark:hover:bg-ink-800',
                        )}
                      >
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-300">
                          <Icon className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-ink-900 dark:text-white">{item.title}</span>
                          {item.subtitle && <span className="block truncate text-xs text-ink-500 dark:text-ink-400">{item.subtitle}</span>}
                        </span>
                        {i === activeIndex && <CornerDownLeft className="size-4 text-brand-500" />}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
