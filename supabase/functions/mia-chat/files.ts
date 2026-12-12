/**
 * Loads space files the user EXPLICITLY attached to a MIA message.
 *
 * Authorization: the file rows are read with the USER's client (files RLS = space membership)
 * and must belong to the verified space. Only then is the object downloaded with the service
 * role, using the storage_path from that row (never a path sent by the browser).
 */
// deno-lint-ignore-file no-explicit-any
import { unzipSync, strFromU8 } from 'https://esm.sh/fflate@0.8.2';
import type { Attachment } from '../_shared/ai/provider.ts';

export const MAX_FILES = 3;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES = 14 * 1024 * 1024;
const MAX_TEXT_CHARS = 80_000;
const BUCKET = 'space-files';

const INLINE_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};
const TEXT_EXT = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'svg', 'xml', 'html', 'css', 'js', 'jsx', 'ts', 'tsx',
  'py', 'java', 'c', 'cpp', 'h', 'cs', 'go', 'rs', 'php', 'rb', 'sql', 'yml', 'yaml', 'sh', 'kt', 'swift',
]);

export class FileError extends Error {
  code: 'file_not_found' | 'file_unsupported' | 'file_too_large' | 'file_read_failed';
  fileName?: string;
  constructor(code: FileError['code'], fileName?: string) {
    super(code);
    this.code = code;
    this.fileName = fileName;
  }
}

const extOf = (name: string) => (name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '');

/** What MIA can do with a file name (shared with the browser's picker via the same rules). */
export function fileKind(name: string): 'inline' | 'text' | 'docx' | null {
  const ext = extOf(name);
  if (INLINE_TYPES[ext]) return 'inline';
  if (TEXT_EXT.has(ext)) return 'text';
  if (ext === 'docx') return 'docx';
  return null;
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function clipText(t: string) {
  return t.length > MAX_TEXT_CHARS ? `${t.slice(0, MAX_TEXT_CHARS)}\n…(file truncated)` : t;
}

/** Plain text from a .docx (word/document.xml), paragraphs kept as lines. */
function docxText(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' });
  const xml = files['word/document.xml'];
  if (!xml) throw new Error('not a docx');
  return strFromU8(xml)
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function loadAttachments(
  userDb: any,
  admin: any,
  workspaceId: string | null, // null = "All spaces" mode: any space the user can open (RLS)
  fileIds: string[],
): Promise<{ attachments: Attachment[]; meta: Array<{ id: string; name: string; mimeType: string }> }> {
  if (!fileIds.length) return { attachments: [], meta: [] };

  let query = userDb
    .from('files')
    .select('id, title, file_name, mime_type, file_size, storage_path')
    .in('id', fileIds);
  if (workspaceId) query = query.eq('workspace_id', workspaceId);
  const { data: rows, error } = await query;
  if (error) throw new FileError('file_read_failed');
  const byId = new Map((rows || []).map((r: any) => [r.id, r]));

  let total = 0;
  const attachments: Attachment[] = [];
  const meta: Array<{ id: string; name: string; mimeType: string }> = [];

  for (const id of fileIds) {
    const row: any = byId.get(id);
    if (!row || !row.storage_path) throw new FileError('file_not_found');
    const name = String(row.title || row.file_name || 'file');
    const kind = fileKind(row.file_name || name);
    if (!kind) throw new FileError('file_unsupported', name);
    if (Number(row.file_size) > MAX_FILE_BYTES) throw new FileError('file_too_large', name);

    const { data: blob, error: dlErr } = await admin.storage.from(BUCKET).download(row.storage_path);
    if (dlErr || !blob) throw new FileError('file_read_failed', name);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    total += bytes.length;
    if (bytes.length > MAX_FILE_BYTES || total > MAX_TOTAL_BYTES) throw new FileError('file_too_large', name);

    const ext = extOf(row.file_name || name);
    try {
      if (kind === 'inline') {
        attachments.push({ name, kind: 'inline', mimeType: INLINE_TYPES[ext], base64: toBase64(bytes) });
      } else if (kind === 'docx') {
        attachments.push({ name, kind: 'text', text: clipText(docxText(bytes)) });
      } else {
        attachments.push({ name, kind: 'text', text: clipText(new TextDecoder('utf-8', { fatal: false }).decode(bytes)) });
      }
    } catch {
      throw new FileError('file_read_failed', name);
    }
    meta.push({ id: row.id, name, mimeType: row.mime_type || '' });
  }
  return { attachments, meta };
}
