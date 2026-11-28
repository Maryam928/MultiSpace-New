/**
 * MultiSpace · GitHub Integration Service
 * ---------------------------------------
 * Safe, rate-limit-aware client for fetching public GitHub repository
 * metadata and latest commit details without exposing private tokens.
 *
 * Rules:
 *  - Supports public repositories out of the box.
 *  - Handles rate limits (HTTP 403 / 429) gracefully.
 *  - Clearly indicates when a repository is not found or private (requires OAuth).
 *  - Never exposes or requires private tokens in client code.
 */

/**
 * Extracts owner and repo from a variety of GitHub URL formats:
 *  - https://github.com/owner/repo
 *  - https://github.com/owner/repo.git
 *  - https://github.com/owner/repo/tree/main
 *  - github.com/owner/repo
 *  - owner/repo
 */
export function parseGitHubUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  const cleaned = rawUrl.trim().replace(/\/+$/, '');

  // Match github.com/:owner/:repo or git@github.com::owner/:repo
  const httpsMatch = cleaned.match(/github\.com[/:]([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)/i);
  if (httpsMatch) {
    const owner = httpsMatch[1];
    const repo = httpsMatch[2].replace(/\.git$/i, '');
    return { owner, repo, fullName: `${owner}/${repo}` };
  }

  // Match bare owner/repo (e.g. "facebook/react")
  const bareMatch = cleaned.match(/^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)$/);
  if (bareMatch) {
    const owner = bareMatch[1];
    const repo = bareMatch[2].replace(/\.git$/i, '');
    return { owner, repo, fullName: `${owner}/${repo}` };
  }

  return null;
}

/**
 * Formats a normalized GitHub repository web URL from owner/repo.
 */
export function getGitHubWebUrl(owner, repo) {
  if (!owner || !repo) return '';
  return `https://github.com/${owner}/${repo}`;
}

/**
 * Checks response status and extracts error details.
 */
function handleGitHubErrors(res) {
  const remaining = res.headers.get('x-ratelimit-remaining');
  const resetEpoch = res.headers.get('x-ratelimit-reset');

  if (res.status === 403 || res.status === 429 || remaining === '0') {
    let resetTimeText = '';
    if (resetEpoch) {
      try {
        const resetDate = new Date(parseInt(resetEpoch, 10) * 1000);
        resetTimeText = ` Rate limit resets at ${resetDate.toLocaleTimeString()}.`;
      } catch {
        /* ignore parse errors */
      }
    }
    return {
      error: 'RATE_LIMITED',
      status: res.status,
      message: `GitHub API rate limit exceeded.${resetTimeText} Please try again later.`,
    };
  }

  if (res.status === 404) {
    return {
      error: 'NOT_FOUND',
      status: 404,
      message:
        'Repository not found. If this is a private repository, note that only public repositories are currently accessible without OAuth authorization.',
    };
  }

  if (!res.ok) {
    return {
      error: 'HTTP_ERROR',
      status: res.status,
      message: `GitHub API returned status ${res.status} (${res.statusText || 'Error'}).`,
    };
  }

  return null;
}

/**
 * In-memory cache to prevent hitting rate limits during navigation / re-renders.
 * Entries expire after 3 minutes.
 */
const repoCache = new Map();
const commitCache = new Map();
const CACHE_TTL_MS = 3 * 60 * 1000;

function getCached(cache, key) {
  const item = cache.get(key);
  if (!item) return null;
  if (Date.now() - item.timestamp > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return item.data;
}

function setCached(cache, key, data) {
  cache.set(key, { data, timestamp: Date.now() });
}

/**
 * Fetches repository metadata from the public GitHub REST API.
 */
export async function fetchGitHubRepoDetails(owner, repo) {
  if (!owner || !repo) {
    return { data: null, error: 'Missing owner or repository name.' };
  }

  const cacheKey = `${owner}/${repo}`.toLowerCase();
  const cached = getCached(repoCache, cacheKey);
  if (cached) {
    return { data: cached, error: null };
  }

  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: {
        Accept: 'application/vnd.github.v3+json',
      },
    });

    const errorResult = handleGitHubErrors(res);
    if (errorResult) {
      return { data: null, error: errorResult };
    }

    const json = await res.json();
    const data = {
      name: json.name,
      fullName: json.full_name,
      description: json.description || '',
      stars: json.stargazers_count ?? 0,
      forks: json.forks_count ?? 0,
      openIssues: json.open_issues_count ?? 0,
      language: json.language || 'Unknown',
      defaultBranch: json.default_branch || 'main',
      htmlUrl: json.html_url,
      isPrivate: Boolean(json.private),
      createdAt: json.created_at,
      updatedAt: json.updated_at,
      pushedAt: json.pushed_at,
      license: json.license?.spdx_id || json.license?.name || null,
      topics: Array.isArray(json.topics) ? json.topics : [],
    };

    setCached(repoCache, cacheKey, data);
    return { data, error: null };
  } catch (err) {
    return {
      data: null,
      error: {
        error: 'NETWORK_ERROR',
        message: err.message || 'Network error while contacting GitHub API.',
      },
    };
  }
}

/**
 * Fetches the latest commit information from the public GitHub REST API.
 */
export async function fetchGitHubLatestCommit(owner, repo, branch = '') {
  if (!owner || !repo) {
    return { data: null, error: 'Missing owner or repository name.' };
  }

  const cacheKey = `${owner}/${repo}:${branch || 'default'}`.toLowerCase();
  const cached = getCached(commitCache, cacheKey);
  if (cached) {
    return { data: cached, error: null };
  }

  try {
    const query = branch ? `?sha=${encodeURIComponent(branch)}&per_page=1` : '?per_page=1';
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/commits${query}`, {
      headers: {
        Accept: 'application/vnd.github.v3+json',
      },
    });

    const errorResult = handleGitHubErrors(res);
    if (errorResult) {
      return { data: null, error: errorResult };
    }

    const commits = await res.json();
    if (!Array.isArray(commits) || commits.length === 0) {
      return { data: null, error: { error: 'NO_COMMITS', message: 'No commits found in this repository.' } };
    }

    const c = commits[0];
    const data = {
      sha: c.sha ? c.sha.substring(0, 7) : '',
      fullSha: c.sha || '',
      message: c.commit?.message ? c.commit.message.split('\n')[0] : 'No commit message',
      fullMessage: c.commit?.message || '',
      authorName: c.commit?.author?.name || c.author?.login || 'Unknown author',
      authorAvatar: c.author?.avatar_url || null,
      authorDate: c.commit?.author?.date || c.commit?.committer?.date || null,
      htmlUrl: c.html_url || `https://github.com/${owner}/${repo}/commit/${c.sha}`,
    };

    setCached(commitCache, cacheKey, data);
    return { data, error: null };
  } catch (err) {
    return {
      data: null,
      error: {
        error: 'NETWORK_ERROR',
        message: err.message || 'Network error while contacting GitHub API for commits.',
      },
    };
  }
}
