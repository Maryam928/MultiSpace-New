import { useEffect, useMemo, useState } from 'react';
import Skeleton from '../components/ui/Skeleton';
import { CalendarClock, FileText, Save, Trash2, CheckCircle2, AlertTriangle, Clock, Plus, Pin, PinOff, Pencil, StickyNote, Smile } from 'lucide-react';
import Card, { CardHeader } from '../components/ui/Card';
import Alert from '../components/ui/Alert';
import Button from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import Spinner from '../components/ui/Spinner';
import Modal from '../components/ui/Modal';
import SearchInput from '../components/ui/SearchInput';
import { Field, Input } from '../components/ui/FormControls';
import SmartPlanner from '../features/scheduler/components/SmartPlanner';
import TaskList from '../features/tasks/components/TaskList';
import TaskDetailsModal from '../features/tasks/components/TaskDetailsModal';
import TaskModal from '../features/tasks/components/TaskModal';
import DeleteTaskModal from '../features/tasks/components/DeleteTaskModal';
import { useLiveTasks } from '../features/tasks/useLiveTasks';
import { useSpaceScope } from '../features/workspaces/useSpaceScope';
import { getSpaceNotes, createSpaceNote, updateSpaceNote, deleteSpaceNote } from '../services/spaceNotes.service';
import { useAuth } from '../contexts/AuthContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { useToast } from '../contexts/ToastContext';
import { useT } from '../contexts/LanguageContext';
import { isSpaceSuspendedError } from '../services/spacePreferences.service';
import { getTasksForWorkspace, updateTask, updateMyTaskAssignment, softDeleteTask, restoreTask, friendlyTaskError, taskErrorMessage } from '../services/tasks.service';
import { ensureHiddenLoaded, getHiddenIds } from '../services/hiddenItems.service';
import { hasAssignees, isTaskAssignee } from '../lib/taskAssignees';
import { formatRelative } from '../utils/format';
import { cn } from '../utils/cn';

/**
 * Space-scoped Smart Scheduling tab (/app/w/:workspaceId/scheduler)
 */
export function SpaceSchedulerPage() {
  const { workspace, workspaceId } = useSpaceScope();
  const { user } = useAuth();
  const { getSpace, refreshWorkspaces } = useWorkspaces();
  const { toast } = useToast();
  const { t } = useT();
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedTask, setSelectedTask] = useState(null);
  const [visibilityRevision, setVisibilityRevision] = useState(0);

  useEffect(() => {
    let active = true;
    if (!workspaceId || !user?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    ensureHiddenLoaded(user.id)
      .then(() => getTasksForWorkspace(workspaceId, user.id))
      .then((res) => {
        if (active) {
          const trashIds = getHiddenIds('task');
          setTasks((res.data || []).filter((t) => !trashIds.has(t.id)));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [workspaceId, user?.id, visibilityRevision]);

  useEffect(() => {
    const onSharedVisibilityChange = (event) => {
      const detail = event.detail || {};
      if (detail.workspaceId === workspaceId || detail.kind === 'space' && detail.id === workspaceId) {
        if (detail.kind === 'task' && detail.hidden) {
          setSelectedTask((current) => current?.id === detail.id ? null : current);
        }
        if (detail.kind === 'space' && detail.hidden) setSelectedTask(null);
        setVisibilityRevision((revision) => revision + 1);
      }
    };
    window.addEventListener('ms:shared-visibility-changed', onSharedVisibilityChange);
    return () => window.removeEventListener('ms:shared-visibility-changed', onSharedVisibilityChange);
  }, [workspaceId]);

  useLiveTasks({ workspaceId, setTasks, setSelected: setSelectedTask });

  const isReadOnly = workspace?.my_role === 'viewer' || workspace?.is_readonly;
  const canManageTask = (task) => {
    if (!task || isReadOnly) return false;
    const assignedToUser = isTaskAssignee(task, user?.id);
    if (workspace?.my_role === 'owner') return true;
    return workspace?.my_role === 'editor' && assignedToUser;
  };
  const canChangeTaskProgress = (task) => !isReadOnly && isTaskAssignee(task, user?.id);

  const handleToggleDone = async (task) => {
    if (!task || !user?.id || !canChangeTaskProgress(task)) return;
    const nextStatus = task.status === 'done' ? 'todo' : 'done';
    const updateOwnAssignment = hasAssignees(task);
    const { data: updated, error } = updateOwnAssignment
      ? await updateMyTaskAssignment(task.id, { status: nextStatus })
      : await updateTask(task.id, user.id, { status: nextStatus });
    if (error) {
      toast({ title: t('ui.failed_to_update_task'), description: error.message, type: 'error' });
      return;
    }
    setTasks((prev) => prev.map((item) => (item.id === task.id ? updated : item)));
    setSelectedTask(null);
    refreshWorkspaces(true);
    toast({ title: t(nextStatus === 'done' ? 'tasks.toast.completed' : 'tasks.toast.reopened'), type: 'success' });
  };

  if (loading) {
    return (
      <Skeleton variant="list" rows={5} />
    );
  }

  return (
    <>
      <div className="space-y-6">
        <SmartPlanner
          tasks={tasks}
          onTasksChange={setTasks}
          scoped
          workspaceId={workspaceId}
          workspaceName={workspace?.name || ''}
          workspaceOwnerId={workspace?.user_id || null}
          readOnly={isReadOnly}
          onSelectTask={setSelectedTask}
        />
      </div>
      <TaskDetailsModal
        task={selectedTask}
        onClose={() => setSelectedTask(null)}
        onTaskUpdated={(u) => { setTasks((prev) => prev.map((x) => (x.id === u.id ? u : x))); setSelectedTask(u); refreshWorkspaces(true); }}
        onMarkDone={canChangeTaskProgress(selectedTask) ? () => handleToggleDone(selectedTask) : undefined}
      />
    </>
  );
}

/* ── Multi-Note Helpers ──────────────────────────────────── */
const NOTE_COLORS = {
  lavender: { dot: '#8b5cf6', card: 'border-violet-300 bg-violet-100 dark:border-violet-400/40 dark:bg-violet-950/70' },
  sky:      { dot: '#0ea5e9', card: 'border-sky-300 bg-sky-100 dark:border-sky-400/40 dark:bg-sky-950/70' },
  mint:     { dot: '#10b981', card: 'border-emerald-300 bg-emerald-100 dark:border-emerald-400/40 dark:bg-emerald-950/70' },
  peach:    { dot: '#f97316', card: 'border-orange-300 bg-orange-100 dark:border-orange-400/40 dark:bg-orange-950/70' },
  rose:     { dot: '#ec4899', card: 'border-pink-300 bg-pink-100 dark:border-pink-400/40 dark:bg-pink-950/70' },
  sunshine: { dot: '#eab308', card: 'border-amber-300 bg-amber-100 dark:border-amber-400/40 dark:bg-amber-950/70' },
  ocean:    { dot: '#3b82f6', card: 'border-blue-300 bg-blue-100 dark:border-blue-400/40 dark:bg-blue-950/70' },
  neutral:  { dot: '#64748b', card: 'border-slate-300 bg-slate-100 dark:border-slate-700 dark:bg-slate-800' },
  ruby:     { dot: '#e11d48', card: 'border-red-300 bg-red-100 dark:border-red-400/40 dark:bg-red-950/70' },
  lime:     { dot: '#84cc16', card: 'border-lime-300 bg-lime-100 dark:border-lime-400/40 dark:bg-lime-950/70' },
  teal:     { dot: '#14b8a6', card: 'border-teal-300 bg-teal-100 dark:border-teal-400/40 dark:bg-teal-950/70' },
  cyan:     { dot: '#06b6d4', card: 'border-cyan-300 bg-cyan-100 dark:border-cyan-400/40 dark:bg-cyan-950/70' },
  indigo:   { dot: '#6366f1', card: 'border-indigo-300 bg-indigo-100 dark:border-indigo-400/40 dark:bg-indigo-950/70' },
  fuchsia:  { dot: '#d946ef', card: 'border-fuchsia-300 bg-fuchsia-100 dark:border-fuchsia-400/40 dark:bg-fuchsia-950/70' },
};

const NOTE_EMOJIS = [
  '✨', '⭐', '❤️', '✅', '📌', '📚', '📝', '💡', '🎯', '📅', '🔥', '🌱', '💻', '☕', '🚀', '🎨', '🎵', '🌈', '💬', '🔖', '🤔', '👏', '🥳', '⚡', '🧠', '🌻',
  '😊', '😎', '🤩', '🥰', '🫶', '💜', '💙', '💚', '🧡', '💛', '💖', '🌸', '🌼', '🌷', '🌿', '🍀', '🌙', '☀️', '🌟', '🎉', '🎁', '🏆', '📖', '✏️', '🖊️',
  '📎', '📂', '🗂️', '📊', '📈', '🧩', '🔍', '⏰', '⏳', '🛠️', '🧪', '🎓', '🧘', '🏃', '🍵', '🍓', '🐱', '🐶', '🦋', '🐝', '🪴', '💌', '💭', '🪄', '🧭', '🎧',
];

/**
 * Space-scoped Multi-Notes (/app/w/:workspaceId/notes)
 * Supports creating, editing, pinning, color-coding, searching, and deleting multiple notes per space.
 */
export function SpaceNotesPage() {
  const { workspace, workspaceId } = useSpaceScope();
  const { user } = useAuth();
  const { toast } = useToast();
  const { lang, t } = useT();
  const isAr = lang === 'ar';

  const [notes, setNotes] = useState([]);
  const [loadingNotes, setLoadingNotes] = useState(true);
  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingNote, setEditingNote] = useState(null);

  // Modal form fields
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [emoji, setEmoji] = useState('');
  const [color, setColor] = useState('lavender');
  const [pinned, setPinned] = useState(false);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  // Somebody else changed this note after it was opened; the next save replaces their text.
  const [overwriteNote, setOverwriteNote] = useState(false);

  const isReadOnly = workspace?.my_role === 'viewer' || workspace?.is_readonly;

  useEffect(() => {
    let active = true;
    if (!workspaceId || !user?.id) return undefined;
    setLoadingNotes(true);
    getSpaceNotes(workspaceId, user.id, { canWrite: !isReadOnly }).then(({ data, error }) => {
      if (!active) return;
      setNotes(data || []);
      setLoadingNotes(false);
      if (error) toast({ type: 'error', title: isAr ? 'تعذر تحميل ملاحظات المساحة المشتركة' : 'Could not load shared Space notes', description: error.message || (isAr ? 'يُرجى التأكد من تطبيق تحديث مشاركة الملاحظات.' : 'Make sure the shared-notes migration has been applied.') });
    });
    return () => { active = false; };
  }, [workspaceId, user?.id, isReadOnly, toast, isAr]);

  const openCreate = () => {
    setEditingNote(null);
    setOverwriteNote(false);
    setTitle('');
    setContent('');
    setEmoji('');
    setColor('lavender');
    setPinned(false);
    setEmojiPickerOpen(false);
    setModalOpen(true);
  };

  const openEdit = (note) => {
    setEditingNote(note);
    setOverwriteNote(false);
    setTitle(note.title || '');
    setContent(note.content || '');
    setEmoji(note.emoji || '');
    setColor(note.color || 'lavender');
    setPinned(Boolean(note.pinned));
    setEmojiPickerOpen(false);
    setModalOpen(true);
  };

  const selectNoteEmoji = (nextEmoji) => {
    setEmoji(nextEmoji);
    setEmojiPickerOpen(false);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const cleanTitle = title.trim() || (isAr ? 'ملاحظة بدون عنوان' : 'Untitled Note');
    const cleanContent = content.trim();
    if (!cleanTitle && !cleanContent) return;

    const nowIso = new Date().toISOString();
    if (editingNote) {
      const changes = { title: cleanTitle, content: cleanContent, color, pinned, updated_at: nowIso };
      if (emoji || editingNote.emoji) changes.emoji = emoji || null;
      const result = await updateSpaceNote(editingNote.id, changes, workspaceId, user?.id, { base: overwriteNote ? null : editingNote.updated_at });
      if (result.error?.code === 'note_conflict') {
        setOverwriteNote(true);
        return;
      }
      if (result.error) {
        toast({ type: 'error', title: isAr ? 'تعذر تحديث الملاحظة' : 'Could not update note', description: isSpaceSuspendedError(result.error) ? t('spacePrefs.frozenError') : (result.error.message || (isAr ? 'يُرجى التحقق من الاتصال وصلاحيات المساحة.' : 'Check your connection and Space permissions.')) });
        return;
      }
      setNotes((current) => current.map((n) => n.id === editingNote.id ? { ...n, ...changes, ...result.data, emoji: result.data?.emoji || '' } : n));
      toast({ type: 'success', title: isAr ? 'تم تحديث الملاحظة' : 'Note updated' });
    } else {
      const result = await createSpaceNote(workspaceId, user?.id, { title: cleanTitle, content: cleanContent, ...(emoji ? { emoji } : {}), color, pinned, created_at: nowIso, updated_at: nowIso });
      if (result.error) {
        toast({ type: 'error', title: isAr ? 'تعذر حفظ الملاحظة' : 'Could not save note', description: isSpaceSuspendedError(result.error) ? t('spacePrefs.frozenError') : (result.error.message || (isAr ? 'يُرجى التحقق من الاتصال وصلاحيات المساحة.' : 'Check your connection and Space permissions.')) });
        return;
      }
      setNotes((current) => [result.data, ...current]);
      toast({ type: 'success', title: isAr ? 'تمت إضافة الملاحظة' : 'Note added' });
    }
    setModalOpen(false);
  };

  const togglePin = async (noteId) => {
    const note = notes.find((n) => n.id === noteId);
    if (!note) return;
    const changes = { pinned: !note.pinned, updated_at: new Date().toISOString() };
    const result = await updateSpaceNote(noteId, changes, workspaceId, user?.id);
    if (result.error) {
      toast({ type: 'error', title: isAr ? 'تعذر تحديث التثبيت' : 'Could not update pin', description: isSpaceSuspendedError(result.error) ? t('spacePrefs.frozenError') : undefined });
      return;
    }
    // Pinning changes nothing else here: if somebody edited the text meanwhile, show their text.
    setNotes((current) => current.map((n) => n.id === noteId ? { ...n, ...changes, ...result.data, emoji: result.data?.emoji || '' } : n));
  };

  const deleteNote = async (noteId) => {
    const result = await deleteSpaceNote(noteId, workspaceId, user?.id);
    if (result.error) {
      toast({ type: 'error', title: isAr ? 'تعذر حذف الملاحظة' : 'Could not delete note', description: isSpaceSuspendedError(result.error) ? t('spacePrefs.frozenError') : undefined });
      return;
    }
    setNotes((current) => current.filter((n) => n.id !== noteId));
    toast({ type: 'success', title: isAr ? 'تم حذف الملاحظة' : 'Note deleted' });
  };

  const visibleNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...notes]
      .filter((n) => !q || `${n.title} ${n.content}`.toLowerCase().includes(q))
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || new Date(b.updated_at) - new Date(a.updated_at));
  }, [notes, query]);

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink-900 dark:text-white">
            {workspace?.name} · {t('tab.notes')}
          </h2>
          <p className="text-xs text-ink-500 dark:text-ink-400">
            {isAr
              ? `${notes.length} ملاحظات في هذه المساحة`
              : `${notes.length} note${notes.length === 1 ? '' : 's'} in this space`}
          </p>
        </div>
        {!isReadOnly && (
          <Button icon={Plus} onClick={openCreate}>
            {isAr ? 'ملاحظة جديدة' : 'New Note'}
          </Button>
        )}
      </div>

      {notes.length > 0 && (
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={isAr ? 'البحث في الملاحظات…' : 'Search notes…'}
          className="max-w-sm"
        />
      )}

      {loadingNotes ? <div className="flex min-h-32 items-center justify-center"><Spinner className="size-5 text-brand-500" /></div> : visibleNotes.length === 0 ? (
        <EmptyState
          icon={StickyNote}
          title={notes.length === 0 ? (isAr ? 'لا توجد ملاحظات بعد' : 'No notes yet') : (isAr ? 'لا توجد نتائج' : 'No matching notes')}
          description={
            notes.length === 0
              ? (isAr ? 'إضافة أكثر من ملاحظة منظمة بالألوان والتثبيت داخل هذه المساحة.' : 'Create multiple color-coded notes and pin important ideas in this space.')
              : (isAr ? 'ممكن البحث بكلمة أخرى.' : 'Try a different search term.')
          }
          action={
            notes.length === 0 && !isReadOnly && (
              <Button icon={Plus} onClick={openCreate}>
                {isAr ? 'إضافة أول ملاحظة' : 'Add your first note'}
              </Button>
            )
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleNotes.map((note) => {
            const theme = NOTE_COLORS[note.color] || NOTE_COLORS.lavender;
            return (
              <div
                key={note.id}
                className={cn(
                  'group flex flex-col justify-between rounded-2xl border p-4 transition hover:-translate-y-0.5 hover:shadow-soft sm:p-5',
                  theme.card,
                )}
              >
                <div>
                  <div className="mb-3 flex items-start gap-3">
                    <div className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/70 bg-white/70 text-2xl shadow-sm dark:border-white/10 dark:bg-ink-900/50">
                      {note.emoji || <StickyNote className="size-5 text-ink-400" />}
                    </div>
                    <div className="flex min-w-0 flex-1 items-start justify-between gap-2 pt-1">
                      <h3 className="line-clamp-2 text-base font-bold text-ink-900 dark:text-white">
                        {note.title}
                      </h3>
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => togglePin(note.id)}
                          title={note.pinned ? (isAr ? 'إلغاء التثبيت' : 'Unpin') : (isAr ? 'تثبيت' : 'Pin note')}
                          className={cn(
                            'shrink-0 rounded-lg p-1.5 transition',
                            note.pinned
                              ? 'bg-brand-500/15 text-brand-600 dark:text-brand-300'
                              : 'text-ink-400 hover:bg-black/5 dark:hover:bg-white/10',
                          )}
                        >
                          {note.pinned ? <Pin className="size-4" /> : <PinOff className="size-4" />}
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="line-clamp-5 whitespace-pre-wrap text-sm leading-relaxed text-ink-600 dark:text-ink-300">
                    {note.content || (isAr ? 'لا يوجد محتوى' : 'No content')}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-black/5 pt-3 dark:border-white/10">
                  <span className="text-[11px] text-ink-400">{formatRelative(note.updated_at)}</span>
                  {!isReadOnly && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(note)}
                        aria-label={t('common.edit')}
                        className="rounded-lg p-1.5 text-ink-500 transition hover:bg-black/5 hover:text-brand-600 dark:hover:bg-white/10"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteNote(note.id)}
                        aria-label={t('common.delete')}
                        className="rounded-lg p-1.5 text-ink-500 transition hover:bg-rose-500/10 hover:text-rose-600"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Note Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingNote ? (isAr ? 'تعديل الملاحظة' : 'Edit Note') : (isAr ? 'ملاحظة جديدة' : 'New Note')}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button icon={Save} onClick={handleSave}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form onSubmit={handleSave} className="space-y-4">
          {overwriteNote && (
            <Alert
              tone="error"
              title={isAr
                ? 'حد تاني عدّل الملاحظة بعد ما اتفتحت. مفيش حاجة اتمسحت. الحفظ مرة تانية هيستبدل النص بتاعه.'
                : 'Someone else changed this note after it was opened. Nothing was overwritten. Saving again replaces their text.'}
            />
          )}
          <div className="relative flex items-center gap-3 rounded-2xl border border-ink-200 bg-ink-50/70 p-3 dark:border-ink-700 dark:bg-ink-850/70">
            <div className="grid size-12 shrink-0 place-items-center rounded-xl border border-white/80 bg-white text-2xl shadow-sm dark:border-ink-700 dark:bg-ink-900">
              {emoji || <Smile className="size-5 text-ink-400" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink-800 dark:text-ink-100">
                {isAr ? 'أيقونة النوتة' : 'Note icon'}
              </p>
              <p className="text-xs text-ink-500 dark:text-ink-400">
                {isAr ? 'هتظهر في مربع فوق النوتة' : 'Shown in a box above the note'}
              </p>
            </div>
            <button
              type="button"
              aria-label={isAr ? 'اختيار إيموجي' : 'Choose emoji'}
              aria-expanded={emojiPickerOpen}
              onClick={() => setEmojiPickerOpen((open) => !open)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-ink-200 bg-white px-2.5 py-2 text-xs font-semibold text-ink-600 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-300 dark:hover:bg-brand-500/10 dark:hover:text-brand-200"
            >
              <Smile className="size-4" />
              {emoji ? (isAr ? 'تغيير' : 'Change') : (isAr ? 'اختيار' : 'Choose')}
            </button>
            {emojiPickerOpen && (
              <div
                role="dialog"
                aria-label={isAr ? 'اختيار إيموجي للنوتة' : 'Choose a note emoji'}
                className="absolute end-0 top-full z-20 mt-2 w-64 max-w-[calc(100vw-3rem)] rounded-2xl border border-ink-200 bg-white p-3 shadow-xl dark:border-ink-700 dark:bg-ink-900"
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-[11px] font-medium text-ink-500 dark:text-ink-400">
                    {isAr ? 'اختيار أيقونة للنوتة' : 'Pick an icon for your note'}
                  </p>
                  {emoji && (
                    <button
                      type="button"
                      onClick={() => selectNoteEmoji('')}
                      className="text-[11px] font-semibold text-ink-500 hover:text-rose-600"
                    >
                      {isAr ? 'إزالة' : 'Remove'}
                    </button>
                  )}
                </div>
                <div className="grid max-h-56 grid-cols-6 gap-1 overflow-y-auto overscroll-contain">
                  {NOTE_EMOJIS.map((noteEmoji) => (
                    <button
                      key={noteEmoji}
                      type="button"
                      aria-label={`${noteEmoji} ${isAr ? 'إيموجي' : 'emoji'}`}
                      title={noteEmoji}
                      onClick={() => selectNoteEmoji(noteEmoji)}
                      className={cn(
                        'grid size-9 place-items-center rounded-lg text-xl transition hover:scale-110 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-500 dark:hover:bg-ink-800',
                        emoji === noteEmoji && 'bg-brand-50 ring-1 ring-brand-400 dark:bg-brand-500/15',
                      )}
                    >
                      {noteEmoji}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <Field label={isAr ? 'العنوان' : 'Title'} htmlFor="note-title">
            <Input
              id="note-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isAr ? 'عنوان الملاحظة…' : 'Note title…'}
              autoFocus
            />
          </Field>

          <Field label={isAr ? 'المحتوى' : 'Content'} htmlFor="note-content">
            <textarea
              id="note-content"
              rows={6}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={isAr ? 'مكان للأفكار والملاحظات…' : 'Write your ideas, study notes, or snippets here…'}
              className="w-full rounded-2xl border border-ink-200 bg-white p-3.5 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-400 focus:outline-none dark:border-ink-700 dark:bg-ink-850 dark:text-white"
            />
          </Field>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-ink-500">{isAr ? 'اللون:' : 'Color:'}</span>
              {Object.entries(NOTE_COLORS).map(([key, val]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setColor(key)}
                  aria-label={key}
                  className={cn(
                    'size-6 rounded-full transition',
                    color === key ? 'ring-2 ring-brand-500 ring-offset-2 dark:ring-offset-ink-900' : 'hover:scale-110',
                  )}
                  style={{ backgroundColor: val.dot }}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={() => setPinned((p) => !p)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition',
                pinned
                  ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200'
                  : 'border-ink-200 text-ink-600 dark:border-ink-700 dark:text-ink-300',
              )}
            >
              <Pin className="size-3.5" />
              {pinned ? (isAr ? 'مثبتة' : 'Pinned') : (isAr ? 'تثبيت' : 'Pin note')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

/**
 * Space-scoped Deadlines view (/app/w/:workspaceId/deadlines)
 */
export function SpaceDeadlinesPage() {
  const { workspace, workspaceId } = useSpaceScope();
  const { user } = useAuth();
  const { workspaces, refreshWorkspaces } = useWorkspaces();
  const { toast } = useToast();
  const { t } = useT();

  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [editingTask, setEditingTask] = useState(null);
  const [deletingTask, setDeletingTask] = useState(null);
  const [visibilityRevision, setVisibilityRevision] = useState(0);

  useEffect(() => {
    let active = true;
    if (!workspaceId || !user?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    ensureHiddenLoaded(user.id)
      .then(() => getTasksForWorkspace(workspaceId, user.id))
      .then((res) => {
        if (active) {
          const trashIds = getHiddenIds('task');
          setTasks((res.data || []).filter((t) => !trashIds.has(t.id)));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [workspaceId, user?.id, visibilityRevision]);

  useEffect(() => {
    const onSharedVisibilityChange = (event) => {
      const detail = event.detail || {};
      if (detail.workspaceId === workspaceId || detail.kind === 'space' && detail.id === workspaceId) {
        if (detail.kind === 'task' && detail.hidden) {
          setSelected((current) => current?.id === detail.id ? null : current);
          setEditingTask((current) => current?.id === detail.id ? null : current);
          setDeletingTask((current) => current?.id === detail.id ? null : current);
        }
        if (detail.kind === 'space' && detail.hidden) {
          setSelected(null);
          setEditingTask(null);
          setDeletingTask(null);
        }
        setVisibilityRevision((revision) => revision + 1);
      }
    };
    window.addEventListener('ms:shared-visibility-changed', onSharedVisibilityChange);
    return () => window.removeEventListener('ms:shared-visibility-changed', onSharedVisibilityChange);
  }, [workspaceId]);

  useLiveTasks({ workspaceId, setTasks, setSelected });

  const withDeadlines = tasks
    .filter((tk) => tk.deadline || tk.due_at)
    .sort((a, b) => new Date(a.deadline || a.due_at) - new Date(b.deadline || b.due_at));

  const now = new Date();
  const todayStr = now.toDateString();
  const overdue = withDeadlines.filter((tk) => tk.status !== 'done' && new Date(tk.deadline || tk.due_at) < now && new Date(tk.deadline || tk.due_at).toDateString() !== todayStr);
  const dueToday = withDeadlines.filter((tk) => tk.status !== 'done' && new Date(tk.deadline || tk.due_at).toDateString() === todayStr);
  const upcoming = withDeadlines.filter((tk) => tk.status !== 'done' && new Date(tk.deadline || tk.due_at) > now && new Date(tk.deadline || tk.due_at).toDateString() !== todayStr);

  const handleToggleDone = async (task) => {
    if (!task || !user?.id || isReadOnly) return;
    const nextStatus = task.status === 'done' ? 'todo' : 'done';
    const { data: updated, error } = await updateTask(task.id, user.id, { status: nextStatus });
    if (error) {
      toast({ title: t('ui.failed_to_update_task'), description: error.message, type: 'error' });
      return;
    }
    setTasks((prev) => prev.map((item) => (item.id === task.id ? updated : item)));
    setSelected(null);
    refreshWorkspaces(true);
    toast({ title: t(nextStatus === 'done' ? 'tasks.toast.completed' : 'tasks.toast.reopened'), type: 'success' });
  };

  const isReadOnly = workspace?.my_role === 'viewer' || Boolean(workspace?.is_readonly);

  const handleSaveTask = async (data, initialTask) => {
    if (!user?.id || !initialTask || isReadOnly) return { error: new Error(t('ui.task_editing_is_unavailable')) };
    const { data: updated, error } = await updateTask(initialTask.id, user.id, {
      title: data.title,
      description: data.description,
      status: data.status,
      priority: data.priority,
      estimatedMinutes: data.estimatedMinutes,
      originalEstimatedMinutes: (initialTask.focus_seconds || 0) === 0 ? data.estimatedMinutes : undefined,
      deadline: data.deadline,
      arrivalAt: data.arrivalAt,
      assigneeIds: data.assigneeIds,
      myAssignment: data.myAssignment,
      base: data.base,
      overwrite: data.overwrite,
    });
    if (error) {
      const friendly = friendlyTaskError(error);
      toast({ title: t('ui.could_not_update_task'), description: taskErrorMessage(friendly, t), type: 'error' });
      return { error: friendly, reported: true };
    }
    setTasks((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    refreshWorkspaces(true);
    toast({ title: t('ui.task_updated'), description: t('tasks.toast.updatedHint', { title: updated.title }), type: 'success' });
    return { data: updated, error: null };
  };

  const handleConfirmDelete = async (task) => {
    if (!user?.id || !task || isReadOnly) return { error: new Error(t('ui.task_deletion_is_unavailable')) };
    const { error, shared } = await softDeleteTask(task, user.id);
    if (error) {
      toast({ title: t('ui.failed_to_delete_task'), description: error.message, type: 'error' });
      return { error };
    }
    setTasks((prev) => prev.filter((item) => item.id !== task.id));
    refreshWorkspaces(true);
    toast({
      title: t('ui.task_moved_to_trash'),
      description: shared
        ? t('tasks.toast.trashedShared', { title: task.title })
        : t('tasks.toast.trashedPersonal', { title: task.title }),
      type: 'info',
      action: {
        label: t('ui.undo'),
        onClick: async () => {
          const { error: restoreError } = await restoreTask(task.id, user.id);
          if (restoreError) {
            toast({ title: t('ui.could_not_restore_task'), description: restoreError.message, type: 'error' });
            return;
          }
          setTasks((prev) => prev.some((item) => item.id === task.id) ? prev : [...prev, task]);
          refreshWorkspaces(true);
          toast({ title: t('ui.task_restored'), type: 'success' });
        },
      },
    });
    return { error: null };
  };

  if (loading) {
    return (
      <Skeleton variant="list" rows={5} />
    );
  }

  if (withDeadlines.length === 0) {
    return (
      <EmptyState
        icon={CalendarClock}
        title={t('ui.no_deadlines_scheduled')}
        description={t('ui.add_a_deadline_to_any_task_in_this_space_to_trac')}
      />
    );
  }

  return (
    <div className="space-y-6">
      {overdue.length > 0 && (
        <Card className="border-rose-200 dark:border-rose-500/30">
          <CardHeader title={t('tasks.overdue')} subtitle={`${overdue.length}`} icon={AlertTriangle} />
          <TaskList tasks={overdue} onSelect={setSelected} />
        </Card>
      )}
      {dueToday.length > 0 && (
        <Card>
          <CardHeader title={t('tasks.dueToday')} subtitle={`${dueToday.length}`} icon={Clock} />
          <TaskList tasks={dueToday} onSelect={setSelected} />
        </Card>
      )}
      {upcoming.length > 0 && (
        <Card>
          <CardHeader title={t('ui.upcoming')} subtitle={`${upcoming.length}`} icon={CalendarClock} />
          <TaskList tasks={upcoming} onSelect={setSelected} />
        </Card>
      )}
      {overdue.length === 0 && dueToday.length === 0 && upcoming.length === 0 && (
        <EmptyState
          icon={CheckCircle2}
          title={t('ui.all_deadlines_completed')}
          description={t('ui.every_task_with_a_deadline_in_this_space_is_mark')}
        />
      )}

      <TaskDetailsModal
        task={selected}
        onClose={() => setSelected(null)}
        onTaskUpdated={(u) => { setTasks((prev) => prev.map((x) => (x.id === u.id ? u : x))); setSelected(u); refreshWorkspaces(true); }}
        onMarkDone={!isReadOnly ? () => handleToggleDone(selected) : undefined}
        onEdit={!isReadOnly ? (task) => { setSelected(null); setEditingTask(task); } : undefined}
        onDelete={!isReadOnly ? () => { const task = selected; setSelected(null); setDeletingTask(task); } : undefined}
      />

      <TaskModal
        open={Boolean(editingTask)}
        initialTask={editingTask}
        workspaceId={workspaceId}
        workspaces={workspaces}
        onClose={() => setEditingTask(null)}
        onSave={handleSaveTask}
      />

      <DeleteTaskModal
        open={Boolean(deletingTask)}
        task={deletingTask}
        onClose={() => setDeletingTask(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
