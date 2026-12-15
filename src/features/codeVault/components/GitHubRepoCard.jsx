import { useState, useEffect, useCallback } from 'react';
import {
  GitBranch,
  Star,
  GitFork,
  ExternalLink,
  GitCommit,
  Clock,
  AlertCircle,
  RefreshCw,
  Code2,
  Lock,
  Globe,
} from 'lucide-react';
import Badge from '../../../components/ui/Badge';
import Button from '../../../components/ui/Button';
import Spinner from '../../../components/ui/Spinner';
import {
  parseGitHubUrl,
  fetchGitHubRepoDetails,
  fetchGitHubLatestCommit,
  getGitHubWebUrl,
} from '../../../services/github.service';
import { formatRelative } from '../../../utils/format';
import { useT } from '../../../contexts/LanguageContext';

/**
 * GitHub repository preview card:
 * Displays public repository information, stats (stars, forks, open issues),
 * and the latest commit fetched directly from GitHub REST API.
 * Handles rate limits, not found, and private repository notices gracefully.
 */
export default function GitHubRepoCard({ repoUrl }) {
  const { t } = useT();
  const [loading, setLoading] = useState(false);
  const [repoData, setRepoData] = useState(null);
  const [commitData, setCommitData] = useState(null);
  const [errorInfo, setErrorInfo] = useState(null);
  const [parsed, setParsed] = useState(null);

  const loadGitHubInfo = useCallback(async () => {
    const p = parseGitHubUrl(repoUrl);
    setParsed(p);
    if (!p) {
      setRepoData(null);
      setCommitData(null);
      setErrorInfo(null);
      return;
    }

    setLoading(true);
    setErrorInfo(null);

    try {
      const [repoRes, commitRes] = await Promise.all([
        fetchGitHubRepoDetails(p.owner, p.repo),
        fetchGitHubLatestCommit(p.owner, p.repo),
      ]);

      if (repoRes.error) {
        setErrorInfo(repoRes.error);
        setRepoData(null);
      } else {
        setRepoData(repoRes.data);
      }

      if (commitRes.data) {
        setCommitData(commitRes.data);
      } else {
        setCommitData(null);
      }
    } catch (err) {
      setErrorInfo({
        error: 'CLIENT_ERROR',
        message: err.message || 'Failed to query GitHub repository.',
      });
    } finally {
      setLoading(false);
    }
  }, [repoUrl]);

  useEffect(() => {
    loadGitHubInfo();
  }, [loadGitHubInfo]);

  if (!repoUrl) return null;

  const webUrl = parsed ? getGitHubWebUrl(parsed.owner, parsed.repo) : repoUrl;

  return (
    <div className="overflow-hidden rounded-2xl border border-ink-200/80 bg-white transition-colors dark:border-ink-800 dark:bg-ink-900">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 bg-ink-50/50 px-5 py-3.5 dark:border-ink-800 dark:bg-ink-850/50">
        <div className="flex items-center gap-2.5">
          <div className="grid size-8 place-items-center rounded-xl bg-ink-900 text-white shadow-sm dark:bg-white dark:text-ink-900">
            <GitBranch className="size-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-bold text-ink-900 dark:text-white">
                {parsed?.fullName || repoUrl}
              </span>
              <Badge tone="sky" icon={Globe} className="text-[11px]">
                {t('ui.public_github_repo')}
              </Badge>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            icon={RefreshCw}
            loading={loading}
            onClick={loadGitHubInfo}
            aria-label={t('ui.refresh_github_data')}
            className="text-xs"
          >
            {t('ui.refresh')}
          </Button>
          <a
            href={webUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 shadow-sm transition hover:border-brand-300 hover:text-brand-600 dark:border-ink-700 dark:bg-ink-800 dark:text-ink-200 dark:hover:text-brand-300"
          >
            Open on GitHub <ExternalLink className="size-3" />
          </a>
        </div>
      </div>

      {/* Body Area */}
      <div className="p-5">
        {loading && !repoData ? (
          <div className="flex items-center justify-center py-6">
            <Spinner className="size-5 text-brand-500" />
            <span className="ms-2 text-xs text-ink-500">{t('ui.querying_github_api')}</span>
          </div>
        ) : errorInfo ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                  {errorInfo.error === 'RATE_LIMITED'
                    ? 'GitHub API Rate Limit Reached'
                    : errorInfo.error === 'NOT_FOUND'
                    ? 'Repository Not Accessible (Public Repositories Only)'
                    : 'GitHub Connection Notice'}
                </p>
                <p className="text-xs text-amber-700 dark:text-amber-300">{errorInfo.message}</p>
                {errorInfo.error === 'NOT_FOUND' && (
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-ink-500 dark:text-ink-400">
                    <Lock className="size-3" />
                    {t('ui.private_repositories_require_github_oauth_app_au')}
                  </p>
                )}
              </div>
            </div>
          </div>
        ) : repoData ? (
          <div className="space-y-4">
            {/* Description */}
            {repoData.description && (
              <p className="text-xs leading-relaxed text-ink-600 dark:text-ink-300">
                {repoData.description}
              </p>
            )}

            {/* Metrics Chips */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-1.5 rounded-lg bg-ink-100/70 px-2.5 py-1 text-xs font-medium text-ink-700 dark:bg-ink-800 dark:text-ink-300">
                <Star className="size-3 text-amber-500 fill-amber-500" />
                <span>{repoData.stars.toLocaleString()} stars</span>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-lg bg-ink-100/70 px-2.5 py-1 text-xs font-medium text-ink-700 dark:bg-ink-800 dark:text-ink-300">
                <GitFork className="size-3 text-ink-500" />
                <span>{repoData.forks.toLocaleString()} forks</span>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-lg bg-ink-100/70 px-2.5 py-1 text-xs font-medium text-ink-700 dark:bg-ink-800 dark:text-ink-300">
                <Code2 className="size-3 text-brand-500" />
                <span>{repoData.language}</span>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-lg bg-ink-100/70 px-2.5 py-1 text-xs font-medium text-ink-700 dark:bg-ink-800 dark:text-ink-300">
                <GitBranch className="size-3 text-sky-500" />
                <span>branch: {repoData.defaultBranch}</span>
              </div>
            </div>

            {/* Latest Commit Details */}
            {commitData && (
              <div className="rounded-2xl border border-ink-100 bg-ink-50/70 p-3.5 dark:border-ink-800 dark:bg-ink-850/60">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-ink-400">
                    <GitCommit className="size-3.5 text-brand-500" /> Latest commit
                  </span>
                  <a
                    href={commitData.htmlUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300"
                  >
                    #{commitData.sha}
                  </a>
                </div>
                <p className="line-clamp-2 text-xs font-medium text-ink-800 dark:text-ink-100">
                  {commitData.message}
                </p>
                <div className="mt-2 flex items-center gap-2 text-[11px] text-ink-400">
                  {commitData.authorAvatar && (
                    <img
                      src={commitData.authorAvatar}
                      alt={commitData.authorName}
                      className="size-4 rounded-full"
                    />
                  )}
                  <span className="font-medium text-ink-600 dark:text-ink-300">
                    {commitData.authorName}
                  </span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3" /> {formatRelative(commitData.authorDate)}
                  </span>
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-ink-400">{t('ui.no_public_repository_information_available')}</p>
        )}
      </div>
    </div>
  );
}
