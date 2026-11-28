/**
 * AppCompatibilityService
 * Determines how a web application URL should be loaded inside MultiSpace's
 * Universal App Window (embeddable URL transform, known X-Frame-Options/CSP
 * restrictions, external desktop protocols, or unknown -> probe with timeout).
 */

const SAFE_WEB_PROTOCOLS = new Set(['http:', 'https:']);

/** Known-embeddable URL transforms */
const EMBED_TRANSFORMS = [
  // YouTube watch / shorts / youtu.be -> /embed/
  {
    test: (parsed) =>
      /(?:^|\.)youtube\.com$/.test(parsed.hostname) ||
      parsed.hostname === 'youtu.be',
    transform: (parsed) => {
      if (parsed.pathname.startsWith('/embed/')) return parsed.toString();
      if (parsed.hostname === 'youtu.be') {
        const id = parsed.pathname.replace(/^\//, '').split('/')[0];
        return id ? `https://www.youtube.com/embed/${id}` : null;
      }
      if (parsed.pathname.startsWith('/shorts/')) {
        const id = parsed.pathname.replace('/shorts/', '').split('/')[0];
        return id ? `https://www.youtube.com/embed/${id}` : null;
      }
      const v = parsed.searchParams.get('v');
      return v ? `https://www.youtube.com/embed/${v}` : null;
    },
  },
  // Spotify open.spotify.com/<type>/<id> -> /embed/<type>/<id>
  {
    test: (parsed) =>
      parsed.hostname === 'open.spotify.com' &&
      /^\/(track|album|playlist|artist|episode|show)\//.test(parsed.pathname),
    transform: (parsed) => {
      if (parsed.pathname.startsWith('/embed/')) return parsed.toString();
      return `https://open.spotify.com/embed${parsed.pathname}${parsed.search}`;
    },
  },
  // Google Calendar embed
  {
    test: (parsed) => parsed.hostname === 'calendar.google.com',
    transform: (parsed) => {
      if (parsed.pathname.includes('/embed')) return parsed.toString();
      return 'https://calendar.google.com/calendar/embed';
    },
  },
  // Google Drive file /preview or Docs /preview /pub
  {
    test: (parsed) =>
      parsed.hostname === 'drive.google.com' &&
      /\/file\/d\/[^/]+/.test(parsed.pathname),
    transform: (parsed) => {
      const match = parsed.pathname.match(/\/file\/d\/([^/]+)/);
      return match ? `https://drive.google.com/file/d/${match[1]}/preview` : null;
    },
  },
  // Figma official embed URL
  {
    test: (parsed) =>
      /(?:^|\.)figma\.com$/.test(parsed.hostname) &&
      parsed.pathname.startsWith('/embed'),
    transform: (parsed) => parsed.toString(),
  },
];

/**
 * Hosts with well-established X-Frame-Options (DENY/SAMEORIGIN) or
 * CSP frame-ancestors restrictions blocking third-party iframe embedding.
 */
const ESTABLISHED_BLOCKED_HOSTS = new Set([
  'gmail.com',
  'mail.google.com',
  'accounts.google.com',
  'github.com',
  'gist.github.com',
  'linkedin.com',
  'figma.com',
  'notion.so',
  'notion.site',
  'slack.com',
  'app.slack.com',
  'discord.com',
  'teams.microsoft.com',
  'login.microsoftonline.com',
  'login.live.com',
  'canva.com',
  'stackoverflow.com',
  'vscode.dev',
  'trello.com',
  'asana.com',
  'app.asana.com',
  'clickup.com',
  'app.clickup.com',
  'monday.com',
  'airtable.com',
  'dropbox.com',
  'x.com',
  'twitter.com',
  'facebook.com',
  'instagram.com',
  'reddit.com',
  'paypal.com',
  'stripe.com',
  'dashboard.stripe.com',
]);

/** Hosts known to permit iframe embedding directly */
const ESTABLISHED_ALLOWED_HOSTS = new Set([
  'codepen.io',
  'jsfiddle.net',
  'codesandbox.io',
  'stackblitz.com',
  'wikipedia.org',
  'en.wikipedia.org',
  'ar.wikipedia.org',
  'wikimedia.org',
  'maps.google.com',
]);

function normalizeHost(hostname) {
  return (hostname || '').toLowerCase().replace(/^www\./, '');
}

function hostMatchesSet(hostname, set) {
  if (!hostname) return false;
  if (set.has(hostname)) return true;
  for (const domain of set) {
    if (hostname.endsWith(`.${domain}`)) return true;
  }
  return false;
}

/**
 * Evaluates embedding compatibility for any application URL.
 *
 * @param {string} url
 * @returns {{
 *   status: 'embeddable' | 'blocked' | 'unknown' | 'external_protocol' | 'invalid',
 *   embedUrl: string | null,
 *   reason: string,
 * }}
 */
export function checkEmbedCompatibility(url) {
  if (!url || typeof url !== 'string') {
    return { status: 'invalid', embedUrl: null, reason: 'No URL provided' };
  }

  const trimmed = url.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:')
  ) {
    return { status: 'invalid', embedUrl: null, reason: 'Unsafe URL scheme' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { status: 'invalid', embedUrl: null, reason: 'Invalid URL format' };
  }

  if (!SAFE_WEB_PROTOCOLS.has(parsed.protocol)) {
    return {
      status: 'external_protocol',
      embedUrl: null,
      reason: `External desktop protocol (${parsed.protocol.replace(':', '')})`,
    };
  }

  for (const rule of EMBED_TRANSFORMS) {
    if (rule.test(parsed)) {
      const transformed = rule.transform(parsed);
      if (transformed) {
        return {
          status: 'embeddable',
          embedUrl: transformed,
          reason: 'Embed URL supported',
        };
      }
    }
  }

  const host = normalizeHost(parsed.hostname);

  if (hostMatchesSet(host, ESTABLISHED_BLOCKED_HOSTS)) {
    return {
      status: 'blocked',
      embedUrl: null,
      reason: 'Website enforces X-Frame-Options or CSP frame-ancestors restrictions',
    };
  }

  if (hostMatchesSet(host, ESTABLISHED_ALLOWED_HOSTS)) {
    return {
      status: 'embeddable',
      embedUrl: parsed.toString(),
      reason: 'Known embeddable host',
    };
  }

  return {
    status: 'unknown',
    embedUrl: parsed.toString(),
    reason: 'Compatibility not pre-classified — attempting live iframe load',
  };
}

/**
 * Returns a transformed embed URL if known, otherwise null.
 */
export function getEmbedUrlCompat(url) {
  const result = checkEmbedCompatibility(url);
  return result.status === 'embeddable' ? result.embedUrl : null;
}
