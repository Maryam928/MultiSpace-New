import { useState, useEffect, useCallback, useMemo } from 'react';
import Skeleton from '../components/ui/Skeleton';
import { useSearchParams, Link } from 'react-router-dom';
import { Plus, Braces, GitBranch, ExternalLink, Upload, Lock, Pencil, Sparkles, Layers, FolderGit2, Trash2 } from 'lucide-react';
import Modal from '../components/ui/Modal';
import PageHeader from '../components/ui/PageHeader';
import Button from '../components/ui/Button';
import Card, { CardHeader } from '../components/ui/Card';
import Badge from '../components/ui/Badge';
import EmptyState from '../components/ui/EmptyState';
import Spinner from '../components/ui/Spinner';
import ProjectCard from '../features/codeVault/components/ProjectCard';
import VersionTimeline from '../features/codeVault/components/VersionTimeline';
import ChangelogCompare from '../features/codeVault/components/ChangelogCompare';
import GitHubRepoCard from '../features/codeVault/components/GitHubRepoCard';
import CurrentVersionHero from '../features/codeVault/components/CurrentVersionHero';
import CreateProjectModal from '../features/codeVault/components/CreateProjectModal';
import UploadVersionModal from '../features/codeVault/components/UploadVersionModal';
import EditProjectModal from '../features/codeVault/components/EditProjectModal';
import SpaceModal from '../features/workspaces/components/SpaceModal';
import { useSpaceScope } from '../features/workspaces/useSpaceScope';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useT } from '../contexts/LanguageContext';
import {
  getProjectsForWorkspace,
  getAllProjectsForUser,
  getVersionsForProject,
  getVersionSummaries,
  createProject,
  updateProject,
  deleteProject,
  deleteVersion,
  uploadProjectVersion,
  markVersionAsCurrent,
} from '../services/codeVault.service';

/**
 * Smart Code Vault: Organize coding projects, track latest versions,
 * upload immutable ZIP releases to Supabase Storage, and sync with GitHub.
 */
export default function CodeVaultPage() {
  const { workspace, scoped } = useSpaceScope();
  const { workspaces, createSpace } = useWorkspaces();
  const { user } = useAuth();
  const { toast } = useToast();
  const { t } = useT();
  const [params, setParams] = useSearchParams();

  const [projects, setProjects] = useState([]);
  const [versions, setVersions] = useState([]);
  const [summaries, setSummaries] = useState({}); // versions of every listed project, for its card
  const [loading, setLoading] = useState(true);
  const [versionsLoading, setVersionsLoading] = useState(false);

  // Modals state
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [uploadVersionOpen, setUploadVersionOpen] = useState(false);
  const [editProjectOpen, setEditProjectOpen] = useState(false);
  const [createSpaceOpen, setCreateSpaceOpen] = useState(false);

  // If scoped to a non-coding workspace, show notice
  if (scoped && workspace && workspace.type !== 'coding') {
    return (
      <EmptyState
        icon={Lock}
        title={t('vault.notCoding')}
        description={t('vault.notCodingHint', { space: workspace.name, type: ['study', 'coding', 'work', 'personal', 'custom'].includes(workspace.type) ? t(`spaces.kind.${workspace.type}`) : workspace.type })}
        action={
          <Link
            to="/app/vault"
            className="font-semibold text-brand-600 hover:underline dark:text-brand-300"
          >
            {t('vault.openGlobal')}
          </Link>
        }
      />
    );
  }

  // Load projects list
  const loadProjects = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);

    try {
      const res =
        scoped && workspace?.id
          ? await getProjectsForWorkspace(workspace.id, user.id)
          : await getAllProjectsForUser(user.id);

      const list = (res.data || []).map((p) => ({
        ...p,
        name: p.project_name || p.name,
      }));
      setProjects(list);
      const { data: counted } = await getVersionSummaries(list.map((p) => p.id));
      if (counted) setSummaries(counted);
    } catch (err) {
      console.error('Failed to load code projects:', err);
      toast({
        title: t('vault.loadFailed'),
        description: err.message,
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [scoped, workspace?.id, user?.id, toast]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  // Selected project
  const selectedProjectId = params.get('project');
  const project = useMemo(() => {
    if (!projects.length) return null;
    return projects.find((p) => p.id === selectedProjectId) || projects[0];
  }, [projects, selectedProjectId]);

  // Viewers can browse projects and download archives, but cannot mutate them.
  // Editor spaces are included because they have full owner-like access.
  const writableSpaceIds = useMemo(
    () =>
      new Set(
        workspaces
          .filter((w) => w.my_role !== 'viewer' && !w.is_readonly)
          .map((w) => w.id),
      ),
    [workspaces],
  );
  const canWriteInSpace = useCallback(
    (spaceId) => Boolean(spaceId && writableSpaceIds.has(spaceId)),
    [writableSpaceIds],
  );
  const writableWorkspaces = useMemo(
    () => workspaces.filter((w) => writableSpaceIds.has(w.id)),
    [workspaces, writableSpaceIds],
  );
  const selectedReadOnly = scoped
    ? Boolean(workspace && (workspace.my_role === 'viewer' || workspace.is_readonly))
    : Boolean(project && !canWriteInSpace(project.workspace_id));
  // Deleting is for the person who added the item and for the Space owner (same rule as the database).
  const ownsProjectSpace = Boolean(
    project && workspaces.some((w) => w.id === project.workspace_id && w.my_role === 'owner'),
  );
  const canDelete = (item) => !selectedReadOnly && Boolean(item && (ownsProjectSpace || item.user_id === user?.id));
  const canCreateProject = scoped
    ? !selectedReadOnly
    : writableSpaceIds.size > 0;

  // Load versions for the selected project
  const loadVersions = useCallback(async () => {
    if (!project?.id || !user?.id) {
      setVersions([]);
      return;
    }

    setVersionsLoading(true);
    try {
      const res = await getVersionsForProject(project.id, user.id);
      const list = (res.data || []).map((v) => ({
        ...v,
        version_label: v.version_name || v.version_label,
        changelog: v.changelog || v.version_notes || '',
      }));
      setVersions(list);
      // Keeps the card right after an upload or a delete, also once another project is opened.
      if (!res.error) setSummaries((prev) => ({ ...prev, [project.id]: { count: list.length, latest: list[0] || null } }));
    } catch (err) {
      console.error('Failed to load versions:', err);
    } finally {
      setVersionsLoading(false);
    }
  }, [project?.id, user?.id]);

  useEffect(() => {
    loadVersions();
  }, [loadVersions]);

  // Determine latest and current active version
  const latestVersion = versions[0] || null;
  const currentVersion = useMemo(() => {
    if (!versions.length) return null;
    // 1. If project explicitly points to a current_version_id
    if (project?.current_version_id) {
      const found = versions.find((v) => v.id === project.current_version_id);
      if (found) return found;
    }
    // 2. If a version is explicitly marked as is_current
    const explicitlyCurrent = versions.find((v) => v.is_current);
    if (explicitlyCurrent) return explicitlyCurrent;

    // 3. Default to the latest uploaded version
    return versions[0];
  }, [versions, project?.current_version_id]);

  // Handlers
  const handleCreateProject = async ({ projectName, description, repoUrl, language, workspaceId }) => {
    if (!canWriteInSpace(workspaceId)) {
      return { error: new Error(t('vault.readOnly')) };
    }

    const res = await createProject({
      userId: user.id,
      workspaceId,
      projectName,
      description,
      repoUrl,
      language,
    });

    if (res?.error) return res;

    toast({
      title: t('vault.toast.created'),
      description: t('vault.toast.createdHint', { name: projectName }),
      type: 'success',
    });

    await loadProjects();
    if (res.data?.id) {
      setParams({ project: res.data.id });
    }
    return { data: res.data, error: null };
  };

  const handleUpdateProject = async (projectId, patch) => {
    if (selectedReadOnly) {
      return { error: new Error(t('vault.readOnly')) };
    }

    const res = await updateProject(projectId, patch);
    if (res?.error) return res;

    toast({
      title: t('vault.toast.updated'),
      description: t('vault.toast.updatedHint'),
      type: 'success',
    });

    await loadProjects();
    return { data: res.data, error: null };
  };

  const handleDeleteProject = async (projectId) => {
    if (selectedReadOnly) {
      return { error: new Error(t('vault.readOnly')) };
    }

    const res = await deleteProject(projectId);
    if (res?.error) return res;

    toast({
      title: t('vault.toast.deleted'),
      description: t('vault.toast.deletedHint'),
      type: 'success',
    });

    await loadProjects();
    return { error: null };
  };

  const handleDeleteVersion = async (v) => {
    if (selectedReadOnly || !project?.id || !user?.id) return;
    const name = v.version_label || v.version_name || t('vault.selectedVersion');
    const res = await deleteVersion({ projectId: project.id, version: v });
    if (res?.error) {
      toast({ title: t('vault.toast.versionDeleteFailed'), description: res.error.message, type: 'error' });
      return;
    }
    toast({ title: t('vault.toast.versionDeleted', { name }), type: 'success' });
    await loadVersions();
    await loadProjects();
  };

  const [deleteProjectOpen, setDeleteProjectOpen] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);
  const confirmDeleteProject = async () => {
    if (!project?.id) return;
    setDeletingProject(true);
    const res = await handleDeleteProject(project.id);
    setDeletingProject(false);
    if (res?.error) {
      toast({ title: t('vault.form.deleteFailed'), description: res.error.message, type: 'error' });
      return;
    }
    setDeleteProjectOpen(false);
  };

  const handleUploadVersion = async ({
    file,
    projectId,
    versionName,
    changelog,
    versionNotes,
    snippet,
    snippetLanguage,
    makeCurrent,
  }) => {
    if (selectedReadOnly) {
      return { error: new Error(t('vault.readOnly')) };
    }

    const res = await uploadProjectVersion({
      file,
      userId: user.id,
      projectId,
      versionName,
      changelog,
      versionNotes,
      snippet,
      snippetLanguage,
      makeCurrent,
    });

    if (res?.error) {
      return res.error.code === 'version_name_taken' ? { ...res, error: new Error(t('vault.err.nameTaken')) } : res;
    }

    toast(res.currentError
      ? { title: t('vault.toast.notCurrent'), description: res.currentError.message, type: 'error' }
      : {
          title: t('vault.toast.versionUploaded'),
          description: t('vault.toast.versionUploadedHint', { name: versionName }),
          type: 'success',
        });

    await loadVersions();
    await loadProjects();
    return { data: res.data, error: null };
  };

  const handleMarkCurrent = async (versionId) => {
    if (selectedReadOnly || !project?.id || !user?.id) return;

    const targetVer = versions.find((v) => v.id === versionId);
    const verLabel = targetVer?.version_label || targetVer?.version_name || t('vault.selectedVersion');

    const res = await markVersionAsCurrent({
      projectId: project.id,
      versionId,
      userId: user.id,
    });

    if (res?.error) {
      toast({
        title: t('vault.toast.restoreFailed'),
        description: res.error.message || t('vault.toast.restoreFailedHint'),
        type: 'error',
      });
      return;
    }

    toast({
      title: t('vault.toast.current'),
      description: t('vault.toast.currentHint', { name: verLabel }),
      type: 'success',
    });

    // Update in-memory state smoothly
    setVersions((prev) =>
      prev.map((v) => ({
        ...v,
        is_current: v.id === versionId,
      })),
    );
    setProjects((prev) =>
      prev.map((p) => (p.id === project.id ? { ...p, current_version_id: versionId } : p)),
    );
  };

  const actions = (
    <>
      {!selectedReadOnly && (
        <Button
          variant="secondary"
          icon={Upload}
          disabled={!project}
          onClick={() => setUploadVersionOpen(true)}
        >
          {t('vault.newVersion')}
        </Button>
      )}
      {canCreateProject && (
        <Button
          icon={Plus}
          onClick={() => setCreateProjectOpen(true)}
        >
          {t('vault.add')}
        </Button>
      )}
    </>
  );

  return (
    <div>
      {scoped ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-ink-900 dark:text-white">
              {t('vault.scopedTitle', { space: workspace?.name || '' })}
            </h2>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              {t('vault.scopedHint')}
            </p>
          </div>
          <div className="flex gap-2">{actions}</div>
        </div>
      ) : (
        <PageHeader
          eyebrow={t('vault.eyebrow')}
          title={t('vault.title')}
          description={t('vault.description')}
          actions={actions}
        />
      )}

      {loading ? (
        <Skeleton variant="list" rows={5} label={t('vault.loading')} />
      ) : !project ? (
        <EmptyState
          icon={Braces}
          title={t('vault.emptyTitle')}
          description={t('vault.emptyHint')}
          action={
            canCreateProject ? (
              <Button icon={Plus} onClick={() => setCreateProjectOpen(true)}>
                {t('vault.createProject')}
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
          {/* Projects Sidebar List */}
          <aside className="space-y-3" aria-label={t('vault.projects')}>
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold text-ink-400">
                {t('vault.projectsCount', { n: projects.length })}
              </span>
              {canCreateProject && (
                <button
                  type="button"
                  onClick={() => setCreateProjectOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300"
                >
                  <Plus className="size-3.5" /> {t('vault.add')}
                </button>
              )}
            </div>

            {projects.map((p) => {
              return (
                <ProjectCard
                  key={p.id}
                  project={p}
                  active={p.id === project.id}
                  versionsCount={summaries[p.id]?.count ?? null}
                  latestVersion={summaries[p.id]?.latest}
                  onSelect={(sel) => setParams({ project: sel.id })}
                />
              );
            })}
          </aside>

          {/* Project Details Main View */}
          <div className="min-w-0 space-y-6">
            {/* Top Project Header Card */}
            <Card>
              <CardHeader
                title={project.name}
                subtitle={`${project.language || t('vault.codeProject')} · ${t(versions.length === 1 ? 'vault.versionsOne' : 'vault.versionsMany', { n: versions.length })}`}
                icon={GitBranch}
                action={
                  <div className="flex items-center gap-2">
                    {!selectedReadOnly && (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={Pencil}
                        onClick={() => setEditProjectOpen(true)}
                      >
                        {t('vault.editProject')}
                      </Button>
                    )}
                    {canDelete(project) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={Trash2}
                        className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/30"
                        onClick={() => setDeleteProjectOpen(true)}
                      >
                        {t('ui.delete_project')}
                      </Button>
                    )}
                    {project.repo_url && (
                      <Button
                        size="sm"
                        variant="secondary"
                        iconEnd={ExternalLink}
                        onClick={() =>
                          window.open(project.repo_url, '_blank', 'noopener,noreferrer')
                        }
                      >
                        GitHub
                      </Button>
                    )}
                  </div>
                }
              />

              <p className="mb-4 text-sm leading-relaxed text-ink-600 dark:text-ink-300">
                {project.description || t('vault.noDescription')}
              </p>

              {/* GitHub Live Repository Card (if repo connected) */}
              {project.repo_url && (
                <div className="mb-6">
                  <GitHubRepoCard repoUrl={project.repo_url} />
                </div>
              )}

              {/* Prominent Current / Latest Version Hero Card */}
              <div className="mb-8">
                <CurrentVersionHero
                  project={project}
                  currentVersion={currentVersion}
                  latestVersion={latestVersion}
                  onUploadClick={() => setUploadVersionOpen(true)}
                  readOnly={selectedReadOnly}
                />
              </div>

              {/* Version History Timeline */}
              <div className="border-t border-ink-100 pt-6 dark:border-ink-800">
                <div className="mb-5 flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-ink-900 dark:text-white">
                      {t('vault.timeline')}
                    </h3>
                    <p className="text-xs text-ink-500 dark:text-ink-400">
                      {t('vault.timelineHint')}
                    </p>
                  </div>

                  {!selectedReadOnly && (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Upload}
                      onClick={() => setUploadVersionOpen(true)}
                    >
                      {t('vault.uploadVersion')}
                    </Button>
                  )}
                </div>

                {versionsLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Spinner className="size-5 text-brand-500" />
                    <span className="ms-2 text-xs text-ink-500">{t('vault.updating')}</span>
                  </div>
                ) : (
                  <VersionTimeline
                    versions={versions}
                    projectName={project.name}
                    currentVersionId={currentVersion?.id}
                    onMarkCurrent={selectedReadOnly ? undefined : handleMarkCurrent}
                    onDelete={selectedReadOnly ? undefined : handleDeleteVersion}
                    canDelete={canDelete}
                  />
                )}
              </div>
            </Card>

            {/* Compare Changelogs Card */}
            <ChangelogCompare key={project.id} versions={versions} />
          </div>
        </div>
      )}

      {/* Modals */}
      <CreateProjectModal
        open={createProjectOpen && canCreateProject}
        onClose={() => setCreateProjectOpen(false)}
        workspaces={writableWorkspaces}
        currentWorkspaceId={scoped ? workspace?.id : ''}
        onCreate={handleCreateProject}
        onCreateWorkspace={() => setCreateSpaceOpen(true)}
      />

      {project && !selectedReadOnly && (
        <>
          <UploadVersionModal
            open={uploadVersionOpen}
            onClose={() => setUploadVersionOpen(false)}
            project={project}
            existingVersions={versions}
            onUpload={handleUploadVersion}
          />

          <EditProjectModal
            open={editProjectOpen}
            onClose={() => setEditProjectOpen(false)}
            project={project}
            onUpdate={handleUpdateProject}
            onDelete={canDelete(project) ? handleDeleteProject : undefined}
          />

          <Modal
            open={deleteProjectOpen}
            onClose={() => !deletingProject && setDeleteProjectOpen(false)}
            title={t('vault.deleteProject.title', { name: project.name })}
            description={t('vault.deleteProject.body', { n: versions.length })}
            size="sm"
            footer={
              <div className="flex w-full justify-end gap-2">
                <Button variant="ghost" onClick={() => setDeleteProjectOpen(false)} disabled={deletingProject}>
                  {t('ui.cancel')}
                </Button>
                <Button variant="danger" icon={Trash2} loading={deletingProject} onClick={confirmDeleteProject}>
                  {t('vault.deleteProject.confirm')}
                </Button>
              </div>
            }
          />
        </>
      )}

      {/* Helper to create space if user has none */}
      <SpaceModal
        open={createSpaceOpen}
        onClose={() => setCreateSpaceOpen(false)}
        initialType="coding"
        onSave={async (spaceData) => {
          const res = await createSpace(spaceData);
          if (!res?.error) {
            setCreateSpaceOpen(false);
            setCreateProjectOpen(true);
          }
          return res;
        }}
      />
    </div>
  );
}
