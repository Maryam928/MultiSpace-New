import { useEffect, useMemo, useRef, useState } from 'react';
import Skeleton from '../components/ui/Skeleton';
import { useLocation, useNavigate } from 'react-router-dom';
import { Plus, Layers, Sparkles, RefreshCw, Trash2, ChevronRight } from 'lucide-react';
import CountUp from '../components/ui/CountUp';
import PageHeader from '../components/ui/PageHeader';
import Button from '../components/ui/Button';
import SearchInput from '../components/ui/SearchInput';
import SegmentedControl from '../components/ui/SegmentedControl';
import EmptyState from '../components/ui/EmptyState';
import Alert from '../components/ui/Alert';
import WorkspaceCard from '../features/workspaces/components/WorkspaceCard';
import SpaceModal from '../features/workspaces/components/SpaceModal';
import SpacePeopleModal from '../features/workspaces/components/SpacePeopleModal';
import DeleteSpaceModal from '../features/workspaces/components/DeleteSpaceModal';
import TrashBinModal from '../features/files/components/TrashBinModal';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { useAuth } from '../contexts/AuthContext';
import { useT } from '../contexts/LanguageContext';
import { myActiveTasks, personalTaskView } from '../lib/taskAssignees';
import { listSpacePeople } from '../services/invites.service';

const TYPE_FILTERS = ['all', 'study', 'coding', 'work', 'personal', 'custom'];

export default function MySpacesPage() {
  const {
    workspaces,
    tasks,
    loading,
    error,
    refreshWorkspaces,
    createSpace,
    updateSpace,
    deleteSpace,
    seedStarterSpaces,
    incomingInvites,
    invitesError,
    respondToSpaceInvite,
    getUsageFor,
    isolatedIds,
  } = useWorkspaces();
  const { user } = useAuth();
  const { t, lang } = useT();
  const ar = lang === 'ar';

  const [query, setQuery] = useState('');
  const [type, setType] = useState('all');

  // Modal states
  const [createOpen, setCreateOpen] = useState(false);
  // Opened from elsewhere (e.g. "New Space" in the Ctrl+K palette).
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!location.state?.createSpace) return;
    setCreateOpen(true);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate]);
  const [editingSpace, setEditingSpace] = useState(null);
  const [deletingSpace, setDeletingSpace] = useState(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [peopleSpace, setPeopleSpace] = useState(null);
  const [spacePeopleById, setSpacePeopleById] = useState({});
  const requestedPeopleIds = useRef(new Set());
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workspaces.filter(
      (w) =>
        (type === 'all' || w.type === type) &&
        (!q || `${w.name} ${w.description || ''}`.toLowerCase().includes(q)),
    );
  }, [workspaces, query, type]);

  const spaceGroups = useMemo(() => {
    const isIsolated = (w) => Boolean(w.is_isolated) || Boolean(isolatedIds?.has(String(w.id)));
    return [
      { key: 'mine', title: ar ? 'مساحاتك الخاصة' : 'Your own', items: visible.filter((w) => !isIsolated(w) && (!w.my_role || w.my_role === 'owner')) },
      { key: 'shared', title: ar ? 'مشتركة معك' : 'Shared with you', items: visible.filter((w) => !isIsolated(w) && w.my_role && w.my_role !== 'owner') },
      { key: 'isolated', title: ar ? 'معزولة' : 'Isolated', hint: ar ? 'لا تظهر في لوحة التحكم ولا في المهام العامة' : 'Kept out of the Dashboard and global tasks', items: visible.filter(isIsolated) },
    ];
  }, [visible, isolatedIds, ar]);
  const showGroupHeadings = spaceGroups.filter((group) => group.items.length > 0).length > 1;

  useEffect(() => {
    const spacesToLoad = visible.filter((space) => (
      !spacePeopleById[space.id] && !requestedPeopleIds.current.has(space.id)
    ));
    if (spacesToLoad.length === 0) return;

    spacesToLoad.forEach((space) => requestedPeopleIds.current.add(space.id));
    Promise.all(spacesToLoad.map(async (space) => {
      try {
        const { data, error: peopleError } = await listSpacePeople(space.id);
        if (peopleError) {
          requestedPeopleIds.current.delete(space.id);
          return null;
        }
        return [space.id, data];
      } catch {
        requestedPeopleIds.current.delete(space.id);
        return null;
      }
    })).then((results) => {
      if (!mountedRef.current) return;
      const loaded = Object.fromEntries(results.filter(Boolean));
      if (Object.keys(loaded).length > 0) {
        setSpacePeopleById((current) => ({ ...current, ...loaded }));
      }
    });
  }, [visible, spacePeopleById]);

  const totals = useMemo(() => {
    // Open / completed use the same "my tasks" rule as the Dashboard, Tasks and Resources.
    const mine = myActiveTasks(tasks, workspaces, user?.id, isolatedIds || new Set());
    return workspaces.reduce((acc, w) => {
      const u = getUsageFor ? getUsageFor(w.id) : {};
      acc.files += u.files_count || 0;
      if (!w.is_suspended) acc.active += 1;
      return acc;
    }, {
      active: 0,
      files: 0,
      open: mine.filter((task) => task.status === 'todo' || task.status === 'in_progress').length,
      done: mine.filter((task) => task.status === 'done').length,
    });
  }, [workspaces, tasks, getUsageFor, user?.id, isolatedIds]);

  const usageForSpace = (workspace) => {
    const usage = getUsageFor ? getUsageFor(workspace.id) : {};
    if (workspace.my_role !== 'editor') return usage;
    const personalTasks = tasks
      .filter((task) => task.workspace_id === workspace.id)
      .map((task) => personalTaskView(task, user?.id))
      .filter(Boolean);
    return {
      ...usage,
      tasks_total: personalTasks.length,
      todo: personalTasks.filter((task) => task.status === 'todo').length,
      in_progress: personalTasks.filter((task) => task.status === 'in_progress').length,
      done: personalTasks.filter((task) => task.status === 'done').length,
      cancelled: personalTasks.filter((task) => task.status === 'cancelled' || task.status === 'canceled').length,
      overdue: personalTasks.filter((task) => task.deadline && !['done', 'cancelled', 'canceled'].includes(task.status) && new Date(task.deadline) < new Date()).length,
    };
  };
  const summary = [
    { value: totals.active, label: ar ? 'مساحات نشطة' : 'Active spaces' },
    { value: totals.open, label: ar ? 'مهام مفتوحة' : 'Open tasks' },
    { value: totals.files, label: ar ? 'ملفات منظمة' : 'Files organized' },
    { value: totals.done, label: ar ? 'مهام مكتملة' : 'Tasks completed' },
  ];

  const handleSaveCreate = async (spaceData) => {
    return createSpace(spaceData);
  };

  const handleSaveEdit = async (spaceData) => {
    if (!editingSpace) return;
    return updateSpace(editingSpace.id, spaceData);
  };

  const handleConfirmDelete = async (spaceId) => {
    return deleteSpace(spaceId);
  };

  return (
    <div>
      <PageHeader
        eyebrow={t('spaces.eyebrow')}
        title={t('spaces.title')}
        description={t('spaces.description')}
        actions={
          <Button icon={Plus} onClick={() => setCreateOpen(true)} className="h-10 px-4">
            {t('spaces.create')}
          </Button>
        }
      />

      <section className="mb-5 grid grid-cols-2 rounded-xl border border-ink-200 bg-white px-1 py-3 md:grid-cols-4 dark:border-ink-800 dark:bg-ink-900">
        {summary.map((item, i) => (
          <div key={item.label} className={`px-4 py-1 ${i > 0 ? 'md:border-s md:border-ink-200 md:dark:border-ink-800' : ''}`}>
            <p className="text-2xl font-semibold tracking-tight text-ink-900 dark:text-white"><CountUp value={item.value} /></p>
            <p className="mt-1 text-xs text-ink-600 dark:text-ink-400">{item.label}</p>
          </div>
        ))}
      </section>

      {incomingInvites.length > 0 && (
        <section className="mb-6 rounded-3xl border border-brand-200 bg-brand-50/70 p-4 dark:border-brand-500/30 dark:bg-brand-500/10">
          <h2 className="mb-3 text-sm font-semibold text-ink-900 dark:text-white">{t('invites.banner.title')}</h2>
          <ul className="space-y-3">
            {incomingInvites.map((invite) => (
              <li key={invite.id} className="flex flex-col gap-3 rounded-2xl bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:bg-ink-900">
                <p className="text-sm text-ink-700 dark:text-ink-200">
                  {t(invite.role === 'share_only' ? 'invites.banner.item.shareOnly' : 'invites.banner.item', {
                    name: invite.inviter_name || t('invites.someone'),
                    space: invite.space_name || t('spaces.title'),
                  })}
                </p>
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" onClick={() => respondToSpaceInvite(invite, true)}>
                    {t('invites.accept')}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => respondToSpaceInvite(invite, false)}>
                    {t('invites.decline')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {invitesError && (
        <div className="mb-6">
          <Alert
            tone="error"
            title={t('invites.loadError.title')}
            action={(
              <Button size="sm" variant="secondary" icon={RefreshCw} onClick={() => refreshWorkspaces()}>
                {t('common.refresh')}
              </Button>
            )}
          >
            {t('invites.loadError.description')}
          </Alert>
        </div>
      )}

      {error && (
        <div className="mb-6">
          <Alert
            tone="error"
            title={t('ui.failed_to_load_spaces')}
            action={
              <Button size="sm" variant="secondary" icon={RefreshCw} onClick={() => refreshWorkspaces()}>
                {t('ui.retry')}
              </Button>
            }
          >
            {error}
          </Alert>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <div className="shrink-0">
          <h2 className="text-xl font-semibold tracking-tight text-ink-900 dark:text-white">{ar ? 'مساحاتك' : 'Your spaces'}</h2>
          <p className="mt-0.5 text-[13px] text-ink-500 dark:text-ink-400">{ar ? 'كل مساحاتك، ونظرة واضحة على اللي بيتحرك.' : 'Every space, one clear view of what’s moving.'}</p>
        </div>
        <div className="flex min-w-0 flex-col gap-2 md:flex-row md:items-center">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={t('spaces.search')}
          className="md:w-72 md:shrink-0"
          aria-label={t('spaces.search')}
        />
        <div className="min-w-0 overflow-x-auto">
          <SegmentedControl
            label={t('ui.filter_by_type')}
            size="sm"
            value={type}
            onChange={setType}
            options={TYPE_FILTERS.map((kind) => ({
              value: kind,
              label: t(kind === 'all' ? 'spaces.kindAll' : `spaces.kind.${kind}`),
              count: kind === 'all' ? workspaces.length : workspaces.filter((w) => w.type === kind).length,
            }))}
          />
        </div>
        </div>
      </div>

      {/* Loading State */}
      {loading && workspaces.length === 0 ? (
        <Skeleton variant="cards" count={6} label={t('ui.loading_your_spaces')} />
      ) : workspaces.length === 0 ? (
        /* Empty State: No spaces created yet */
        <EmptyState
          icon={Layers}
          title={t('ui.no_spaces_yet')}
          description={t('ui.create_your_first_dedicated_space_to_organize_yo')}
          action={
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button icon={Plus} onClick={() => setCreateOpen(true)}>
                {t('ui.create_a_space')}
              </Button>
              <Button variant="secondary" icon={Sparkles} onClick={() => seedStarterSpaces()}>
                {t('ui.add_starter_spaces')}
              </Button>
            </div>
          }
        />
      ) : visible.length === 0 ? (
        /* Filter Empty State */
        <EmptyState
          icon={Layers}
          title={t('ui.no_spaces_match')}
          description={t('ui.try_another_search_term_or_select_all_categories')}
          action={
            <Button
              variant="secondary"
              onClick={() => {
                setQuery('');
                setType('all');
              }}
            >
              {t('ui.clear_filters')}
            </Button>
          }
        />
      ) : (
        /* Spaces in three groups: own, shared with this person, isolated. */
        <div className="flex flex-col gap-7">
          {spaceGroups.filter((group) => group.key === 'mine' || group.items.length > 0).map((group) => (
            <section key={group.key} aria-label={group.title}>
              {showGroupHeadings && (
                <div className="mb-3 flex items-baseline gap-2">
                  <h3 className="text-[15px] font-semibold tracking-tight text-ink-900 dark:text-white">{group.title}</h3>
                  <span className="text-xs tabular-nums text-ink-400">{group.items.length}</span>
                  {group.hint && <span className="truncate text-xs text-ink-500 dark:text-ink-400">· {group.hint}</span>}
                </div>
              )}
              <div className="ms-stagger grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(320px,1fr))]">
                {group.items.map((w) => (
                  <WorkspaceCard
                    key={w.id}
                    workspace={w}
                    usage={usageForSpace(w)}
                    people={spacePeopleById[w.id]}
                    onPeople={setPeopleSpace}
                    onEdit={w.my_role === 'owner' ? (space) => setEditingSpace(space) : undefined}
                    onDelete={w.my_role === 'owner' ? (space) => setDeletingSpace(space) : undefined}
                  />
                ))}
                {group.key === 'mine' && (
                  <button
                    type="button"
                    onClick={() => setCreateOpen(true)}
                    className="flex min-h-40 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-ink-200 text-ink-500 transition hover:border-brand-300 hover:bg-brand-50/40 hover:text-brand-600 dark:border-ink-800 dark:text-ink-400 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/10 dark:hover:text-brand-200"
                  >
                    <span className="grid size-11 place-items-center rounded-xl bg-ink-100 transition-transform group-hover:scale-105 dark:bg-ink-800">
                      <Plus className="size-6" />
                    </span>
                    <span className="text-sm font-semibold">{t('spaces.createNew')}</span>
                  </button>
                )}
              </div>
            </section>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => setTrashOpen(true)}
        className="mt-6 flex w-full items-center gap-4 rounded-xl border border-ink-200 bg-white px-4 py-3.5 text-start transition hover:border-brand-200 dark:border-ink-800 dark:bg-ink-900"
      >
        <Trash2 className="size-5 shrink-0 text-ink-600 dark:text-ink-400" strokeWidth={1.75} />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold text-ink-900 dark:text-white">{ar ? 'المساحات المحذوفة' : 'Deleted spaces'}</span>
          <span className="block text-xs text-ink-500 dark:text-ink-400">{ar ? 'المساحات المحذوفة بتفضل هنا لحد ما ترجعها.' : 'Deleted spaces wait here until you restore them.'}</span>
        </span>
        <span className="text-xs font-medium text-brand-600 dark:text-brand-300">{t('files.trash') || 'Trash'}</span>
        <ChevronRight className="size-4 text-ink-400 rtl:rotate-180" />
      </button>

      {/* Create Modal */}
      <SpaceModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSave={handleSaveCreate}
      />

      {/* Edit Modal */}
      <SpaceModal
        open={Boolean(editingSpace)}
        initialData={editingSpace}
        onClose={() => setEditingSpace(null)}
        onSave={handleSaveEdit}
      />

      <SpacePeopleModal
        open={Boolean(peopleSpace)}
        workspace={peopleSpace}
        isOwner={peopleSpace?.my_role === 'owner'}
        onClose={() => setPeopleSpace(null)}
      />

      {/* Delete Confirmation Modal */}
      <DeleteSpaceModal
        open={Boolean(deletingSpace)}
        space={deletingSpace}
        onClose={() => setDeletingSpace(null)}
        onConfirm={handleConfirmDelete}
      />

      {/* Trash Bin Modal */}
      <TrashBinModal
        open={trashOpen}
        initialTab="spaces"
        onClose={() => setTrashOpen(false)}
        onRestored={refreshWorkspaces}
      />
    </div>
  );
}
