/**
 * Provider-neutral AI interface for MIA.
 * The rest of the backend talks only to `getAIProvider()`; swapping Gemini for another
 * provider means adding one file and changing the AI_PROVIDER secret.
 */
import { createGeminiProvider } from './gemini.ts';

export type ChatTurn = { role: 'user' | 'assistant'; content: string };

/** A file the user explicitly attached to THIS message. Either inline bytes or extracted text. */
export type Attachment =
  | { name: string; kind: 'inline'; mimeType: string; base64: string }
  | { name: string; kind: 'text'; text: string };

export type GenerateRequest = {
  system: string;
  history: ChatTurn[];
  message: string;
  attachments?: Attachment[];
  maxOutputTokens?: number;
};

export type AIErrorCode =
  | 'not_configured' // missing/invalid key or model secret
  | 'model_unavailable' // the configured model does not exist / is not enabled for this key
  | 'quota_exhausted' // provider free quota for the day (or similar long window) is used up
  | 'provider_rate_limited' // provider per-minute limit; retry shortly
  | 'blocked' // provider refused for safety reasons
  | 'timeout'
  | 'network'
  | 'provider_error';

export class AIError extends Error {
  code: AIErrorCode;
  retryAfterSec?: number;
  constructor(code: AIErrorCode, message: string, retryAfterSec?: number) {
    super(message);
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

export interface AIProvider {
  /** Stable id, e.g. "gemini". Never shown to end users. */
  name: string;
  model: string;
  generate(req: GenerateRequest): Promise<{ text: string }>;
  /** Cheap check that the key works and the configured model exists (no generation). */
  status(): Promise<{ ok: boolean; code?: AIErrorCode }>;
}

export function getAIProvider(): AIProvider {
  const provider = (Deno.env.get('AI_PROVIDER') || 'gemini').toLowerCase();
  if (provider === 'gemini') return createGeminiProvider();
  throw new AIError('not_configured', `Unknown AI_PROVIDER "${provider}"`);
}
