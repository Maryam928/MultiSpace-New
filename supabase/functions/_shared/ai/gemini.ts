/**
 * Google Gemini (AI Studio API key) implementation of the MIA AI provider.
 *
 * Secrets:
 *   GEMINI_API_KEY  required. Create it in Google AI Studio in a project WITHOUT billing,
 *                   so usage can only ever be free tier.
 *   GEMINI_MODEL    required. Exact model id (e.g. one listed by the `status` check).
 *                   There is deliberately NO fallback model: if it fails, MIA reports it.
 */
import { AIError, type AIProvider, type GenerateRequest } from './provider.ts';

const API = 'https://generativelanguage.googleapis.com/v1beta';
const TIMEOUT_MS = 45_000;

type GoogleError = {
  error?: {
    code?: number;
    message?: string;
    status?: string;
    details?: Array<Record<string, unknown>>;
  };
};

function retryDelaySec(details: Array<Record<string, unknown>> = []): number | undefined {
  for (const d of details) {
    const delay = d['retryDelay'];
    if (typeof delay === 'string') {
      const n = parseFloat(delay);
      if (!Number.isNaN(n)) return Math.ceil(n);
    }
  }
  return undefined;
}

/** A per-day quota id means "come back tomorrow"; anything else is a short burst limit. */
function isDailyQuota(details: Array<Record<string, unknown>> = []): boolean {
  return details.some((d) =>
    Array.isArray(d['violations']) &&
    (d['violations'] as Array<Record<string, unknown>>).some((v) =>
      /PerDay|per_day|daily/i.test(String(v['quotaId'] ?? v['quotaMetric'] ?? '')),
    ),
  );
}

function mapError(status: number, body: GoogleError): AIError {
  const e = body.error || {};
  const msg = e.message || `Gemini error ${status}`;
  const details = e.details || [];
  if (status === 429 || e.status === 'RESOURCE_EXHAUSTED') {
    const retry = retryDelaySec(details);
    if (isDailyQuota(details)) return new AIError('quota_exhausted', msg, retry);
    return new AIError('provider_rate_limited', msg, retry ?? 30);
  }
  if (status === 404 || e.status === 'NOT_FOUND') return new AIError('model_unavailable', msg);
  if (status === 401 || status === 403 || /API key/i.test(msg)) return new AIError('not_configured', msg);
  if (status === 400 && /model/i.test(msg)) return new AIError('model_unavailable', msg);
  return new AIError('provider_error', msg);
}

async function call(path: string, key: string, init: RequestInit = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API}/${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key, ...(init.headers || {}) },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw mapError(res.status, body as GoogleError);
    return body;
  } catch (err) {
    if (err instanceof AIError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new AIError('timeout', 'The AI provider took too long to answer.');
    }
    throw new AIError('network', 'Could not reach the AI provider.');
  } finally {
    clearTimeout(timer);
  }
}

/** Attached files go before the question, each clearly labelled as user-provided data. */
function attachmentParts(req: GenerateRequest) {
  const parts: Array<Record<string, unknown>> = [];
  for (const a of req.attachments || []) {
    if (a.kind === 'inline') {
      parts.push({ text: `[Attached file: ${a.name}]` });
      parts.push({ inlineData: { mimeType: a.mimeType, data: a.base64 } });
    } else {
      parts.push({ text: `[Attached file: ${a.name}]
<FILE_CONTENT>
${a.text}
</FILE_CONTENT>` });
    }
  }
  return parts;
}

export function createGeminiProvider(): AIProvider {
  const key = Deno.env.get('GEMINI_API_KEY') || '';
  const model = (Deno.env.get('GEMINI_MODEL') || '').trim().replace(/^models\//, '');

  function ensureConfigured() {
    if (!key) throw new AIError('not_configured', 'GEMINI_API_KEY is not set.');
    if (!model) throw new AIError('not_configured', 'GEMINI_MODEL is not set.');
  }

  return {
    name: 'gemini',
    model,

    async generate(req: GenerateRequest) {
      ensureConfigured();
      const contents = [
        ...req.history.map((t) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.content }] })),
        { role: 'user', parts: [...attachmentParts(req), { text: req.message }] },
      ];
      const body = await call(`models/${encodeURIComponent(model)}:generateContent`, key, {
        method: 'POST',
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: req.system }] },
          contents,
          generationConfig: { maxOutputTokens: req.maxOutputTokens ?? 2048, temperature: 0.6 },
        }),
      });

      if (body?.promptFeedback?.blockReason) {
        throw new AIError('blocked', `Blocked: ${body.promptFeedback.blockReason}`);
      }
      const cand = body?.candidates?.[0];
      const text = (cand?.content?.parts || [])
        .map((p: { text?: string; thought?: boolean }) => (p.thought ? '' : p.text || ''))
        .join('')
        .trim();
      if (!text) {
        if (cand?.finishReason === 'SAFETY' || cand?.finishReason === 'PROHIBITED_CONTENT') {
          throw new AIError('blocked', 'Blocked by safety filters.');
        }
        throw new AIError('provider_error', `Empty answer (finishReason: ${cand?.finishReason ?? 'unknown'})`);
      }
      return { text };
    },

    async status() {
      try {
        ensureConfigured();
        await call(`models/${encodeURIComponent(model)}`, key);
        return { ok: true };
      } catch (err) {
        return { ok: false, code: err instanceof AIError ? err.code : 'provider_error' };
      }
    },
  };
}

/** Lists model ids this key can use for chat. Used only by the admin `models` check. */
export async function listGeminiChatModels(): Promise<string[]> {
  const key = Deno.env.get('GEMINI_API_KEY') || '';
  if (!key) throw new AIError('not_configured', 'GEMINI_API_KEY is not set.');
  const out: string[] = [];
  let pageToken = '';
  for (let i = 0; i < 5; i++) {
    const body = await call(`models?pageSize=200${pageToken ? `&pageToken=${pageToken}` : ''}`, key);
    for (const m of body.models || []) {
      if ((m.supportedGenerationMethods || []).includes('generateContent')) out.push(String(m.name).replace(/^models\//, ''));
    }
    pageToken = body.nextPageToken || '';
    if (!pageToken) break;
  }
  return out;
}
