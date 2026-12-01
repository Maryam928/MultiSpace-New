import { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  Plus,
  Braces,
  GitBranch,
  ExternalLink,
  Upload,
  Lock,
  Pencil,
  Sparkles,
  Layers,
  FolderGit2,
} from 'lucide-react';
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
  createProject,
  updateProject,
  deleteProject,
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
        title="Code Vault is for coding spaces"
        description={`${workspace.name} is a ${workspace.type} space. Code Vault is only available in spaces of category “Coding”.`}
        action={
          <Link
            to="/app/vault"
            className="font-semibold text-brand-600 hover:underline dark:text-brand-300"
          >
            Open Global Code Vault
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
    } catch (err) {
      console.error('Failed to load code projects:', err);
      toast({
        title: 'Error loading projects',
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
      return { error: new Error('You have read-only access to this space') };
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
      title: 'Project created',
      description: `“${projectName}” has been added to your Coding Space.`,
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
      return { error: new Error('You have read-only access to this space') };
    }

    const res = await updateProject(projectId, user.id, patch);
    if (res?.error) return res;

    toast({
      title: 'Project updated',
      description: 'Your project settings have been saved.',
      type: 'success',
    });

    await loadProjects();
    return { data: res.data, error: null };
  };

  const handleDeleteProject = async (projectId) => {
    if (selectedReadOnly) {
      return { error: new Error('You have read-only access to this space') };
    }

    const res = await deleteProject(projectId, user.id);
    if (res?.error) return res;

    toast({
      title: 'Project deleted',
      description: 'The project and its recorded versions have been removed.',
      type: 'success',
    });

    await loadProjects();
    return { error: null };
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
      return { error: new Error('You have read-only access to this space') };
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

    if (res?.error) return res;

    toast({
      title: 'Version uploaded',
      description: `Version ${versionName} has been recorded to Code Vault.`,
      type: 'success',
    });

    await loadVersions();
    await loadProjects();
    return { data: res.data, error: null };
  };

  const handleMarkCurrent = async (versionId) => {
    if (selectedReadOnly || !project?.id || !user?.id) return;

    const targetVer = versions.find((v) => v.id === versionId);
    const verLabel = targetVer?.version_label || targetVer?.version_name || 'Selected version';

    const res = await markVersionAsCurrent({
      projectId: project.id,
      versionId,
      userId: user.id,
    });

    if (res?.error) {
      toast({
        title: 'Could not restore version',
        description: res.error.message || 'Failed to update current version.',
        type: 'error',
      });
      return;
    }

    toast({
      title: 'Current version updated',
      description: `${verLabel} is now marked as the active current version.`,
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
          New version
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
              {workspace?.name} Code Vault
            </h2>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              Repositories and version history for this coding space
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
        <div className="flex min-h-48 items-center justify-center rounded-3xl border border-ink-100 bg-white/50 p-8 dark:border-ink-800 dark:bg-ink-900/50">
          <Spinner className="size-6 text-brand-500" />
          <span className="ms-2 text-sm text-ink-500">Loading code projects…</span>
        </div>
      ) : !project ? (
        <EmptyState
          icon={Braces}
          title="No code projects yet"
          description="Create your first coding project to upload version ZIPs, track release history, and connect your GitHub repository."
          action={
            canCreateProject ? (
              <Button icon={Plus} onClick={() => setCreateProjectOpen(true)}>
                Create Coding Project
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
          {/* Projects Sidebar List */}
          <aside className="space-y-3" aria-label="Projects">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold uppercase tracking-wider text-ink-400">
                Projects ({projects.length})
              </span>
              {canCreateProject && (
                <button
                  type="button"
                  onClick={() => setCreateProjectOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300"
                >
                  <Plus className="size-3.5" /> Add
                </button>
              )}
            </div>

            {projects.map((p) => {
              const pVersionsCount =
                p.id === project.id ? versions.length : undefined;
              const pLatest =
                p.id === project.id ? latestVersion : undefined;

              return (
                <ProjectCard
                  key={p.id}
                  project={p}
                  active={p.id === project.id}
                  versionsCount={pVersionsCount}
                  latestVersion={pLatest}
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
                subtitle={`${project.language || 'Code Project'} · ${versions.length} ${
                  versions.length === 1 ? 'version recorded' : 'versions recorded'
                }`}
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
                        Edit Project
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
                {project.description || 'No project description provided.'}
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
                      Version History Timeline
                    </h3>
                    <p className="text-xs text-ink-500 dark:text-ink-400">
                      All uploaded releases are preserved here. You can download previous archives or restore any version as active.
                    </p>
                  </div>

                  {!selectedReadOnly && (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Upload}
                      onClick={() => setUploadVersionOpen(true)}
                    >
                      Upload Version
                    </Button>
                  )}
                </div>

                {versionsLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Spinner className="size-5 text-brand-500" />
                    <span className="ms-2 text-xs text-ink-500">Updating timeline…</span>
                  </div>
                ) : (
                  <VersionTimeline
                    versions={versions}
                    projectName={project.name}
                    currentVersionId={currentVersion?.id}
                    onMarkCurrent={selectedReadOnly ? undefined : handleMarkCurrent}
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
            onDelete={handleDeleteProject}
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
