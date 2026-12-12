import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Check,
  Copy,
  Eye,
  History,
  Lock,
  MessageSquarePlus,
  RefreshCw,
  Sparkles,
  Trash2,
  Paperclip,
  FileText,
  X,
} from 'lucide-react';
import WorkspaceIcon from '../workspaces/components/WorkspaceIcon';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import Spinner from '../../components/ui/Spinner';
import MiaMarkdown from './MiaMarkdown';
import MiaForYou from './MiaForYou';
import { suggestedPrompts } from './prompts';
import { useT } from '../../contexts/LanguageContext';
import {
  MIA_ALL_SPACES,
  MIA_MAX_MESSAGE,
  deleteConversation,
  getMiaContext,
  getMiaStatus,
  listSpaceFilesForMia,
  miaCanReadFile,
  MIA_MAX_FILES,
  listConversations,
  listMessages,
  sendMiaMessage,
} from '../../services/mia.service';
import { cn } from '../../utils/cn';

export function MiaAvatar({ size = 'md' }) {
  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-soft',
        size === 'sm' ? 'size-7 rounded-xl' : 'size-10',
      )}
      aria-hidden="true"
    >
      <Sparkles className={size === 'sm' ? 'size-3.5' : 'size-5'} />
    </span>
  );
}

const STATUS_DOT = {
  checking: 'bg-ink-300 animate-pulse',
  online: 'bg-emerald-500',
  offline: 'bg-amber-500',
  setup: 'bg-ink-400',
};

/** "5 minutes ago" in the UI language. A time slightly ahead of this device's clock reads as "now". */
function relTime(date, lang) {
  const diffMin = Math.min(0, Math.round((new Date(date).getTime() - Date.now()) / 60000));
  const rtf = new Intl.RelativeTimeFormat(lang === 'ar' ? 'ar-EG' : 'en', { numeric: 'auto' });
  if (Math.abs(diffMin) < 60) return rtf.format(diffMin, 'minute');
  const h = Math.round(diffMin / 60);
  if (Math.abs(h) < 24) return rtf.format(h, 'hour');
  return rtf.format(Math.round(h / 24), 'day');
}

function errorText(t, err) {
  if (!err) return '';
  const key = `mia.err.${err.code || 'generic'}`;
  const msg = t(key, { s: err.retryAfter || 30, file: err.fileName || '' });
  return msg && msg !== key ? msg : t('mia.err.generic');
}

function CopyButton({ text, t }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200"
    >
      {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
      {copied ? t('mia.copied') : t('mia.copy')}
    </button>
  );
}

function AttachmentChips({ files, onRemove, removeLabel, mine }) {
  if (!files?.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {files.map((f) => (
        <span
          key={f.id}
          className={cn(
            'inline-flex max-w-[14rem] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium',
            mine ? 'bg-white/15 text-white' : 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200',
          )}
        >
          <FileText className="size-3 shrink-0" />
          <span dir="auto" className="truncate">{f.name}</span>
          {onRemove && (
            <button
              type="button"
              onClick={() => onRemove(f.id)}
              className="ms-0.5 rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
              aria-label={`${removeLabel} ${f.name}`}
            >
              <X className="size-3" />
            </button>
          )}
        </span>
      ))}
    </div>
  );
}

function Bubble({ role, children, failed }) {
  const mine = role === 'user';
  return (
    <div className={cn('ms-item-in flex gap-2.5', mine ? 'justify-end' : 'justify-start')}>
      {!mine && <MiaAvatar size="sm" />}
      <div
        dir="auto"
        className={cn(
          'max-w-[85%] rounded-2xl px-4 py-2.5 sm:max-w-[75%]',
          mine
            ? 'rounded-ee-md bg-brand-600 text-white dark:bg-brand-500'
            : 'rounded-es-md border border-ink-200/80 bg-white text-ink-800 dark:border-ink-800 dark:bg-ink-900 dark:text-ink-100',
          failed && 'opacity-70',
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** The MIA chat for ONE space. Mount it with key={workspace.id} so each space is independent. */
export default function MiaChat({ workspace, belowHeader = false }) {
  const { t, lang } = useT();

  const [status, setStatus] = useState('checking');
  const [conversations, setConversations] = useState([]);
  const [convLoading, setConvLoading] = useState(true);
  const [convError, setConvError] = useState(false);
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [msgLoading, setMsgLoading] = useState(false);
  const [pending, setPending] = useState(null); // { text, error? }
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [context, setContext] = useState(null); // { stats, text }
  const [contextOpen, setContextOpen] = useState(false);
  const [attached, setAttached] = useState([]); // [{ id, name }]
  const [pickerOpen, setPickerOpen] = useState(false);
  const [spaceFiles, setSpaceFiles] = useState(null); // null = not loaded yet

  const sendingRef = useRef(false);
  const requestRef = useRef(0);
  const skipLoadRef = useRef(null);
  const scrollRef = useRef(null);
  const inputRef = useRef(null);

  // ── availability ─────────────────────────────────────────────────────────
  useEffect(() => {
    let alive = true;
    getMiaStatus().then(({ data, error }) => {
      if (!alive) return;
      if (data?.available) setStatus('online');
      else if ((data && !data.configured) || error?.code === 'not_deployed') setStatus('setup');
      else setStatus('offline');
    });
    return () => {
      alive = false;
    };
  }, []);

  // What MIA can read here (no AI call). Refreshed after each answer, since tasks may change.
  const loadContext = useCallback(() => {
    getMiaContext(workspace.id).then(({ data }) => data && setContext(data));
  }, [workspace.id]);

  useEffect(() => {
    loadContext();
  }, [loadContext]);

  // ── conversation list ────────────────────────────────────────────────────
  const loadConversations = useCallback(async () => {
    setConvLoading(true);
    setConvError(false);
    const { data, error } = await listConversations(workspace.id);
    setConvLoading(false);
    if (error) setConvError(true);
    else setConversations(data);
  }, [workspace.id]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  // ── messages of the open conversation ────────────────────────────────────
  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      return undefined;
    }
    if (skipLoadRef.current === activeId) {
      skipLoadRef.current = null;
      return undefined;
    }
    let alive = true;
    setMsgLoading(true);
    listMessages(activeId).then(({ data }) => {
      if (!alive) return;
      setMessages(data);
      setMsgLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [activeId]);

  // Keep the newest message in view.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, pending, sending, msgLoading]);

  // Auto-resize the composer.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [input]);

  function openConversation(id) {
    requestRef.current += 1; // ignore answers for the conversation we leave
    setSending(false);
    sendingRef.current = false;
    setPending(null);
    setActiveId(id);
    setHistoryOpen(false);
  }

  async function openPicker() {
    setPickerOpen((v) => !v);
    if (spaceFiles === null) {
      const { data } = await listSpaceFilesForMia(workspace.id);
      setSpaceFiles(data);
    }
  }

  function toggleFile(f) {
    setAttached((list) => {
      if (list.some((a) => a.id === f.id)) return list.filter((a) => a.id !== f.id);
      if (list.length >= MIA_MAX_FILES) return list;
      return [...list, { id: f.id, name: f.title || f.file_name }];
    });
  }

  async function send(raw, filesOverride) {
    const text = String(raw ?? '').trim();
    if (!text || sendingRef.current || text.length > MIA_MAX_MESSAGE) return;
    sendingRef.current = true;
    const req = ++requestRef.current;
    const convAtSend = activeId;
    const files = filesOverride ?? attached;
    setSending(true);
    setPending({ text, files });
    setInput('');
    setAttached([]);
    setPickerOpen(false);

    const { data, error } = await sendMiaMessage({
      workspaceId: workspace.id,
      conversationId: convAtSend,
      message: text,
      lang,
      fileIds: files.map((f) => f.id),
    });

    if (req !== requestRef.current) {
      // The user moved to another conversation meanwhile; the answer is saved, just refresh the list.
      loadConversations();
      return;
    }
    sendingRef.current = false;
    setSending(false);

    if (error) {
      setPending({ text, files, error });
      if (error.code === 'conversation_not_found') loadConversations();
      return;
    }

    const conv = data.conversation;
    setConversations((list) => [conv, ...list.filter((c) => c.id !== conv.id)]);
    setMessages((list) => [...list, ...data.messages]);
    setPending(null);
    loadContext();
    if (!convAtSend) {
      skipLoadRef.current = conv.id;
      setActiveId(conv.id);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    const { error } = await deleteConversation(deleteTarget.id);
    setDeleting(false);
    if (!error) {
      setConversations((list) => list.filter((c) => c.id !== deleteTarget.id));
      if (activeId === deleteTarget.id) openConversation(null);
    }
    setDeleteTarget(null);
  }

  const active = conversations.find((c) => c.id === activeId) || null;
  const allMode = workspace.id === MIA_ALL_SPACES;
  // Space-specific wording has an ".all" twin for "All spaces" mode.
  const ts = (key, vars) => t(allMode ? `${key}.all` : key, vars);
  const seesText = context
    ? allMode
      ? t('mia.sees.all', { spaces: context.stats.spaces ?? 0, tasks: context.stats.tasks, overdue: context.stats.overdueTasks, files: context.stats.files })
      : t('mia.sees', { tasks: context.stats.tasks, overdue: context.stats.overdueTasks, files: context.stats.files })
    : '';
  const prompts = suggestedPrompts(workspace.type, lang);
  const showEmpty = !activeId && !pending;
  const tooLong = input.length > MIA_MAX_MESSAGE;
  const unavailable = status === 'setup';

  const history = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2 lg:px-4">
        <p className="text-xs font-bold uppercase tracking-wide text-ink-400">{t('mia.history')}</p>
        <button
          type="button"
          onClick={() => setHistoryOpen(false)}
          className="rounded-lg p-1 text-ink-400 hover:bg-ink-100 lg:hidden dark:hover:bg-ink-800"
          aria-label={t('mia.cancel')}
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="px-3 pb-2">
        <Button size="sm" variant="secondary" icon={MessageSquarePlus} className="w-full" onClick={() => openConversation(null)}>
          {t('mia.newChat')}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {convLoading ? (
          <div className="flex justify-center py-6"><Spinner className="size-5 text-brand-500" /></div>
        ) : convError ? (
          <div className="px-2 py-4 text-center text-xs text-ink-500">
            {t('mia.loadError')}
            <button type="button" onClick={loadConversations} className="mt-2 block w-full font-semibold text-brand-600 dark:text-brand-300">
              {t('mia.retry')}
            </button>
          </div>
        ) : conversations.length === 0 ? (
          <p className="px-2 py-4 text-center text-xs text-ink-400">{t('mia.history.empty')}</p>
        ) : (
          <ul className="space-y-0.5">
            {conversations.map((c) => (
              <li key={c.id} className="group relative">
                <button
                  type="button"
                  onClick={() => openConversation(c.id)}
                  className={cn(
                    'w-full rounded-xl px-3 py-2 pe-9 text-start transition',
                    c.id === activeId
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200'
                      : 'text-ink-700 hover:bg-ink-100 dark:text-ink-200 dark:hover:bg-ink-800',
                  )}
                >
                  <span dir="auto" className="block truncate text-sm font-medium">{c.title}</span>
                  <span className="block text-[11px] text-ink-400">{relTime(c.last_message_at, lang)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(c)}
                  className="absolute end-1.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-ink-400 transition hover:bg-rose-50 hover:text-rose-600 focus:opacity-100 lg:opacity-0 lg:group-hover:opacity-100 dark:hover:bg-rose-500/15"
                  aria-label={t('mia.delete')}
                  title={t('mia.delete')}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );

  return (
    <div>
    {/* One calm card: conversations on the side, the chat in the middle. */}
    <div
      className={cn(
        'relative flex min-h-[26rem] overflow-hidden rounded-2xl border border-ink-200 bg-white lg:min-h-[30rem] dark:border-ink-800 dark:bg-ink-900',
        // A page header (or the space header and tabs) sits above the chat, so it is shorter.
        belowHeader ? 'h-[calc(100dvh-20rem)] lg:h-[calc(100dvh-14.5rem)]' : 'h-[calc(100dvh-12rem)] lg:h-[calc(100dvh-7.5rem)]',
      )}
    >
      {historyOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label={t('mia.history')}>
          <div className="absolute inset-0 bg-ink-950/50" onClick={() => setHistoryOpen(false)} />
          <div className="absolute inset-y-0 start-0 w-72 max-w-[85vw] bg-white shadow-2xl dark:bg-ink-900">{history}</div>
        </div>
      )}

      {/* Conversations */}
      <aside className="hidden w-64 shrink-0 border-e border-ink-200 bg-ink-50/60 lg:block dark:border-ink-800 dark:bg-ink-950/40">
        {history}
      </aside>

      {/* Chat */}
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center gap-2 border-b border-ink-200 px-3 py-2.5 sm:px-4 dark:border-ink-800">
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="rounded-xl p-2 text-ink-500 hover:bg-ink-100 lg:hidden dark:hover:bg-ink-800"
            aria-label={t('mia.history')}
            title={t('mia.history')}
          >
            <History className="size-4" />
          </button>
          <MiaAvatar size="sm" />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
              MIA
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-500 dark:text-ink-400" title={t(`mia.status.${status}`)}>
                <span className={cn('size-1.5 rounded-full', STATUS_DOT[status])} />
                <span className="hidden sm:inline">{t(`mia.status.${status}`)}</span>
              </span>
            </p>
            {active && (
              <p dir="auto" className="truncate text-xs text-ink-500 dark:text-ink-400">{active.title}</p>
            )}
          </div>
          {context && (
            <button
              type="button"
              onClick={() => setContextOpen(true)}
              className="hidden items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-medium text-ink-500 hover:bg-ink-100 hover:text-ink-800 sm:inline-flex dark:hover:bg-ink-800 dark:hover:text-ink-100"
              title={seesText}
            >
              <Eye className="size-4" />
              <span className="hidden xl:inline">{t('mia.sees.details')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openConversation(null)}
            className="rounded-xl p-2 text-ink-500 hover:bg-ink-100 lg:hidden dark:hover:bg-ink-800"
            aria-label={t('mia.newChat')}
            title={t('mia.newChat')}
          >
            <MessageSquarePlus className="size-4" />
          </button>
          {active && (
            <button
              type="button"
              onClick={() => setDeleteTarget(active)}
              className="rounded-xl p-2 text-ink-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15"
              aria-label={t('mia.delete')}
              title={t('mia.delete')}
            >
              <Trash2 className="size-4" />
            </button>
          )}
        </header>

        {/* Messages */}
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-6" aria-live="polite">
          <div className="mx-auto max-w-3xl space-y-4">
          {showEmpty ? (
            <div className="mx-auto flex max-w-2xl flex-col items-center pt-4 text-center sm:pt-10">
              <MiaAvatar />
              <h2 className="mt-4 text-xl font-bold text-ink-900 dark:text-white">{t('mia.empty.title')}</h2>
              <p className="mt-1.5 max-w-md text-sm text-ink-500 dark:text-ink-400">
                {ts('mia.empty.body', { space: workspace.name })}
              </p>
              <div className="mt-6 grid w-full gap-2 sm:grid-cols-2">
                {prompts.map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={sending || unavailable}
                    onClick={() => send(p)}
                    className="rounded-2xl border border-ink-200/80 bg-white px-3.5 py-2.5 text-start text-sm text-ink-700 transition hover:border-brand-300 hover:text-brand-700 disabled:opacity-50 dark:border-ink-800 dark:bg-ink-900 dark:text-ink-200 dark:hover:border-brand-500/50 dark:hover:text-brand-200"
                  >
                    {p}
                  </button>
                ))}
              </div>
              <div className="mt-8 w-full">
                <MiaForYou inline onAsk={(text) => send(text)} disabled={sending || unavailable} />
              </div>
            </div>
          ) : msgLoading ? (
            <div className="flex justify-center py-10"><Spinner className="size-6 text-brand-500" /></div>
          ) : (
            messages.map((m) => (
              <Bubble key={m.id} role={m.role}>
                {m.role === 'assistant' ? (
                  <>
                    <MiaMarkdown text={m.content} copyLabel={t('mia.copy')} copiedLabel={t('mia.copied')} />
                    <div className="mt-1 flex justify-end">
                      <CopyButton text={m.content} t={t} />
                    </div>
                  </>
                ) : (
                  <div className="space-y-2">
                    <AttachmentChips files={m.attachments} mine />
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">{m.content}</p>
                  </div>
                )}
              </Bubble>
            ))
          )}

          {pending && !msgLoading && (
            <Bubble role="user" failed={Boolean(pending.error)}>
              <div className="space-y-2">
                <AttachmentChips files={pending.files} mine />
                <p className="whitespace-pre-wrap text-sm leading-relaxed">{pending.text}</p>
              </div>
            </Bubble>
          )}
          {sending && (
            <div className="flex items-center gap-2.5">
              <MiaAvatar size="sm" />
              <span className="inline-flex items-center gap-2 rounded-2xl rounded-es-md border border-ink-200/80 bg-white px-4 py-2.5 text-sm text-ink-500 dark:border-ink-800 dark:bg-ink-900 dark:text-ink-400">
                <span className="flex gap-1" aria-hidden="true">
                  <span className="size-1.5 animate-bounce rounded-full bg-brand-400 [animation-delay:-0.3s]" />
                  <span className="size-1.5 animate-bounce rounded-full bg-brand-400 [animation-delay:-0.15s]" />
                  <span className="size-1.5 animate-bounce rounded-full bg-brand-400" />
                </span>
                {t('mia.thinking')}
              </span>
            </div>
          )}
          {pending?.error && (
            <div className="mx-auto flex max-w-md items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <p>{errorText(t, pending.error)}</p>
                {!['quota_exhausted', 'daily_limit', 'not_configured', 'space_not_found'].includes(pending.error.code) && (
                  <button
                    type="button"
                    onClick={() => send(pending.text, pending.files || [])}
                    className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-amber-800 underline underline-offset-2 dark:text-amber-200"
                  >
                    <RefreshCw className="size-3" /> {t('mia.retry')}
                  </button>
                )}
              </div>
            </div>
          )}
          </div>
        </div>

        {/* Composer */}
        <form
          className="mx-auto w-full max-w-3xl shrink-0 px-4 pt-2 pb-3"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          {unavailable && (
            <p className="mb-2 flex items-center gap-1.5 text-xs text-ink-500">
              <AlertTriangle className="size-3.5 text-amber-500" /> {t('mia.err.not_configured')}
            </p>
          )}
          {pickerOpen && (
            <div className="mb-2 overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-lift dark:border-ink-700 dark:bg-ink-900">
              <div className="flex items-center justify-between gap-2 border-b border-ink-100 px-3 py-2 dark:border-ink-800">
                <p className="text-xs font-bold text-ink-800 dark:text-ink-100">{ts('mia.attach.title')}</p>
                <span className="text-[11px] text-ink-400">{t('mia.attach.max', { n: MIA_MAX_FILES })}</span>
              </div>
              <div className="max-h-52 overflow-y-auto p-1">
                {spaceFiles === null ? (
                  <div className="flex justify-center py-4"><Spinner className="size-5 text-brand-500" /></div>
                ) : spaceFiles.length === 0 ? (
                  <p className="px-3 py-4 text-center text-xs text-ink-400">{ts('mia.attach.empty')}</p>
                ) : (
                  spaceFiles.map((f) => {
                    const ok = miaCanReadFile(f);
                    const on = attached.some((a) => a.id === f.id);
                    const full = !on && attached.length >= MIA_MAX_FILES;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        disabled={!ok || full}
                        onClick={() => toggleFile(f)}
                        className={cn(
                          'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-start transition disabled:cursor-not-allowed disabled:opacity-50',
                          on ? 'bg-brand-50 dark:bg-brand-500/15' : 'hover:bg-ink-50 dark:hover:bg-ink-800',
                        )}
                      >
                        <span
                          className={cn(
                            'grid size-4 shrink-0 place-items-center rounded border',
                            on ? 'border-brand-500 bg-brand-500 text-white' : 'border-ink-300 dark:border-ink-600',
                          )}
                        >
                          {on && <Check className="size-3" />}
                        </span>
                        <FileText className="size-4 shrink-0 text-ink-400" />
                        <span className="min-w-0 flex-1">
                          <span dir="auto" className="block truncate text-sm text-ink-800 dark:text-ink-100">
                            {f.title || f.file_name}
                          </span>
                          <span className="block truncate text-[11px] text-ink-400" dir="ltr">
                            {ok
                              ? `${f.file_name} · ${(Number(f.file_size || 0) / 1024 / 1024).toFixed(1)} MB`
                              : t('mia.attach.unsupported')}
                          </span>
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
              <p className="flex items-start gap-1.5 border-t border-ink-100 px-3 py-2 text-[11px] text-ink-500 dark:border-ink-800 dark:text-ink-400">
                <Lock className="mt-0.5 size-3 shrink-0" /> {t('mia.attach.note')}
              </p>
            </div>
          )}
          {attached.length > 0 && (
            <div className="mb-2">
              <AttachmentChips
                files={attached}
                removeLabel={t('mia.attach.remove')}
                onRemove={(id) => setAttached((list) => list.filter((a) => a.id !== id))}
              />
            </div>
          )}
          <div className="flex items-end gap-2 rounded-xl border border-ink-200 bg-white px-3 py-2 focus-within:border-brand-400 focus-within:ring-2 focus-within:ring-brand-500/15 dark:border-ink-700 dark:bg-ink-950/60">
            <button
              type="button"
              onClick={openPicker}
              disabled={unavailable}
              aria-expanded={pickerOpen}
              className={cn(
                'relative grid size-9 shrink-0 place-items-center rounded-xl text-ink-500 transition hover:bg-ink-100 hover:text-ink-800 disabled:opacity-50 dark:hover:bg-ink-800 dark:hover:text-ink-100',
                pickerOpen && 'bg-ink-100 text-ink-800 dark:bg-ink-800 dark:text-ink-100',
              )}
              aria-label={t('mia.attach')}
              title={t('mia.attach')}
            >
              <Paperclip className="size-4" />
              {attached.length > 0 && (
                <span className="absolute -end-0.5 -top-0.5 grid size-4 place-items-center rounded-full bg-brand-600 text-[9px] font-bold text-white">
                  {attached.length}
                </span>
              )}
            </button>
            <textarea
              ref={inputRef}
              rows={1}
              dir="auto"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(input);
                }
              }}
              placeholder={t('mia.placeholder')}
              aria-label={t('mia.placeholder')}
              disabled={unavailable}
              className="max-h-[200px] min-h-[1.5rem] flex-1 resize-none bg-transparent py-1 text-sm text-ink-900 outline-none placeholder:text-ink-400 disabled:opacity-60 dark:text-white"
            />
            <button
              type="submit"
              disabled={!input.trim() || sending || tooLong || unavailable}
              className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-600 text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-ink-200 disabled:text-ink-400 dark:disabled:bg-ink-800"
              aria-label={t('mia.send')}
              title={t('mia.send')}
            >
              {sending ? <Spinner className="size-4" /> : <ArrowUp className="size-4" />}
            </button>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 px-1 text-[11px] text-ink-400">
            <span className="inline-flex items-center gap-1">
              <Lock className="size-3" /> {ts('mia.readonly')}
            </span>
            {input.length > MIA_MAX_MESSAGE * 0.8 ? (
              <span className={cn(tooLong && 'font-semibold text-rose-500')}>
                {t('mia.tooLong', { n: input.length, max: MIA_MAX_MESSAGE })}
              </span>
            ) : (
              <span className="hidden sm:inline">{t('mia.hint')}</span>
            )}
          </div>
        </form>
      </section>
    </div>

      <Modal
        open={contextOpen}
        onClose={() => setContextOpen(false)}
        title={ts('mia.sees.title')}
        size="lg"
        footer={<Button variant="secondary" onClick={() => setContextOpen(false)}>{t('mia.close')}</Button>}
      >
        <p className="mb-3 flex items-start gap-1.5 text-xs text-ink-500 dark:text-ink-400">
          <Lock className="mt-0.5 size-3.5 shrink-0" /> {ts('mia.sees.note')}
        </p>
        <pre dir="auto" className="max-h-[55vh] overflow-auto whitespace-pre-wrap rounded-2xl bg-ink-50 p-4 font-mono text-[12px] leading-relaxed text-ink-700 dark:bg-ink-950 dark:text-ink-200">
          {context?.text}
        </pre>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title={t('mia.delete.title')}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              {t('mia.cancel')}
            </Button>
            <Button variant="danger" icon={Trash2} loading={deleting} onClick={confirmDelete}>
              {t('mia.delete.confirm')}
            </Button>
          </>
        }
      >
        <p dir="auto" className="text-sm text-ink-600 dark:text-ink-300">
          {t('mia.delete.body', { title: deleteTarget?.title || '' })}
        </p>
      </Modal>
    </div>
  );
}
