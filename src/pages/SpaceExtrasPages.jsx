import { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  FileText,
  Save,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Plus,
  Pin,
  PinOff,
  Pencil,
  StickyNote,
} from 'lucide-react';
import Card, { CardHeader } from '../components/ui/Card';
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
import { useSpaceScope } from '../features/workspaces/useSpaceScope';
import { loadSpaceNotes, saveSpaceNotes } from '../services/spaceNotes.service';
import { useAuth } from '../contexts/AuthContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { useToast } from '../contexts/ToastContext';
import { useT } from '../contexts/LanguageContext';
import { getTasksForWorkspace, updateTask, softDeleteTask, restoreTask, friendlyTaskError } from '../services/tasks.service';
import { ensureHiddenLoaded, getHiddenIds } from '../services/hiddenItems.service';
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
  }, [workspaceId, user?.id]);

  const isReadOnly = workspace?.my_role === 'viewer' || workspace?.is_readonly;

  const handleToggleDone = async (task) => {
    if (!task || !user?.id || isReadOnly) return;
    const nextStatus = task.status === 'done' ? 'todo' : 'done';
    const { data: updated, error } = await updateTask(task.id, user.id, { status: nextStatus });
    if (error) {
      toast({ title: 'Failed to update task', description: error.message, type: 'error' });
      return;
    }
    setTasks((prev) => prev.map((item) => (item.id === task.id ? updated : item)));
    setSelectedTask(null);
    refreshWorkspaces(true);
    toast({ title: nextStatus === 'done' ? 'Task completed' : 'Task reopened', type: 'success' });
  };

  if (loading) {
    return (
      <div className="flex min-h-48 items-center justify-center rounded-2xl border border-ink-100 bg-white/50 p-8 dark:border-ink-800 dark:bg-ink-900/50">
        <Spinner className="size-6 text-brand-500" />
      </div>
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
          onSelectTask={setSelectedTask}
        />
      </div>
      <TaskDetailsModal
        task={selectedTask}
        onClose={() => setSelectedTask(null)}
        onTaskUpdated={(u) => { setTasks((prev) => prev.map((x) => (x.id === u.id ? u : x))); setSelectedTask(u); refreshWorkspaces(true); }}
        onMarkDone={!isReadOnly ? () => handleToggleDone(selectedTask) : undefined}
      />
    </>
  );
}

/* ── Multi-Note Helpers ──────────────────────────────────── */
const NOTE_COLORS = {
  lavender: { dot: '#8b5cf6', card: 'border-brand-200/80 bg-brand-50/40 dark:border-brand-500/30 dark:bg-brand-500/10' },
  sky:      { dot: '#3b8beb', card: 'border-sky-200/80 bg-sky-50/40 dark:border-sky-500/30 dark:bg-sky-500/10' },
  mint:     { dot: '#22ad80', card: 'border-mint-200/80 bg-mint-50/40 dark:border-mint-500/30 dark:bg-mint-500/10' },
  peach:    { dot: '#f26d3d', card: 'border-peach-200/80 bg-peach-50/40 dark:border-peach-500/30 dark:bg-peach-500/10' },
  neutral:  { dot: '#6f6f86', card: 'border-ink-200 bg-white dark:border-ink-800 dark:bg-ink-900' },
};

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

  const [notes, setNotes] = useState(() => loadSpaceNotes(workspaceId, user?.id));
  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingNote, setEditingNote] = useState(null);

  // Modal form fields
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [color, setColor] = useState('lavender');
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    setNotes(loadSpaceNotes(workspaceId, user?.id));
  }, [workspaceId, user?.id]);

  const openCreate = () => {
    setEditingNote(null);
    setTitle('');
    setContent('');
    setColor('lavender');
    setPinned(false);
    setModalOpen(true);
  };

  const openEdit = (note) => {
    setEditingNote(note);
    setTitle(note.title || '');
    setContent(note.content || '');
    setColor(note.color || 'lavender');
    setPinned(Boolean(note.pinned));
    setModalOpen(true);
  };

  const persist = (nextNotes) => {
    setNotes(nextNotes);
    saveSpaceNotes(workspaceId, user?.id, nextNotes);
  };

  const handleSave = (e) => {
    e.preventDefault();
    const cleanTitle = title.trim() || (isAr ? 'ملاحظة بدون عنوان' : 'Untitled Note');
    const cleanContent = content.trim();
    if (!cleanTitle && !cleanContent) return;

    const nowIso = new Date().toISOString();
    if (editingNote) {
      const next = notes.map((n) =>
        n.id === editingNote.id
          ? { ...n, title: cleanTitle, content: cleanContent, color, pinned, updated_at: nowIso }
          : n,
      );
      persist(next);
      toast({ type: 'success', title: isAr ? 'تم تحديث الملاحظة' : 'Note updated' });
    } else {
      const next = [
        {
          id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: cleanTitle,
          content: cleanContent,
          color,
          pinned,
          created_at: nowIso,
          updated_at: nowIso,
        },
        ...notes,
      ];
      persist(next);
      toast({ type: 'success', title: isAr ? 'تمت إضافة الملاحظة' : 'Note added' });
    }
    setModalOpen(false);
  };

  const togglePin = (noteId) => {
    const next = notes.map((n) =>
      n.id === noteId ? { ...n, pinned: !n.pinned, updated_at: new Date().toISOString() } : n,
    );
    persist(next);
  };

  const deleteNote = (noteId) => {
    const next = notes.filter((n) => n.id !== noteId);
    persist(next);
    toast({ type: 'success', title: isAr ? 'تم حذف الملاحظة' : 'Note deleted' });
  };

  const visibleNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...notes]
      .filter((n) => !q || `${n.title} ${n.content}`.toLowerCase().includes(q))
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || new Date(b.updated_at) - new Date(a.updated_at));
  }, [notes, query]);

  const isReadOnly = workspace?.my_role === 'viewer' || workspace?.is_readonly;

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
          placeholder={isAr ? 'ابحث في الملاحظات…' : 'Search notes…'}
          className="max-w-sm"
        />
      )}

      {visibleNotes.length === 0 ? (
        <EmptyState
          icon={StickyNote}
          title={notes.length === 0 ? (isAr ? 'لا توجد ملاحظات بعد' : 'No notes yet') : (isAr ? 'لا توجد نتائج' : 'No matching notes')}
          description={
            notes.length === 0
              ? (isAr ? 'أضف أكثر من ملاحظة منظمة بالألوان والتثبيت داخل هذه المساحة.' : 'Create multiple color-coded notes and pin important ideas in this space.')
              : (isAr ? 'جرّب البحث بكلمة أخرى.' : 'Try a different search term.')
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
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <h3 className="line-clamp-1 text-base font-bold text-ink-900 dark:text-white">
                      {note.title}
                    </h3>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => togglePin(note.id)}
                        title={note.pinned ? (isAr ? 'إلغاء التثبيت' : 'Unpin') : (isAr ? 'تثبيت' : 'Pin note')}
                        className={cn(
                          'rounded-lg p-1.5 transition',
                          note.pinned
                            ? 'bg-brand-500/15 text-brand-600 dark:text-brand-300'
                            : 'text-ink-400 hover:bg-black/5 dark:hover:bg-white/10',
                        )}
                      >
                        {note.pinned ? <Pin className="size-4" /> : <PinOff className="size-4" />}
                      </button>
                    )}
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
              placeholder={isAr ? 'اكتب أفكارك وملاحظاتك هنا…' : 'Write your ideas, study notes, or snippets here…'}
              className="w-full rounded-2xl border border-ink-200 bg-white p-3.5 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-400 focus:outline-none dark:border-ink-700 dark:bg-ink-850 dark:text-white"
            />
          </Field>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-ink-500">{isAr ? 'اللون:' : 'Color:'}</span>
              {Object.entries(NOTE_COLORS).map(([key, val]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setColor(key)}
                  aria-label={key}
                  className={cn(
                    'size-6 rounded-full transition',
                    color === key ? 'ring-2 ring-brand-500 ring-offset-2 dark:ring-offset-ink-900' : 'opacity-70 hover:opacity-100',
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
  }, [workspaceId, user?.id]);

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
      toast({ title: 'Failed to update task', description: error.message, type: 'error' });
      return;
    }
    setTasks((prev) => prev.map((item) => (item.id === task.id ? updated : item)));
    setSelected(null);
    refreshWorkspaces(true);
    toast({ title: nextStatus === 'done' ? 'Task completed' : 'Task reopened', type: 'success' });
  };

  const isReadOnly = workspace?.my_role === 'viewer' || Boolean(workspace?.is_readonly);

  const handleSaveTask = async (data, initialTask) => {
    if (!user?.id || !initialTask || isReadOnly) return { error: new Error('Task editing is unavailable.') };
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
    });
    if (error) {
      const friendly = friendlyTaskError(error);
      toast({ title: 'Could not update task', description: friendly.message, type: 'error' });
      return { error: friendly, reported: true };
    }
    setTasks((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    refreshWorkspaces(true);
    toast({ title: 'Task updated', description: `“${updated.title}” was updated.`, type: 'success' });
    return { data: updated, error: null };
  };

  const handleConfirmDelete = async (task) => {
    if (!user?.id || !task || isReadOnly) return { error: new Error('Task deletion is unavailable.') };
    const { error } = await softDeleteTask(task, user.id);
    if (error) {
      toast({ title: 'Failed to delete task', description: error.message, type: 'error' });
      return { error };
    }
    setTasks((prev) => prev.filter((item) => item.id !== task.id));
    refreshWorkspaces(true);
    toast({
      title: 'Task moved to trash',
      description: `“${task.title}” was hidden from your view.`,
      type: 'info',
      action: {
        label: 'Undo',
        onClick: async () => {
          const { error: restoreError } = await restoreTask(task.id, user.id);
          if (restoreError) {
            toast({ title: 'Could not restore task', description: restoreError.message, type: 'error' });
            return;
          }
          setTasks((prev) => prev.some((item) => item.id === task.id) ? prev : [...prev, task]);
          refreshWorkspaces(true);
          toast({ title: 'Task restored', type: 'success' });
        },
      },
    });
    return { error: null };
  };

  if (loading) {
    return (
      <div className="flex min-h-48 items-center justify-center rounded-2xl border border-ink-100 bg-white/50 p-8 dark:border-ink-800 dark:bg-ink-900/50">
        <Spinner className="size-6 text-brand-500" />
      </div>
    );
  }

  if (withDeadlines.length === 0) {
    return (
      <EmptyState
        icon={CalendarClock}
        title="No deadlines scheduled"
        description="Add a deadline to any task in this space to track upcoming due dates here."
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
          <CardHeader title="Upcoming" subtitle={`${upcoming.length}`} icon={CalendarClock} />
          <TaskList tasks={upcoming} onSelect={setSelected} />
        </Card>
      )}
      {overdue.length === 0 && dueToday.length === 0 && upcoming.length === 0 && (
        <EmptyState
          icon={CheckCircle2}
          title="All deadlines completed"
          description="Every task with a deadline in this space is marked done."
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
