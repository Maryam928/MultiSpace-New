import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, ListTodo, FileText, Braces, Plug, CornerDownLeft, Layers } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import { getAllAppsForUser } from '../../services/connectedApps.service';
import { getAllProjectsForUser } from '../../services/codeVault.service';
import { MAIN_NAV, SECONDARY_NAV } from '../../lib/navigation';
import { useT } from '../../contexts/LanguageContext';
import { cn } from '../../utils/cn';
import { workspaceChoiceLabel } from '../../lib/workspaceLabels';

/** Builds the searchable index from the signed-in user's real data. */
function buildIndex({ userSpaces = [], tasks = [], files = [], projects = [], apps = [], sharedLabel = 'Shared' } = {}) {
  const pages = [...MAIN_NAV, ...SECONDARY_NAV].map((n) => ({ id: `page-${n.to}`, group: 'Pages', icon: n.icon, title: n.label, to: n.to }));
  const spaces = userSpaces.map((w) => ({ id: `space-${w.id}`, group: 'Spaces', icon: Layers, title: workspaceChoiceLabel(w, sharedLabel), subtitle: w.description, to: `/app/w/${w.id}` }));
  const spaceMap = new Map(userSpaces.map((w) => [w.id, workspaceChoiceLabel(w, sharedLabel)]));
  const spaceTo = (workspaceId, section) =>
    workspaceId ? `/app/w/${workspaceId}/${section}` : `/app/${section}`;
  const subtitle = (workspaceId) => spaceMap.get(workspaceId) || 'Space';
  const taskItems = tasks.map((t) => ({
    id: `task-${t.id}`,
    group: 'Tasks',
    icon: ListTodo,
    title: t.title,
    subtitle: subtitle(t.workspace_id),
    to: spaceTo(t.workspace_id, 'tasks'),
  }));
  const fileItems = files.map((f) => ({
    id: `file-${f.id}`,
    group: 'Files',
    icon: FileText,
    title: f.file_name || f.title || f.name || 'Untitled file',
    subtitle: subtitle(f.workspace_id),
    to: spaceTo(f.workspace_id, 'files'),
  }));
  const projectItems = projects.map((p) => ({
    id: `project-${p.id}`,
    group: 'Code Vault',
    icon: Braces,
    title: p.project_name || p.name || 'Untitled project',
    subtitle: p.language || subtitle(p.workspace_id),
    to: spaceTo(p.workspace_id, 'vault'),
  }));
  const appItems = apps.map((a) => ({
    id: `app-${a.id}`,
    group: 'Connected Apps',
    icon: Plug,
    title: a.app_name || a.name || 'Untitled app',
    subtitle: subtitle(a.workspace_id),
    to: spaceTo(a.workspace_id, 'apps'),
  }));
  return [...pages, ...spaces, ...taskItems, ...fileItems, ...projectItems, ...appItems];
}

/**
 * Search box in the top bar. Opens a command-palette style dialog
 * (also with Ctrl/⌘ + K) that searches the user's real spaces, tasks, files,
 * code projects and connected apps, then navigates on select.
 */
export default function GlobalSearch({ compact = false }) {
  const { workspaces, tasks, files } = useWorkspaces();
  const { user } = useAuth();
  const [extra, setExtra] = useState({ projects: [], apps: [] });
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const panelRef = useRef(null);
  const triggerRef = useRef(null);
  const navigate = useNavigate();
  const index = useMemo(
    () => buildIndex({ userSpaces: workspaces, tasks, files, sharedLabel: t('invites.shared'), ...extra }),
    [workspaces, tasks, files, extra, t],
  );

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
      } else if (e.key === 'Escape' && open) {
        // Escape must work even when focus moved outside the search input.
        setOpen(false);
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  // Close on any click/tap outside the palette (and outside the trigger).
  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(e) {
      if (panelRef.current?.contains(e.target) || triggerRef.current?.contains(e.target)) return;
      setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  // Code projects and connected apps are not in WorkspaceContext; load them
  // when the palette opens so every result points at a real record (BUG-06).
  useEffect(() => {
    if (!open || !user?.id) return undefined;
    let cancelled = false;
    Promise.all([getAllProjectsForUser(user.id), getAllAppsForUser(user.id)]).then(
      ([projectsRes, appsRes]) => {
        if (cancelled) return;
        setExtra({
          projects: projectsRes.data || [],
          apps: appsRes.data || [],
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open, user?.id]);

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
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'flex h-10 items-center gap-2 rounded-[10px] border border-ink-200 bg-white text-[13px] text-ink-500 transition hover:border-brand-300 hover:text-ink-600 dark:border-ink-700 dark:bg-ink-850 dark:hover:border-brand-500/50 dark:hover:text-ink-200',
          compact ? 'w-10 shrink-0 justify-center px-0 lg:h-10 lg:w-[284px] lg:justify-start lg:px-3' : 'w-full max-w-md px-3',
        )}
      >
        <Search className="size-4" />
        <span className={cn('flex-1 truncate text-start', compact && 'sr-only lg:not-sr-only')}>{t('topbar.search')}</span>
        <kbd className="hidden rounded-md border border-ink-200 bg-ink-50 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-ink-500 lg:inline dark:border-ink-700 dark:bg-ink-800 dark:text-ink-400" dir="ltr">
          Ctrl K
        </kbd>
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[10vh]" role="dialog" aria-modal="true" aria-label={t('ui.search')}>
          <div className="absolute inset-0 animate-fade-in bg-ink-950/40 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <div ref={panelRef} className="relative w-full max-w-xl animate-pop-in overflow-hidden rounded-3xl border border-ink-200 bg-white shadow-lift dark:border-ink-700 dark:bg-ink-900">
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
