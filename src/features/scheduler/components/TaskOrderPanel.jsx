import { useMemo, useState } from 'react';
import { ArrowRight, GitBranch, Plus, X } from 'lucide-react';
import Button from '../../../components/ui/Button';
import { Select } from '../../../components/ui/FormControls';
import { getAccent } from '../../../lib/constants';
import { cn } from '../../../utils/cn';

const OPEN = (task) => !['done', 'cancelled', 'canceled'].includes(String(task?.status || 'todo'));

function errorKey(error) {
  if (!error) return null;
  if (error.code === '42501') return 'planner.deps.error.permission';
  if (/loop/i.test(error.message || '')) return 'planner.deps.error.loop';
  if (error.code === '23505') return 'planner.deps.error.exists';
  return 'planner.deps.error.generic';
}

/**
 * "Task order": which task has to wait for which. Shared with everyone in the Space.
 * Only Spaces the user can edit are offered; the database checks it again.
 */
export default function TaskOrderPanel({ tasks, dependencies, getSpace, scoped, workspaceId, onAdd, onRemove, t, toast }) {
  const [taskId, setTaskId] = useState('');
  const [beforeId, setBeforeId] = useState('');
  const [busy, setBusy] = useState(false);

  const byId = useMemo(() => new Map(tasks.map((task) => [String(task.id), task])), [tasks]);
  const writable = (task) => {
    const space = getSpace?.(task.workspace_id);
    return space && space.my_role !== 'viewer' && !space.is_readonly;
  };
  const inScope = (task) => !scoped || String(task.workspace_id) === String(workspaceId);
  const choices = tasks.filter((task) => OPEN(task) && inScope(task) && writable(task));
  const selected = byId.get(taskId);
  const prereqChoices = selected
    ? tasks.filter(
        (task) =>
          OPEN(task) &&
          String(task.id) !== taskId &&
          task.workspace_id === selected.workspace_id &&
          !dependencies.some((d) => d.task_id === taskId && d.depends_on_task_id === String(task.id)),
      )
    : [];
  const visible = dependencies.filter((d) => byId.has(d.task_id) && byId.has(d.depends_on_task_id) && inScope(byId.get(d.task_id)));

  const label = (task) => {
    const space = getSpace?.(task.workspace_id);
    return scoped || !space ? task.title : `${task.title} · ${space.name}`;
  };

  const add = async () => {
    if (!selected || !beforeId) return;
    setBusy(true);
    const res = await onAdd({ taskId, dependsOnTaskId: beforeId, workspaceId: selected.workspace_id });
    setBusy(false);
    const key = errorKey(res.error);
    if (key) {
      toast({ title: t(key), type: 'error' });
      return;
    }
    setBeforeId('');
  };

  const remove = async (d) => {
    const res = await onRemove(d.task_id, d.depends_on_task_id);
    const key = errorKey(res.error);
    if (key) toast({ title: t(key), type: 'error' });
  };

  return (
    <details className="group rounded-xl border border-ink-100 dark:border-ink-800">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm font-semibold text-ink-800 dark:text-ink-100">
        <GitBranch className="size-4 text-brand-500" aria-hidden="true" />
        {t('planner.deps.title')}
        <span className="text-xs font-normal text-ink-500 dark:text-ink-400">
          {visible.length ? t('planner.deps.count', { n: visible.length }) : t('planner.deps.hint')}
        </span>
      </summary>
      <div className="space-y-3 border-t border-ink-100 p-3 dark:border-ink-800">
        {visible.length > 0 && (
          <ul className="space-y-1.5">
            {visible.map((d) => {
              const after = byId.get(d.task_id);
              const before = byId.get(d.depends_on_task_id);
              const accent = getAccent(getSpace?.(after.workspace_id)?.color);
              const done = !OPEN(before);
              return (
                <li key={`${d.task_id}-${d.depends_on_task_id}`} className="flex items-center gap-2 rounded-lg bg-ink-50 px-2.5 py-1.5 text-xs dark:bg-ink-800/60">
                  <span className={cn('size-2 shrink-0 rounded-full', accent.solid)} aria-hidden="true" />
                  <span className={cn('min-w-0 truncate', done ? 'text-ink-400 line-through' : 'text-ink-700 dark:text-ink-200')}>{before.title}</span>
                  <ArrowRight className="size-3.5 shrink-0 text-ink-400 rtl:rotate-180" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate font-medium text-ink-900 dark:text-white">{after.title}</span>
                  {writable(after) && (
                    <Button variant="ghost" size="sm" icon={X} aria-label={t('planner.deps.remove', { task: after.title, before: before.title })} onClick={() => remove(d)} />
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {choices.length >= 2 ? (
          <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr_auto] sm:items-center">
            <Select
              aria-label={t('planner.deps.task')}
              value={taskId}
              onChange={(e) => {
                setTaskId(e.target.value);
                setBeforeId('');
              }}
              options={[{ value: '', label: t('planner.deps.task') }, ...choices.map((task) => ({ value: String(task.id), label: label(task) }))]}
            />
            <span className="text-center text-xs text-ink-500 dark:text-ink-400">{t('planner.deps.waitsFor')}</span>
            <Select
              aria-label={t('planner.deps.before')}
              value={beforeId}
              disabled={!selected}
              onChange={(e) => setBeforeId(e.target.value)}
              options={[{ value: '', label: t('planner.deps.before') }, ...prereqChoices.map((task) => ({ value: String(task.id), label: task.title }))]}
            />
            <Button size="sm" icon={Plus} disabled={!selected || !beforeId} loading={busy} onClick={add}>
              {t('planner.deps.add')}
            </Button>
          </div>
        ) : (
          <p className="text-xs text-ink-500 dark:text-ink-400">{t('planner.deps.needTwo')}</p>
        )}
        <p className="text-[11px] text-ink-500 dark:text-ink-400">{t('planner.deps.note')}</p>
      </div>
    </details>
  );
}
