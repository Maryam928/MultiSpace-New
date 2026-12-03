import { useMemo, useState } from 'react';
import { Plus, Layers, Sparkles, RefreshCw, Trash2 } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Button from '../components/ui/Button';
import SearchInput from '../components/ui/SearchInput';
import SegmentedControl from '../components/ui/SegmentedControl';
import EmptyState from '../components/ui/EmptyState';
import Alert from '../components/ui/Alert';
import Spinner from '../components/ui/Spinner';
import WorkspaceCard from '../features/workspaces/components/WorkspaceCard';
import SpaceModal from '../features/workspaces/components/SpaceModal';
import DeleteSpaceModal from '../features/workspaces/components/DeleteSpaceModal';
import TrashBinModal from '../features/files/components/TrashBinModal';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { useT } from '../contexts/LanguageContext';

const TYPE_FILTERS = ['all', 'study', 'coding', 'work', 'personal', 'custom'];

export default function MySpacesPage() {
  const {
    workspaces,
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
  } = useWorkspaces();
  const { t } = useT();

  const [query, setQuery] = useState('');
  const [type, setType] = useState('all');

  // Modal states
  const [createOpen, setCreateOpen] = useState(false);
  const [editingSpace, setEditingSpace] = useState(null);
  const [deletingSpace, setDeletingSpace] = useState(null);
  const [trashOpen, setTrashOpen] = useState(false);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workspaces.filter(
      (w) =>
        (type === 'all' || w.type === type) &&
        (!q || `${w.name} ${w.description || ''}`.toLowerCase().includes(q)),
    );
  }, [workspaces, query, type]);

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
          <div className="flex gap-2">
            <Button
              variant="secondary"
              icon={Trash2}
              onClick={() => setTrashOpen(true)}
            >
              {t('files.trash') || 'Trash'}
            </Button>
            <Button icon={Plus} onClick={() => setCreateOpen(true)}>
              {t('spaces.create')}
            </Button>
          </div>
        }
      />

      {incomingInvites.length > 0 && (
        <section className="mb-6 rounded-3xl border border-brand-200 bg-brand-50/70 p-4 dark:border-brand-500/30 dark:bg-brand-500/10">
          <h2 className="mb-3 text-sm font-semibold text-ink-900 dark:text-white">{t('invites.banner.title')}</h2>
          <ul className="space-y-3">
            {incomingInvites.map((invite) => (
              <li key={invite.id} className="flex flex-col gap-3 rounded-2xl bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:bg-ink-900">
                <p className="text-sm text-ink-700 dark:text-ink-200">
                  {t('invites.banner.item', {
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
            title="Failed to load spaces"
            action={
              <Button size="sm" variant="secondary" icon={RefreshCw} onClick={() => refreshWorkspaces()}>
                Retry
              </Button>
            }
          >
            {error}
          </Alert>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={t('spaces.search')}
          className="md:w-72"
          aria-label={t('spaces.search')}
        />
        <div className="overflow-x-auto">
          <SegmentedControl
            label="Filter by type"
            size="sm"
            value={type}
            onChange={setType}
            options={TYPE_FILTERS.map((t) => ({
              value: t,
              label: t === 'all' ? 'All' : t[0].toUpperCase() + t.slice(1),
              count: t === 'all' ? workspaces.length : workspaces.filter((w) => w.type === t).length,
            }))}
          />
        </div>
      </div>

      {/* Loading State */}
      {loading && workspaces.length === 0 ? (
        <div className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-3xl border border-ink-100 bg-white/50 p-12 text-ink-500 dark:border-ink-800 dark:bg-ink-900/50">
          <Spinner className="size-8 text-brand-500" />
          <p className="text-sm font-medium">Loading your spaces…</p>
        </div>
      ) : workspaces.length === 0 ? (
        /* Empty State: No spaces created yet */
        <EmptyState
          icon={Layers}
          title="No spaces yet"
          description="Create your first dedicated Space to organize your tasks, files, and applications."
          action={
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button icon={Plus} onClick={() => setCreateOpen(true)}>
                Create a space
              </Button>
              <Button variant="secondary" icon={Sparkles} onClick={() => seedStarterSpaces()}>
                Add starter spaces
              </Button>
            </div>
          }
        />
      ) : visible.length === 0 ? (
        /* Filter Empty State */
        <EmptyState
          icon={Layers}
          title="No spaces match"
          description="Try another search term or select 'All' categories."
          action={
            <Button
              variant="secondary"
              onClick={() => {
                setQuery('');
                setType('all');
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        /* Spaces Grid */
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((w) => (
            <WorkspaceCard
              key={w.id}
              workspace={w}
              onEdit={w.my_role === 'owner' ? (space) => setEditingSpace(space) : undefined}
              onDelete={w.my_role === 'owner' ? (space) => setDeletingSpace(space) : undefined}
            />
          ))}

          {/* Quick Create Tile */}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-ink-200 text-ink-500 transition hover:border-brand-300 hover:bg-brand-50/40 hover:text-brand-600 dark:border-ink-800 dark:hover:border-brand-500/40 dark:hover:bg-brand-500/5"
          >
            <span className="grid size-12 place-items-center rounded-2xl bg-ink-100 transition-transform group-hover:scale-105 dark:bg-ink-800">
              <Plus className="size-6" />
            </span>
            <span className="text-sm font-semibold">Create a new space</span>
          </button>
        </div>
      )}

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
