import { useEffect, useState } from 'react';
import { NavLink, Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { Pencil, Layers, Trash2, Users, PauseCircle, PlayCircle, AlertCircle, EyeOff, Eye } from 'lucide-react';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import { SoonPill } from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import Spinner from '../components/ui/Spinner';
import WorkspaceIcon from '../features/workspaces/components/WorkspaceIcon';
import Avatar from '../components/ui/Avatar';
import SpaceModal from '../features/workspaces/components/SpaceModal';
import DeleteSpaceModal from '../features/workspaces/components/DeleteSpaceModal';
import SpacePeopleModal from '../features/workspaces/components/SpacePeopleModal';
import ShareInstanceBanner from '../features/workspaces/components/ShareInstanceBanner';
import { useSpaceScope } from '../features/workspaces/useSpaceScope';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { SPACE_TABS } from '../lib/navigation';
import { getAccent, PHASES } from '../lib/constants';
import { useToast } from '../contexts/ToastContext';
import { useT } from '../contexts/LanguageContext';
import { cn } from '../utils/cn';
import { canViewSpaceContent } from '../lib/spaceViewPermissions';
import { listSpacePeople } from '../services/invites.service';

/** Reusable frame for a space: header with accent gradient, edit/delete actions, and navigation tabs. */
export default function SpaceLayout() {
  const { workspace, workspaceId, loading } = useSpaceScope();
  const { updateSpace, deleteSpace, leaveSharedSpace, refreshWorkspaces, setSpaceIsolated } = useWorkspaces();
  const { comingSoon } = useToast();
  const { t, lang } = useT();
  const navigate = useNavigate();
  const location = useLocation();

  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [spacePeople, setSpacePeople] = useState(null);
  const [togglingSuspend, setTogglingSuspend] = useState(false);
  const [togglingIsolate, setTogglingIsolate] = useState(false);

  useEffect(() => {
    let active = true;
    setSpacePeople(null);
    if (!workspace?.id) return () => { active = false; };

    listSpacePeople(workspace.id).then(({ data, error }) => {
      if (active && !error) setSpacePeople(data);
    });

    return () => { active = false; };
  }, [workspace?.id]);

  const isSuspended = Boolean(workspace?.is_suspended);

  const isIsolated = Boolean(workspace?.is_isolated);
  // Personal: only changes this person's global views. Suspension is untouched.
  const handleToggleIsolate = async () => {
    if (!workspace) return;
    setTogglingIsolate(true);
    await setSpaceIsolated(workspace.id, !isIsolated);
    setTogglingIsolate(false);
  };

  const handleToggleSuspend = async () => {
    if (!workspace) return;
    setTogglingSuspend(true);
    await updateSpace(workspace.id, { is_suspended: !isSuspended });
    setTogglingSuspend(false);
  };

  if (loading && !workspace) {
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-2xl border border-ink-100 bg-white/50 p-12 text-ink-500 dark:border-ink-800 dark:bg-ink-900/50">
        <Spinner className="size-8 text-brand-500" />
        <p className="text-sm font-medium">{t('common.openingSpace')}</p>
      </div>
    );
  }

  if (!workspace) {
    return (
      <EmptyState
        icon={Layers}
        title={t('spaces.notFound')}
        description={t('spaces.notFound.hint')}
        action={
          <Link
            to="/app/spaces"
            className="inline-flex items-center gap-2 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white shadow-soft hover:bg-brand-600 dark:bg-brand-600 dark:hover:bg-brand-500"
          >
            {t('spaces.backToSpaces')}
          </Link>
        }
      />
    );
  }

  const accent = getAccent(workspace.color);
  const tabs = SPACE_TABS.filter((tab) => {
    if (tab.codingOnly && workspace.type !== 'coding') return false;
    const areaByPath = {
      tasks: 'tasks',
      focus: 'tasks',
      files: 'files',
      apps: 'connected_apps',
      vault: 'code_vault',
      scheduler: 'smart_scheduling',
      deadlines: 'tasks',
      notes: 'notes',
    };
    const area = areaByPath[tab.path];
    return !area || canViewSpaceContent(workspace, area);
  });
  const isOwner = workspace.my_role === 'owner';
  // Role label only: a suspended Space is read-only for everyone but keeps the role.
  const isReadOnly = workspace.my_role === 'viewer';
  const sharedMembers = Array.isArray(spacePeople?.members) ? spacePeople.members : [];
  const sharedAccounts = [spacePeople?.owner, ...sharedMembers].filter((person, index, list) => (
    person?.user_id && list.findIndex((candidate) => candidate?.user_id === person.user_id) === index
  ));

  const handleUpdate = async (data) => {
    return updateSpace(workspace.id, data);
  };

  const handleDelete = async (id) => {
    const res = await deleteSpace(id);
    if (!res?.error) {
      navigate('/app/spaces');
    }
    return res;
  };

  // Space tabs (overview, tasks, files…) each get a soft entrance when switched.
  const activeTabKey = location.pathname.split('/').filter(Boolean)[3] || 'overview';

  return (
    <div>
      {/* Breadcrumb Navigation */}
      <nav aria-label={t('ui.breadcrumb')} className="mb-1.5 flex items-center gap-1.5 text-[10.5px] font-semibold tracking-[0.14em] text-brand-600 uppercase dark:text-brand-300">
        <Link to="/app/spaces" className="transition hover:text-brand-800 dark:hover:text-brand-200">
          {t('nav.spaces')}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="truncate">{workspace.name}</span>
      </nav>

      {/* Space Hero Header */}
      <header
        className={cn(
          'relative mb-6',
          isSuspended && 'opacity-75 grayscale-[30%]',
        )}
      >

        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <WorkspaceIcon workspace={workspace} size="md" plain />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[26px] leading-tight font-bold tracking-tight text-ink-900 sm:text-[28px] dark:text-white">
                  {workspace.name}
                </h1>
                <Badge className={cn(accent.soft, accent.text)}>{['study', 'coding', 'work', 'personal', 'custom'].includes(workspace.type) ? t(`spaces.kind.${workspace.type}`) : workspace.type}</Badge>
                {isSuspended && (
                  <Badge tone="peach" className="animate-pulse font-mono font-bold">
                    {lang === 'ar' ? 'معلّق (SUSPENDED)' : 'SUSPENDED'}
                  </Badge>
                )}
                {isIsolated && (
                  <span title={t('spacePrefs.isolatedBadgeTip')}>
                    <Badge tone="neutral" icon={EyeOff}>{t('spacePrefs.isolatedBadge')}</Badge>
                  </span>
                )}
                {!isOwner && (
                  <Badge tone={isReadOnly ? 'neutral' : 'brand'}>
                    {isReadOnly
                      ? (lang === 'ar' ? 'مشارك · للقراءة فقط (Viewer)' : 'Shared · Read-Only (Viewer)')
                      : (lang === 'ar' ? 'مشارك · تحرير (Editor)' : 'Shared · Editor')}
                  </Badge>
                )}
              </div>
              <p className="mt-1 text-[13px] text-ink-500 dark:text-ink-400">
                {workspace.description || t('common.noDescription')}
              </p>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {sharedMembers.length > 0 && sharedAccounts.length > 0 && (
              <button
                type="button"
                onClick={() => setPeopleOpen(true)}
                aria-label={lang === 'ar' ? 'عرض أعضاء المساحة' : 'View Space members'}
                title={lang === 'ar' ? 'أعضاء المساحة' : 'Space members'}
                className="flex h-10 items-center rounded-xl px-1.5 transition-colors hover:bg-ink-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:hover:bg-ink-800/70"
              >
                <span className="flex items-center -space-x-2 rtl:space-x-reverse">
                  {sharedAccounts.slice(0, 4).map((person) => (
                    <span
                      key={person.user_id}
                      title={person.display_name || (lang === 'ar' ? 'عضو مساحة' : 'Space member')}
                      className="relative rounded-full transition-transform duration-200 hover:z-10 hover:-translate-y-1 hover:scale-110"
                    >
                      <Avatar
                        name={person.display_name || ''}
                        src={person.avatar_url || ''}
                        size="sm"
                        className="size-8"
                      />
                    </span>
                  ))}
                  {sharedAccounts.length > 4 && (
                    <span className="grid size-8 place-items-center rounded-full bg-ink-100 text-[10px] font-bold text-ink-700 ring-2 ring-white dark:bg-ink-700 dark:text-ink-100 dark:ring-ink-950">
                      +{sharedAccounts.length - 4}
                    </span>
                  )}
                </span>
              </button>
            )}
            <Button
              size="sm"
              icon={Users}
              onClick={() => setPeopleOpen(true)}
            >
              {isOwner ? t('invites.invite') : t('invites.people')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={isIsolated ? Eye : EyeOff}
              loading={togglingIsolate}
              onClick={handleToggleIsolate}
              aria-pressed={isIsolated}
              title={t(isIsolated ? 'spacePrefs.unisolateTip' : 'spacePrefs.isolateTip')}
            >
              {t(isIsolated ? 'spacePrefs.unisolate' : 'spacePrefs.isolate')}
            </Button>
            {isOwner && (
              <Button
                size="sm"
                icon={isSuspended ? PlayCircle : PauseCircle}
                variant={isSuspended ? 'primary' : 'secondary'}
                loading={togglingSuspend}
                onClick={handleToggleSuspend}
                title={t(isSuspended ? 'spacePrefs.resumeTip' : 'spacePrefs.suspendTip')}
                className={isSuspended ? 'bg-amber-500! hover:bg-amber-600! text-white!' : ''}
              >
                {isSuspended
                  ? (lang === 'ar' ? 'استئناف المساحة' : 'Resume Space')
                  : (lang === 'ar' ? 'تعليق المساحة' : 'Suspend Space')}
              </Button>
            )}
            {isOwner && (
              <Button
                variant="secondary"
                size="sm"
                icon={Pencil}
                onClick={() => setEditOpen(true)}
              >
                {t('spaces.edit')}
              </Button>
            )}
            {isOwner && (
              <Button
                variant="ghost"
                size="sm"
                icon={Trash2}
                className="text-ink-500 hover:text-rose-600 dark:hover:text-rose-400"
                onClick={() => setDeleteOpen(true)}
              >
                {t('spaces.delete')}
              </Button>
            )}
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav
          aria-label={`${workspace.name} sections`}
          className="relative mt-5 flex gap-6 overflow-x-auto border-b border-ink-200 [scrollbar-width:none] dark:border-ink-800"
        >
          {tabs.map((tab) =>
            tab.soon ? (
              <button
                key={tab.path}
                type="button"
                onClick={() => comingSoon(t(tab.key) || tab.label, PHASES[tab.soon])}
                className="ms-tab inline-flex items-center gap-1.5 pb-3 text-[13px] font-medium whitespace-nowrap text-ink-400 transition-colors"
              >
                {t(tab.key) || tab.label} <SoonPill />
              </button>
            ) : (
              <NavLink
                key={tab.path}
                to={tab.path ? `/app/w/${workspace.id}/${tab.path}` : `/app/w/${workspace.id}`}
                end={!tab.path}
                className={({ isActive }) =>
                  cn(
                    'ms-tab pb-3 text-[13px] font-medium whitespace-nowrap transition-colors duration-200',
                    isActive
                      ? 'is-active text-brand-700 dark:text-brand-200'
                      : 'text-ink-700 hover:text-ink-900 dark:text-ink-400 dark:hover:text-white',
                  )
                }
              >
                {t(tab.key) || tab.label}
              </NavLink>
            ),
          )}
        </nav>
      </header>

      {/* Share Only copy: source name + optional published updates (owner of the copy only) */}
      {isOwner && <ShareInstanceBanner workspaceId={workspace.id} frozen={isSuspended} onUpdated={() => refreshWorkspaces?.(true)} />}

      {/* Suspended Space Process Banner */}
      {isSuspended && (
        <div className="mb-6 flex flex-col items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-amber-900 shadow-soft sm:flex-row sm:items-center dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="flex items-center gap-3">
            <AlertCircle className="size-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="text-sm font-semibold">
                {t('spacePrefs.frozenTitle')}
              </p>
              {workspace.suspended_at && !Number.isNaN(new Date(workspace.suspended_at).getTime()) && (
                <p className="mt-0.5 text-xs font-medium text-amber-800 dark:text-amber-200">
                  {t('spacePrefs.frozenSince', {
                    date: new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', { dateStyle: 'medium' })
                      .format(new Date(workspace.suspended_at)),
                  })}
                </p>
              )}
              <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">
                {t(isOwner ? 'spacePrefs.frozenBodyOwner' : 'spacePrefs.frozenBodyMember')}
              </p>
            </div>
          </div>
          {isOwner && (
            <Button
              size="sm"
              icon={PlayCircle}
              loading={togglingSuspend}
              onClick={handleToggleSuspend}
              className="shrink-0 bg-amber-600! hover:bg-amber-700! text-white!"
            >
              {lang === 'ar' ? 'استئناف المساحة' : 'Resume Space'}
            </Button>
          )}
        </div>
      )}

      {/* Active Tab Content */}
      <div key={activeTabKey} className="ms-page">
        <Outlet />
      </div>

      {/* Edit Modal */}
      <SpaceModal
        open={editOpen}
        initialData={workspace}
        onClose={() => setEditOpen(false)}
        onSave={handleUpdate}
      />

      {/* Delete Confirmation Modal */}
      <DeleteSpaceModal
        open={deleteOpen}
        space={workspace}
        onClose={() => setDeleteOpen(false)}
        onConfirm={handleDelete}
      />

      <SpacePeopleModal
        open={peopleOpen}
        workspace={workspace}
        isOwner={isOwner}
        onClose={() => setPeopleOpen(false)}
        onLeave={async (id) => {
          const res = await leaveSharedSpace(id);
          if (!res?.error) navigate('/app/spaces');
          return res;
        }}
      />
    </div>
  );
}
