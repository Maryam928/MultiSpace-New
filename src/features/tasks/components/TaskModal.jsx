import { useState, useId, useEffect } from 'react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { Field, Input, Select } from '../../../components/ui/FormControls';
import Alert from '../../../components/ui/Alert';
import { TASK_STATUSES } from '../../../lib/constants';
import { useAuth } from '../../../contexts/AuthContext';
import { useT } from '../../../contexts/LanguageContext';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { getMyAssignment, hasAssignees } from '../../../lib/taskAssignees';
import AssigneeSelector from './AssigneeSelector';

const TITLE_MAX = 200;
const MINUTES_MIN = 1;
const MINUTES_MAX = 1440;

function toLocalDatetimeString(dateValue) {
  if (!dateValue) return '';
  const d = new Date(dateValue);
  if (isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const hours = pad(d.getHours());
  const minutes = pad(d.getMinutes());
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export const PRIORITY_SELECT_OPTIONS = [
  { value: 1, label: 'High (P1)' },
  { value: 2, label: 'Medium (P2)' },
  { value: 3, label: 'Low (P3)' },
  { value: 4, label: 'Low (P4)' },
  { value: 5, label: 'Minimal (P5)' },
];

export default function TaskModal({
  open,
  onClose,
  workspaceId,
  defaultWorkspaceId = null,
  initialTask = null,
  workspaces = [],
  onSave,
}) {
  const isEdit = Boolean(initialTask);
  const { user } = useAuth();
  const { t } = useT();
  const { getSpace } = useWorkspaces();
  const userId = user?.id ? String(user.id) : null;

  // Shared task (has assignee data): status and estimate are personal, edited for MY part only.
  // A task that only I work on behaves exactly as before (no "my part" wording).
  const onlyMine = hasAssignees(initialTask) && initialTask.assignees.length === 1 && String(initialTask.assignees[0].user_id) === userId;
  const sharedMode = isEdit && hasAssignees(initialTask) && !onlyMine;
  const mine = sharedMode ? getMyAssignment(initialTask, userId) : null;
  const isCancelledTask = initialTask?.status === 'cancelled' || initialTask?.status === 'canceled';

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('todo');
  const [priority, setPriority] = useState(2);
  const [estimatedMinutes, setEstimatedMinutes] = useState(30);
  const [arrivalAt, setArrivalAt] = useState('');
  const [deadline, setDeadline] = useState('');
  const [selectedWorkspace, setSelectedWorkspace] = useState('');
  const [assigneeIds, setAssigneeIds] = useState([]);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const titleId = useId();
  const descId = useId();
  const statusId = useId();
  const priorityId = useId();
  const estId = useId();
  const arrId = useId();
  const dueId = useId();
  const spaceId = useId();

  useEffect(() => {
    if (open) {
      if (initialTask) {
        setTitle(initialTask.title || '');
        setDescription(initialTask.description || '');
        setStatus(sharedMode && mine && !isCancelledTask ? mine.status : initialTask.status || 'todo');
        setAssigneeIds(
          hasAssignees(initialTask)
            ? initialTask.assignees.map((a) => String(a.user_id))
            : [String(initialTask.user_id || userId || '')].filter(Boolean),
        );
        setPriority(Number(initialTask.priority) || 2);
        const initEst = mine ? mine.estimated_minutes : initialTask.estimated_minutes ?? initialTask.estimatedMinutes;
        setEstimatedMinutes(
          initEst !== undefined && initEst !== null && Number.isFinite(Number(initEst))
            ? Math.max(0, Number(initEst))
            : 30,
        );
        const initArr = initialTask.arrival_at || initialTask.arrivalAt;
        // Only prefill datetime input if it was scheduled in the future; past timestamps mean immediately available.
        const isFutureArrival = initArr && new Date(initArr).getTime() > Date.now() + 60000;
        setArrivalAt(isFutureArrival ? toLocalDatetimeString(initArr) : '');
        setDeadline(toLocalDatetimeString(initialTask.deadline));
        setSelectedWorkspace(initialTask.workspace_id || workspaceId || '');
      } else {
        setTitle('');
        setDescription('');
        setStatus('todo');
        setPriority(2); // Default Medium
        setEstimatedMinutes(30);
        setArrivalAt('');
        setDeadline('');
        setSelectedWorkspace(workspaceId || defaultWorkspaceId || workspaces[0]?.id || '');
        setAssigneeIds(userId ? [userId] : []);
      }
      setError(null);
      setSubmitting(false);
    }
    // Only when the window opens: a later refresh of the spaces list must not wipe what was typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTask]);

  // Spaces can finish loading after the window opened: pick one then.
  useEffect(() => {
    if (open && !selectedWorkspace && !workspaceId && workspaces.length) {
      setSelectedWorkspace(defaultWorkspaceId || workspaces[0].id);
    }
  }, [open, selectedWorkspace, workspaceId, defaultWorkspaceId, workspaces]);

  // The space whose members can be assigned, and whether I may change assignees.
  const targetSpaceId = isEdit ? initialTask?.workspace_id : selectedWorkspace || workspaceId;
  const targetSpace = targetSpaceId ? getSpace?.(targetSpaceId) : null;
  const canManageAssignees = Boolean(targetSpace) && !targetSpace.is_readonly && targetSpace.my_role !== 'viewer';
  // In a shared task only assignees have a personal estimate to edit.
  const estimateLocked = sharedMode && !mine;

  // A new space means new members: start again from "me".
  const changeWorkspace = (id) => {
    setSelectedWorkspace(id);
    setAssigneeIds(userId ? [userId] : []);
  };

  const statusOptions = !sharedMode
    ? TASK_STATUSES
    : mine
      ? TASK_STATUSES
      : TASK_STATUSES.filter((s) => s.value === initialTask.status || s.value === 'cancelled' || (isCancelledTask && s.value === 'todo'));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Please enter a task title.');
      return;
    }
    if (trimmedTitle.length > TITLE_MAX) {
      setError(`Task title must be ${TITLE_MAX} characters or fewer.`);
      return;
    }
    if (!isEdit && !workspaceId && !selectedWorkspace) {
      setError('Please choose the space this task belongs to.');
      return;
    }
    const minutes = Number(estimatedMinutes);
    if (!estimateLocked && (!Number.isInteger(minutes) || minutes < MINUTES_MIN || minutes > MINUTES_MAX)) {
      setError(`Estimated time must be a whole number between ${MINUTES_MIN} and ${MINUTES_MAX} minutes.`);
      return;
    }

    // Dates must make sense: a deadline can't be in the past or before the task becomes available.
    // An existing deadline that has already passed may be kept as is while editing other fields.
    const deadlineMs = deadline ? new Date(deadline).getTime() : null;
    const keptDeadline = isEdit && deadline && deadline === toLocalDatetimeString(initialTask?.deadline);
    if (deadlineMs === null) {
      setError(t('tasks.deadline.requiredError'));
      return;
    }
    if (deadlineMs !== null && Number.isNaN(deadlineMs)) {
      setError('Please enter a valid deadline.');
      return;
    }
    if (deadlineMs !== null && !keptDeadline && deadlineMs <= Date.now()) {
      setError('The deadline has already passed. Choose a time in the future.');
      return;
    }
    const arrivalMs = arrivalAt ? new Date(arrivalAt).getTime() : null;
    if (arrivalMs !== null && Number.isNaN(arrivalMs)) {
      setError('Please enter a valid "Available from" time.');
      return;
    }
    if (deadlineMs !== null && arrivalMs !== null && deadlineMs <= arrivalMs) {
      setError('The deadline must be after the "Available from" time.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const preservedPastArrival =
      isEdit &&
      !arrivalAt &&
      initialTask?.arrival_at &&
      new Date(initialTask.arrival_at).getTime() <= Date.now() + 60000
        ? initialTask.arrival_at
        : null;

    if (canManageAssignees && assigneeIds.length === 0) {
      setError(t('tasks.assignees.minOne'));
      setSubmitting(false);
      return;
    }

    // Shared task: the task row only changes when it is cancelled / un-cancelled;
    // my own status and estimate go to my assignment.
    const wantsCancel = status === 'cancelled';
    const sharedStatus = wantsCancel ? 'cancelled' : isCancelledTask ? status : undefined;
    const initialIds = hasAssignees(initialTask) ? initialTask.assignees.map((a) => String(a.user_id)).sort().join(',') : null;
    const assigneesChanged = isEdit ? initialIds !== [...assigneeIds].sort().join(',') : true;

    const payload = {
      workspaceId: selectedWorkspace || workspaceId,
      title: trimmedTitle,
      description: description.trim() || null,
      status: sharedMode ? sharedStatus : status,
      priority: Number(priority),
      estimatedMinutes: estimateLocked ? Number(initialTask?.estimated_minutes) || 0 : minutes,
      ...(sharedMode
        ? { myAssignment: mine ? { status: wantsCancel ? undefined : status, estimatedMinutes: minutes } : null }
        : {}),
      ...(canManageAssignees && assigneesChanged && assigneeIds.length ? { assigneeIds } : {}),
      arrivalAt: arrivalAt
        ? new Date(arrivalAt).toISOString()
        : (preservedPastArrival || new Date().toISOString()),
      deadline: deadline ? new Date(deadline).toISOString() : null,
    };

    try {
      const res = await onSave(payload, initialTask);
      if (res?.error) {
        // Errors already shown as a toast by the page are not repeated inline.
        if (!res.reported) setError(res.error.message || 'Failed to save task.');
        setSubmitting(false);
      } else {
        onClose();
      }
    } catch (err) {
      setError(err.message || 'An unexpected error occurred.');
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? 'Edit Task' : 'Create New Task'}
      description={
        isEdit
          ? 'Update task details, estimated duration, priority, and status.'
          : 'Add a new task with estimated duration, ready time, and priority.'
      }
      size="md"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <Button variant="ghost" type="button" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="task-form" loading={submitting}>
            {isEdit ? 'Save Changes' : 'Create Task'}
          </Button>
        </div>
      }
    >
      <form id="task-form" onSubmit={handleSubmit} className="space-y-4">
        {error && <Alert tone="error" title={error} />}

        <Field label="Task Title" htmlFor={titleId}>
          <Input
            id={titleId}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Implement CPU scheduler"
            maxLength={TITLE_MAX}
            required
            autoFocus
          />
        </Field>

        <Field label="Description (Optional)" htmlFor={descId}>
          <Input
            id={descId}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Details, steps, or requirements"
          />
        </Field>

        {!workspaceId && !isEdit && workspaces.length === 0 && (
          <Alert tone="info" title="Create a space first — every task belongs to a space." />
        )}

        {workspaces.length > 0 && !workspaceId && !isEdit && (
          <Field label="Space" htmlFor={spaceId}>
            <Select
              id={spaceId}
              value={selectedWorkspace}
              onChange={(e) => changeWorkspace(e.target.value)}
              options={workspaces.map((w) => ({ value: w.id, label: w.name }))}
            />
          </Field>
        )}

        {targetSpaceId && (
          <AssigneeSelector
            workspaceId={targetSpaceId}
            value={assigneeIds}
            onChange={setAssigneeIds}
            currentUserId={userId}
            disabled={!canManageAssignees}
          />
        )}

        {sharedMode && (
          <p className="rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-600 dark:bg-ink-850 dark:text-ink-300">
            {mine ? t('tasks.assignees.myHint') : t('tasks.assignees.notAssignedHint')}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label={sharedMode ? (mine ? t('tasks.assignees.myStatus') : t('tasks.assignees.statusShared')) : 'Status'} htmlFor={statusId}>
            <Select
              id={statusId}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              options={statusOptions}
            />
          </Field>

          <Field
            label="Priority"
            htmlFor={priorityId}
            hint="Smaller number = higher urgency (1 = Highest)"
          >
            <Select
              id={priorityId}
              value={priority}
              onChange={(e) => setPriority(Number(e.target.value))}
              options={PRIORITY_SELECT_OPTIONS}
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field
            label={sharedMode && mine ? t('tasks.assignees.myEstimate') : 'Estimated Duration (min)'}
            htmlFor={estId}
            hint={estimateLocked ? t('tasks.assignees.notAssignedHint') : 'Expected time needed to complete this task'}
          >
            <Input
              id={estId}
              type="number"
              min={MINUTES_MIN}
              max={MINUTES_MAX}
              value={estimatedMinutes}
              onChange={(e) => setEstimatedMinutes(e.target.value)}
              disabled={estimateLocked}
              required={!estimateLocked}
            />
          </Field>

          <Field
            label="Available From (Optional)"
            htmlFor={arrId}
            hint="Leave blank if ready now; set a future time to delay start"
          >
            <Input
              id={arrId}
              type="datetime-local"
              value={arrivalAt}
              onChange={(e) => setArrivalAt(e.target.value)}
            />
          </Field>
        </div>

        <Field
          label={t('tasks.deadline.required')}
          htmlFor={dueId}
          hint="Target date and time for task delivery"
        >
          <Input
            id={dueId}
            type="datetime-local"
            required
            value={deadline}
            // The picker starts from now (or "Available from"); an old deadline being kept is left alone.
            min={isEdit && deadline && deadline === toLocalDatetimeString(initialTask?.deadline) ? undefined : arrivalAt && new Date(arrivalAt).getTime() > Date.now() ? arrivalAt : toLocalDatetimeString(new Date().toISOString())}
            onChange={(e) => setDeadline(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}
