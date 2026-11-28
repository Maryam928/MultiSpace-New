import { useState, useId, useEffect } from 'react';
import { Plus, Braces, GitBranch, AlertCircle, Sparkles } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { Field, Input, Select } from '../../../components/ui/FormControls';
import Alert from '../../../components/ui/Alert';

const COMMON_LANGUAGES = [
  { value: 'JavaScript', label: 'JavaScript' },
  { value: 'TypeScript', label: 'TypeScript' },
  { value: 'Python', label: 'Python' },
  { value: 'Rust', label: 'Rust' },
  { value: 'Go', label: 'Go' },
  { value: 'Java', label: 'Java' },
  { value: 'C++', label: 'C++' },
  { value: 'PHP', label: 'PHP' },
  { value: 'HTML/CSS', label: 'HTML/CSS' },
  { value: 'Other', label: 'Other' },
];

/**
 * Modal to create a new coding project scoped to a Coding Space.
 */
export default function CreateProjectModal({
  open,
  onClose,
  workspaces = [],
  currentWorkspaceId = '',
  onCreate,
  onCreateWorkspace,
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [language, setLanguage] = useState('JavaScript');
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const nameId = useId();
  const descId = useId();
  const repoId = useId();
  const langId = useId();
  const wsId = useId();

  // Filter workspaces to coding spaces
  const codingSpaces = workspaces.filter((w) => w.type === 'coding');

  useEffect(() => {
    if (open) {
      setName('');
      setDescription('');
      setRepoUrl('');
      setLanguage('JavaScript');
      setError(null);
      setLoading(false);

      if (currentWorkspaceId) {
        setSelectedWorkspaceId(currentWorkspaceId);
      } else if (codingSpaces.length > 0) {
        setSelectedWorkspaceId(codingSpaces[0].id);
      } else {
        setSelectedWorkspaceId('');
      }
    }
  }, [open, currentWorkspaceId, codingSpaces.length]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Project name is required.');
      return;
    }

    if (!selectedWorkspaceId) {
      setError('Please select or create a Coding Space for this project.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await onCreate({
        projectName: trimmedName,
        description: description.trim(),
        repoUrl: repoUrl.trim(),
        language,
        workspaceId: selectedWorkspaceId,
      });

      if (res?.error) {
        setError(res.error.message || 'Failed to create project.');
      } else {
        onClose();
      }
    } catch (err) {
      setError(err.message || 'An unexpected error occurred.');
    } finally {
      setLoading(false);
    }
  };

  const hasNoCodingSpaces = codingSpaces.length === 0 && !currentWorkspaceId;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create Coding Project"
      description="Add a project to your Coding Space to manage versions and sync with GitHub."
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon={Plus}
            loading={loading}
            disabled={hasNoCodingSpaces}
            onClick={handleSubmit}
          >
            Create Project
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <Alert tone="error" title={error} />}

        {hasNoCodingSpaces ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div>
                <h4 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                  No Coding Space Found
                </h4>
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                  Smart Code Vault projects must be connected to a space categorized as “Coding”.
                </p>
                {onCreateWorkspace && (
                  <Button
                    size="sm"
                    variant="primary"
                    icon={Sparkles}
                    className="mt-3"
                    onClick={() => {
                      onClose();
                      onCreateWorkspace();
                    }}
                  >
                    Create a Coding Space
                  </Button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Coding Space Selector */}
            <Field
              label="Target Coding Space"
              htmlFor={wsId}
              hint="Connects this project to a dedicated coding space."
            >
              <Select
                id={wsId}
                value={selectedWorkspaceId}
                onChange={(e) => setSelectedWorkspaceId(e.target.value)}
                options={codingSpaces.map((w) => ({
                  value: w.id,
                  label: `${w.name} (${w.type})`,
                }))}
              />
            </Field>

            {/* Project Name */}
            <Field
              label="Project Name"
              htmlFor={nameId}
              hint="e.g. MultiSpace Core, Task Engine, React Portfolio"
            >
              <Input
                id={nameId}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="My Awesome App"
                required
                autoFocus
              />
            </Field>

            {/* Primary Language */}
            <Field label="Primary Language" htmlFor={langId}>
              <Select
                id={langId}
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                options={COMMON_LANGUAGES}
              />
            </Field>

            {/* GitHub Repository URL */}
            <Field
              label="GitHub Repository URL (Optional)"
              htmlFor={repoId}
              hint="Public GitHub repositories are supported (e.g. https://github.com/facebook/react)."
            >
              <div className="relative">
                <Input
                  id={repoId}
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  placeholder="https://github.com/username/repository"
                  className="pe-9 font-mono text-xs"
                />
                <GitBranch className="pointer-events-none absolute inset-y-0 end-3 my-auto size-4 text-ink-400" />
              </div>
            </Field>

            {/* Description */}
            <Field
              label="Description (Optional)"
              htmlFor={descId}
              hint="Brief summary of what this code project does."
            >
              <textarea
                id={descId}
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Project overview, stack, and goals…"
                className="w-full rounded-xl border border-ink-200 bg-white p-3 text-sm text-ink-800 placeholder:text-ink-400 transition focus:border-brand-400 focus:ring-4 focus:ring-brand-500/10 focus:outline-none dark:border-ink-700 dark:bg-ink-850 dark:text-ink-100"
              />
            </Field>
          </>
        )}
      </form>
    </Modal>
  );
}
