import { useState, useId, useEffect, useRef } from 'react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { Field, Input, Select } from '../../../components/ui/FormControls';
import Alert from '../../../components/ui/Alert';
import { TASK_STATUSES } from '../../../lib/constants';
import { useAuth } from '../../../contexts/AuthContext';
import { useT } from '../../../contexts/LanguageContext';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { getMyAssignment, hasAssignees } from '../../../lib/taskAssignees';
import { workspaceChoiceLabel } from '../../../lib/workspaceLabels';
import { newRequestId, taskBase } from '../../../lib/taskSave';
import AssigneeSelector from './AssigneeSelector';
import { formatMinutes } from '../../../utils/format';
import { cn } from '../../../utils/cn';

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
  onBack = null, // back to the window the edit was opened from
  workspaceId,
  defaultWorkspaceId = null,
  initialTask: currentTask = null,
  workspaces = [],
  onSave,
}) {
  // One opening of the window = one snapshot of the task (a live update must not change the
  // form or hide a conflict) and one request id (sending twice makes one task).
  const openedRef = useRef({ key: null });
  const openKey = open ? String(currentTask?.id || 'new') : null;
  if (openedRef.current.key !== openKey) {
    openedRef.current = { key: openKey, task: currentTask, requestId: openKey ? newRequestId() : null, overwrite: false };
  }
  const initialTask = open ? openedRef.current.task : currentTask;
  const savingRef = useRef(false);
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
  // Editing: time is added to / taken off MY part, never typed as a new total.
  const [adjustMode, setAdjustMode] = useState('add');
  const [adjustMinutes, setAdjustMinutes] = useState('');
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
      setAdjustMode('add');
      setAdjustMinutes('');
      setError(null);
      setSubmitting(false);
      savingRef.current = false;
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
  // Focus can bring the remaining time down to 0. An estimate that was not touched is
  // always valid and is not sent, so the other fields can still be edited.
  const savedEstimate = isEdit ? (mine ? mine.estimated_minutes : initialTask.estimated_minutes ?? initialTask.estimatedMinutes) : null;
  const estimateUntouched = savedEstimate !== null && savedEstimate !== undefined
    && String(estimatedMinutes).trim() !== '' && Number(estimatedMinutes) === Number(savedEstimate);

  // My own part when editing: time left, time worked, and what adding/taking off makes of it.
  // (The task row keeps at least 1 minute; my assignment has the real value.)
  const myPart = isEdit && hasAssignees(initialTask) ? getMyAssignment(initialTask, userId) : null;
  const adjustable = isEdit && !estimateLocked;
  const myLeft = Math.max(0, Math.round(Number(myPart ? myPart.estimated_minutes : initialTask?.estimated_minutes) || 0));
  const mySpentMin = Math.floor(Math.max(0, Number(myPart ? myPart.focus_seconds : initialTask?.focus_seconds) || 0) / 60);
  const myDone = (myPart ? myPart.status : initialTask?.status) === 'done';
  const adjustValue = Number(adjustMinutes);
  const adjustValid = String(adjustMinutes).trim() !== '' && Number.isInteger(adjustValue) && adjustValue >= 1 && adjustValue <= MINUTES_MAX;
  const adjustDelta = adjustValid ? (adjustMode === 'add' ? adjustValue : -adjustValue) : 0;
  const nextLeft = Math.max(0, myLeft + adjustDelta);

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
    // `submitting` reaches the button one render later; a second click can be faster.
    if (savingRef.current) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError(t('taskModal.err.title'));
      return;
    }
    if (trimmedTitle.length > TITLE_MAX) {
      setError(t('taskModal.err.titleLong', { max: TITLE_MAX }));
      return;
    }
    if (!isEdit && !workspaceId && !selectedWorkspace) {
      setError(t('tasks.error.chooseSpace'));
      return;
    }
    const minutes = Number(estimatedMinutes);
    if (adjustable && String(adjustMinutes).trim() !== '') {
      if (!adjustValid) {
        setError(t('taskModal.adjust.err', { max: MINUTES_MAX }));
        return;
      }
      if (adjustMode === 'remove' && adjustValue > myLeft) {
        setError(myLeft === 0 ? t('taskModal.adjust.nothingLeft') : t('taskModal.adjust.maxLeft', { left: formatMinutes(myLeft) }));
        return;
      }
    }
    if (!isEdit && !estimateLocked && !estimateUntouched && (!Number.isInteger(minutes) || minutes < MINUTES_MIN || minutes > MINUTES_MAX)) {
      setError(t('taskModal.err.minutes', { min: MINUTES_MIN, max: MINUTES_MAX }));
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
      setError(t('taskModal.err.deadline'));
      return;
    }
    if (deadlineMs !== null && !keptDeadline && deadlineMs <= Date.now()) {
      setError(t('taskModal.err.past'));
      return;
    }
    const arrivalMs = arrivalAt ? new Date(arrivalAt).getTime() : null;
    if (arrivalMs !== null && Number.isNaN(arrivalMs)) {
      setError(t('taskModal.err.available'));
      return;
    }
    if (deadlineMs !== null && arrivalMs !== null && deadlineMs <= arrivalMs) {
      setError(t('taskModal.err.order'));
      return;
    }

    setSubmitting(true);
    setError(null);

    const initialArrival = initialTask?.arrival_at || null;
    const arrivalUntouched = isEdit && initialArrival && arrivalAt && arrivalAt === toLocalDatetimeString(initialArrival);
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
      // Editing never sends a new total: only the time added or taken off (estimateDelta).
      estimatedMinutes: isEdit || estimateLocked || estimateUntouched ? undefined : minutes,
      ...(adjustable && adjustDelta ? { estimateDelta: adjustDelta } : {}),
      ...(sharedMode
        ? { myAssignment: mine ? { status: wantsCancel || (!isCancelledTask && status === mine.status) ? undefined : status, estimatedMinutes: undefined } : null }
        : {}),
      ...(canManageAssignees && assigneesChanged && assigneeIds.length ? { assigneeIds } : {}),
      // The inputs have no seconds: an untouched date is sent back exactly as it was.
      arrivalAt: arrivalUntouched
        ? initialArrival
        : arrivalAt
        ? new Date(arrivalAt).toISOString()
        : (preservedPastArrival || new Date().toISOString()),
      deadline: keptDeadline ? initialTask.deadline : new Date(deadline).toISOString(),
      ...(isEdit
        ? { base: taskBase(initialTask), overwrite: openedRef.current.overwrite }
        : { requestId: openedRef.current.requestId }),
    };

    savingRef.current = true;
    try {
      const res = await onSave(payload, initialTask);
      if (res?.error?.code === 'task_conflict') {
        // Saving again is now a choice: it replaces only the fields changed here.
        openedRef.current.overwrite = true;
        setError(t('taskModal.err.conflict'));
        setSubmitting(false);
      } else if (res?.error) {
        // Errors already shown as a toast by the page are not repeated inline.
        if (!res.reported) setError(res.error.message || t('taskModal.err.save'));
        setSubmitting(false);
      } else {
        onClose();
      }
    } catch (err) {
      setError(err.message || t('common.unexpected'));
      setSubmitting(false);
    } finally {
      savingRef.current = false;
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t(isEdit ? 'taskModal.editTitle' : 'taskModal.createTitle')}
      description={
        isEdit
          ? t('taskModal.editHint')
          : t('taskModal.createHint')
      }
      size="md"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <Button variant="ghost" type="button" onClick={onBack || onClose} disabled={submitting}>
            {t(onBack ? 'common.back' : 'common.cancel')}
          </Button>
          <Button type="submit" form="task-form" loading={submitting}>
            {t(isEdit ? 'taskModal.save' : 'taskModal.create')}
          </Button>
        </div>
      }
    >
      <form id="task-form" onSubmit={handleSubmit} className="space-y-4">
        {error && <Alert tone="error" title={error} />}

        <Field label={t('taskModal.title')} htmlFor={titleId}>
          <Input
            id={titleId}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('taskModal.titlePh')}
            maxLength={TITLE_MAX}
            required
            autoFocus
          />
        </Field>

        <Field label={t('taskModal.desc')} htmlFor={descId}>
          <Input
            id={descId}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('taskModal.descPh')}
          />
        </Field>

        {!workspaceId && !isEdit && workspaces.length === 0 && (
          <Alert tone="info" title={t('taskModal.noSpace')} />
        )}

        {workspaces.length > 0 && !workspaceId && !isEdit && (
          <Field label={t('taskModal.space')} htmlFor={spaceId}>
            <Select
              id={spaceId}
              value={selectedWorkspace}
              onChange={(e) => changeWorkspace(e.target.value)}
              options={workspaces.map((w) => ({ value: w.id, label: workspaceChoiceLabel(w, t('invites.shared')) }))}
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
          <Field label={sharedMode ? (mine ? t('tasks.assignees.myStatus') : t('tasks.assignees.statusShared')) : t('taskModal.status')} htmlFor={statusId}>
            <Select
              id={statusId}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              options={statusOptions.map((o) => ({ value: o.value, label: t(`tasks.status.${o.value}`) }))}
            />
          </Field>

          <Field
            label={t('taskModal.priority')}
            htmlFor={priorityId}
            hint={t('taskModal.priorityHint')}
          >
            <Select
              id={priorityId}
              value={priority}
              onChange={(e) => setPriority(Number(e.target.value))}
              options={PRIORITY_SELECT_OPTIONS.map((o) => ({ value: o.value, label: t(`tasks.prioritySelect.${o.value}`) }))}
            />
          </Field>
        </div>

        {adjustable && (
          <div className="space-y-2.5 rounded-xl border border-ink-200 p-3 dark:border-ink-700">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-medium text-ink-800 dark:text-ink-100">
                {sharedMode && mine ? t('tasks.assignees.myEstimate') : t('taskModal.adjust.label')}
              </p>
              <p className="text-xs text-ink-500 dark:text-ink-400">
                {t('taskModal.adjust.summary', { total: formatMinutes(mySpentMin + (myDone ? 0 : myLeft)), spent: formatMinutes(mySpentMin), left: formatMinutes(myDone ? 0 : myLeft) })}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div role="radiogroup" aria-label={t('taskModal.adjust.label')} className="inline-flex rounded-lg bg-ink-100 p-0.5 dark:bg-ink-800">
                {['add', 'remove'].map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={adjustMode === mode}
                    disabled={mode === 'remove' && (myLeft === 0 || myDone)}
                    onClick={() => setAdjustMode(mode)}
                    className={cn(
                      'rounded-md px-3 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40',
                      adjustMode === mode
                        ? 'bg-white text-ink-900 shadow-sm dark:bg-ink-700 dark:text-white'
                        : 'text-ink-600 hover:text-ink-900 dark:text-ink-300 dark:hover:text-white',
                    )}
                  >
                    {t(mode === 'add' ? 'taskModal.adjust.add' : 'taskModal.adjust.remove')}
                  </button>
                ))}
              </div>
              <div className="w-28 shrink-0">
                <Input
                  id={estId}
                  type="number"
                  min={1}
                  max={adjustMode === 'remove' ? Math.max(1, myLeft) : MINUTES_MAX}
                  value={adjustMinutes}
                  onChange={(e) => setAdjustMinutes(e.target.value)}
                  placeholder={t('taskModal.adjust.placeholder')}
                  aria-label={t('taskModal.adjust.minutes')}
                />
              </div>
              <span className="text-xs text-ink-500 dark:text-ink-400">{t('taskModal.adjust.minutes')}</span>
            </div>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              {adjustValid && adjustMode === 'remove' && adjustValue > myLeft
                ? (myLeft === 0 ? t('taskModal.adjust.nothingLeft') : t('taskModal.adjust.maxLeft', { left: formatMinutes(myLeft) }))
                : adjustValid
                  ? <>
                      {t('taskModal.adjust.preview', { total: formatMinutes(mySpentMin + nextLeft), left: formatMinutes(nextLeft) })}
                      {nextLeft === 0 ? ` ${t('taskModal.adjust.finishes')}` : myDone && adjustMode === 'add' ? ` ${t('taskModal.adjust.reopens')}` : ''}
                    </>
                  : t('taskModal.adjust.hint')}
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {!adjustable && <Field
            label={sharedMode && mine ? t('tasks.assignees.myEstimate') : t('taskModal.estimate')}
            htmlFor={estId}
            hint={estimateLocked ? t('tasks.assignees.notAssignedHint') : t('taskModal.estimateHint')}
          >
            <Input
              id={estId}
              type="number"
              min={estimateUntouched ? Math.min(MINUTES_MIN, Number(savedEstimate)) : MINUTES_MIN}
              max={estimateUntouched ? Math.max(MINUTES_MAX, Number(savedEstimate)) : MINUTES_MAX}
              value={estimatedMinutes}
              onChange={(e) => setEstimatedMinutes(e.target.value)}
              disabled={estimateLocked}
              required={!estimateLocked}
            />
          </Field>}

          <Field
            label={t('taskModal.available')}
            htmlFor={arrId}
            hint={t('taskModal.availableHint')}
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
          hint={t('taskModal.deadlineHint')}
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
