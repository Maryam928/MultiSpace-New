import { useEffect, useState } from 'react';
import { Check, Users } from 'lucide-react';
import Avatar from '../../../components/ui/Avatar';
import { useT } from '../../../contexts/LanguageContext';
import { listSpacePeople } from '../../../services/invites.service';
import { cn } from '../../../utils/cn';

/** People who can be assigned in a Space: the owner and editors (viewers are read-only). */
export function eligibleAssignees(people) {
  if (!people) return [];
  const list = [];
  if (people.owner?.user_id) list.push({ user_id: String(people.owner.user_id), display_name: people.owner.display_name, avatar_url: people.owner.avatar_url || '', role: 'owner' });
  for (const m of people.members || []) {
    if (m?.user_id && m.role === 'editor') list.push({ user_id: String(m.user_id), display_name: m.display_name, avatar_url: m.avatar_url || '', role: 'editor' });
  }
  return list;
}

/** Loads the members of a Space once per id (shared by the selector and the progress list). */
export function useSpacePeople(workspaceId) {
  const [state, setState] = useState({ loading: Boolean(workspaceId), error: null, people: null });
  useEffect(() => {
    let active = true;
    if (!workspaceId) {
      setState({ loading: false, error: null, people: null });
      return undefined;
    }
    setState((s) => ({ ...s, loading: true, error: null }));
    listSpacePeople(workspaceId).then(({ data, error }) => {
      if (active) setState({ loading: false, error, people: data || null });
    });
    return () => {
      active = false;
    };
  }, [workspaceId]);
  return state;
}

/**
 * Can I take myself off this task? Yes when someone else is on it too. As the only person
 * on it, only by handing it back to its creator, and only while the creator can still be
 * assigned in the Space (owner or editor). Members are loaded only for that case.
 */
export function useCanRemoveMyAssignment(task, userId) {
  const assignees = Array.isArray(task?.assignees) ? task.assignees : [];
  const me = userId ? String(userId) : null;
  const assignedToMe = Boolean(me) && assignees.some((a) => String(a.user_id) === me);
  const handBackTo = assignedToMe && assignees.length === 1 && task?.user_id && String(task.user_id) !== me
    ? String(task.user_id)
    : null;
  const { people } = useSpacePeople(handBackTo ? task.workspace_id : null);
  if (!assignedToMe) return false;
  if (assignees.length > 1) return true;
  return Boolean(handBackTo) && eligibleAssignees(people).some((p) => p.user_id === handBackTo);
}

/**
 * Multi-select of the Space members a task is assigned to.
 * `value` is a list of user ids; at least one stays selected.
 */
export default function AssigneeSelector({ workspaceId, value = [], onChange, currentUserId, disabled = false }) {
  const { t } = useT();
  const { loading, error, people } = useSpacePeople(workspaceId);
  const options = eligibleAssignees(people);
  const selected = new Set((value || []).map(String));

  // Nobody else can be assigned in this Space (no editors): nothing to choose.
  const onlyOption = !loading && !error && options.length === 1 && selected.size === 1 && selected.has(options[0].user_id);

  const toggle = (id) => {
    if (disabled) return;
    const next = new Set(selected);
    if (next.has(id)) {
      if (next.size === 1) return; // a task always keeps one assignee
      next.delete(id);
    } else {
      next.add(id);
    }
    onChange?.([...next]);
  };

  if (onlyOption) return null;

  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="mb-1 flex items-center gap-1.5 text-sm font-medium text-ink-800 dark:text-ink-100">
        <Users className="size-4 text-ink-400" aria-hidden="true" />
        {t('tasks.assignees.label')}
        {selected.size > 0 && (
          <span className="text-xs font-normal text-ink-400">· {t('tasks.assignees.selected', { n: selected.size })}</span>
        )}
      </legend>

      {loading && <p className="text-xs text-ink-400">{t('tasks.assignees.loading')}</p>}
      {!loading && error && <p className="text-xs text-rose-600 dark:text-rose-400">{t('tasks.assignees.loadError')}</p>}
      {!loading && !error && options.length === 0 && <p className="text-xs text-ink-400">{t('tasks.assignees.empty')}</p>}

      {!loading && options.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {options.map((p) => {
            const on = selected.has(p.user_id);
            const name = p.display_name || t('tasks.assignees.unknownMember');
            const isMe = currentUserId && String(currentUserId) === p.user_id;
            return (
              <button
                key={p.user_id}
                type="button"
                onClick={() => toggle(p.user_id)}
                aria-pressed={on}
                aria-label={on ? t('tasks.assignees.remove', { name }) : t('tasks.assignees.add', { name })}
                disabled={disabled || (on && selected.size === 1)}
                title={on && selected.size === 1 ? t('tasks.assignees.minOne') : undefined}
                className={cn(
                  'inline-flex items-center gap-2 rounded-full border py-1 ps-1 pe-3 text-xs transition-colors',
                  on
                    ? 'border-brand-300 bg-brand-50 text-brand-800 dark:border-brand-500/40 dark:bg-brand-500/15 dark:text-brand-100'
                    : 'border-ink-200 bg-white text-ink-600 hover:border-ink-300 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-300',
                  (disabled || (on && selected.size === 1)) && 'cursor-not-allowed opacity-70',
                )}
              >
                <Avatar name={name} src={p.avatar_url || ''} size="sm" className="size-6 text-[10px] ring-0" />
                <span className="max-w-[10rem] truncate">
                  {name}
                  {isMe ? ` (${t('tasks.assignees.you')})` : ''}
                </span>
                {on && <Check className="size-3.5" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}

      <p className="text-xs text-ink-400">{disabled ? t('tasks.assignees.readOnly') : t('tasks.assignees.hint')}</p>
    </fieldset>
  );
}
