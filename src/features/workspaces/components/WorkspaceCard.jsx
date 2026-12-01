import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ListTodo, FileText, TriangleAlert, MoreHorizontal, Pencil, Trash2, Lock, Activity } from 'lucide-react';
import Card from '../../../components/ui/Card';
import Badge from '../../../components/ui/Badge';
import ProgressBar from '../../../components/ui/ProgressBar';
import Dropdown, { DropdownItem } from '../../../components/ui/Dropdown';
import WorkspaceIcon from './WorkspaceIcon';
import SpaceIsolationModal from './SpaceIsolationModal';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { useT } from '../../../contexts/LanguageContext';
import { getAccent } from '../../../lib/constants';
import { cn } from '../../../utils/cn';

const ACCENT_TO_BAR = {
  violet: 'brand',
  sky: 'sky',
  mint: 'mint',
  peach: 'peach',
  lavender: 'lavender',
  rose: 'rose',
};

/**
 * Summary card for one space.
 * Whole card opens the space; three-dot menu allows editing or deleting.
 */
export default function WorkspaceCard({ workspace, compact = false, onEdit, onDelete }) {
  const { getUsageFor } = useWorkspaces();
  const { lang, t } = useT();
  const navigate = useNavigate();
  const [isolationOpen, setIsolationOpen] = useState(false);

  const usage = getUsageFor ? getUsageFor(workspace.id) : {
    tasks_total: 0,
    todo: 0,
    in_progress: 0,
    done: 0,
    cancelled: 0,
    files_count: 0,
    overdue: 0,
  };

  const accent = getAccent(workspace.color);
  const active = usage.tasks_total - usage.cancelled;
  const pct = active > 0 ? (usage.done / active) * 100 : 0;

  const isSuspended = Boolean(workspace.is_suspended);
  const readOnly = workspace.my_role === 'viewer' || Boolean(workspace.is_readonly);

  // OS Process State derived from live space activity
  const isAr = lang === 'ar';
  const processState = isSuspended
    ? {
        label: isAr ? 'معلّق' : 'SUSPENDED',
        tip: isAr ? 'المساحة دي متعلّقة: مهامها مش بتتحسب في العدّادات لحد ما تستأنفها.' : 'You suspended this space: its tasks are left out of active counters until you resume it.',
        cls: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
        dot: 'bg-amber-500 animate-pulse',
      }
    : usage.overdue > 0
    ? {
        label: isAr ? 'فيه متأخرات' : 'BLOCKED',
        tip: isAr
          ? `فيه ${usage.overdue} مهمة فات ميعادها ولسه ماخلصتش. خلّصها أو غيّر ميعادها والحالة هتتغير.`
          : `${usage.overdue} task(s) are past their deadline and not done. Finish them or move the deadline to clear this.`,
        cls: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
        dot: 'bg-rose-500 animate-pulse',
      }
    : usage.in_progress > 0
      ? {
          label: isAr ? 'شغّالة' : 'RUNNING',
          tip: isAr ? 'فيه مهام قيد التنفيذ ومفيش حاجة متأخرة.' : 'Tasks are in progress and nothing is overdue.',
          cls: 'bg-mint-500/10 text-mint-600 dark:text-mint-400',
          dot: 'bg-mint-500 animate-pulse',
        }
      : usage.todo > 0
        ? {
            label: isAr ? 'جاهزة' : 'READY',
            tip: isAr ? 'فيه مهام مستنية تبدأها، ومفيش حاجة متأخرة.' : 'Tasks are waiting to be started and nothing is overdue.',
            cls: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
            dot: 'bg-sky-500',
          }
        : {
            label: isAr ? 'هادية' : 'IDLE',
            tip: isAr ? 'مفيش مهام مفتوحة في المساحة دي.' : 'No open tasks in this space.',
            cls: 'bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400',
            dot: 'bg-ink-400',
          };

  // Space Health Score (0-100)
  const baseHealth = active > 0 ? pct * 0.6 + 40 : (usage.files_count > 0 ? 90 : 85);
  const healthScore = Math.max(0, Math.min(100, Math.round(baseHealth - usage.overdue * 20 + (usage.files_count > 0 ? 5 : 0))));

  const handleCardClick = (e) => {
    // Prevent navigation if interacting with the dropdown menu or isolation trigger
    if (e.target.closest('[data-menu-trigger]') || e.target.closest('[role="menu"]') || e.target.closest('[data-isolate-btn]')) {
      return;
    }
    navigate(`/app/w/${workspace.id}`);
  };

  return (
    <Card
      onClick={handleCardClick}
      interactive
      className={cn(
        'group relative block cursor-pointer overflow-hidden text-start transition-all duration-300 hover:-translate-y-1',
        isSuspended && 'opacity-70 grayscale-[25%] border-dashed border-amber-300/80 dark:border-amber-500/30',
      )}
    >
      <div
        className={cn(
          'pointer-events-none absolute -end-10 -top-10 size-32 rounded-full opacity-60 blur-2xl transition-all duration-500 group-hover:scale-125 group-hover:opacity-90',
          accent.soft,
        )}
      />
      <div className="relative flex items-start justify-between gap-3">
        <WorkspaceIcon workspace={workspace} />
        <div className="flex items-center gap-1">
          {(onEdit || onDelete) && (
            <div data-menu-trigger onClick={(e) => e.stopPropagation()}>
              <Dropdown
                width="w-44"
                trigger={({ toggle }) => (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggle();
                    }}
                    className="rounded-lg p-1.5 text-ink-400 opacity-80 transition hover:bg-ink-100 hover:text-ink-700 group-hover:opacity-100 dark:hover:bg-ink-800 dark:hover:text-ink-200"
                    aria-label={`Options for ${workspace.name}`}
                  >
                    <MoreHorizontal className="size-4" />
                  </button>
                )}
              >
                {({ close }) => (
                  <div className="py-1">
                    {onEdit && (
                      <DropdownItem
                        icon={Pencil}
                        onClick={(e) => {
                          e.stopPropagation();
                          close();
                          onEdit(workspace);
                        }}
                      >
                        Edit Space
                      </DropdownItem>
                    )}
                    {onDelete && (
                      <DropdownItem
                        icon={Trash2}
                        danger
                        onClick={(e) => {
                          e.stopPropagation();
                          close();
                          onDelete(workspace);
                        }}
                      >
                        Delete Space
                      </DropdownItem>
                    )}
                  </div>
                )}
              </Dropdown>
            </div>
          )}
          <ArrowUpRight className="size-5 text-ink-300 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-brand-500 rtl:-scale-x-100" />
        </div>
      </div>
      <div className="relative mt-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="truncate text-lg font-semibold text-ink-900 dark:text-white">
            {workspace.name}
          </h3>
          <Badge className={cn(accent.soft, accent.text)}>{workspace.type}</Badge>
          {workspace.my_role && workspace.my_role !== 'owner' && <Badge tone="brand">{t('invites.shared')}</Badge>}
          {readOnly && <Badge tone="neutral">{t('invites.role.viewer')}</Badge>}
          <span
            title={processState.tip}
            aria-label={`${processState.label}: ${processState.tip}`}
            className={cn('ms-auto inline-flex cursor-help items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-mono font-bold', processState.cls)}
          >
            <span className={cn('size-1.5 rounded-full', processState.dot)} />
            {processState.label}
          </span>
        </div>
        {!compact && (
          <p className="mt-1 line-clamp-2 text-sm text-ink-500 dark:text-ink-400">
            {workspace.description || 'No description provided.'}
          </p>
        )}
      </div>
      <div className="relative mt-5 space-y-2">
        <div className="flex justify-between text-xs font-medium text-ink-500 dark:text-ink-400">
          <span>
            {usage.done}/{active} tasks done
          </span>
          <span>{Math.round(pct)}%</span>
        </div>
        <ProgressBar
          value={pct}
          color={ACCENT_TO_BAR[workspace.color] || 'brand'}
          size="sm"
          label={`${workspace.name} progress`}
        />
      </div>
      <div className="relative mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-500 dark:text-ink-400">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className="inline-flex cursor-help items-center gap-1"
            title={isAr ? 'المهام المفتوحة (لسه ماخلصتش)' : 'Open tasks (not done yet)'}
          >
            <ListTodo className="size-3.5" /> {usage.todo + usage.in_progress}
          </span>
          <span className="inline-flex cursor-help items-center gap-1" title={isAr ? 'عدد الملفات' : 'Files'}>
            <FileText className="size-3.5" /> {usage.files_count}
          </span>
          <span
            className="inline-flex cursor-help items-center gap-1 font-mono font-semibold text-ink-700 dark:text-ink-300"
            title={
              isAr
                ? 'صحة المساحة (من 100): بتعلى كل ما تخلّص مهام، وبتقل 20 عن كل مهمة متأخرة.'
                : 'Space health (out of 100): rises as tasks get done, drops 20 for each overdue task.'
            }
          >
            <Activity className="size-3.5 text-brand-500" /> {healthScore}%
          </span>
          {usage.overdue > 0 && (
            <span
              className="inline-flex cursor-help items-center gap-1 font-semibold text-rose-600 dark:text-rose-300"
              title={isAr ? 'مهام فات ميعادها ولسه ماخلصتش' : 'Tasks past their deadline and not done'}
            >
              <TriangleAlert className="size-3.5" /> {usage.overdue}
            </span>
          )}
        </div>
        <button
          type="button"
          data-isolate-btn
          onClick={(e) => {
            e.stopPropagation();
            setIsolationOpen(true);
          }}
          className="inline-flex items-center gap-1 rounded-xl bg-ink-100 px-2.5 py-1 text-[11px] font-semibold text-ink-700 transition hover:bg-brand-500 hover:text-white dark:bg-ink-800 dark:text-ink-200 dark:hover:bg-brand-500"
          title={lang === 'ar' ? 'فتح وضع العزل لهذه المساحة' : 'Isolate this space'}
        >
          <Lock className="size-3" />
          {lang === 'ar' ? 'عزل' : 'Isolate'}
        </button>
      </div>
      <SpaceIsolationModal
        open={isolationOpen}
        workspace={workspace}
        onClose={() => setIsolationOpen(false)}
        readOnly={readOnly}
      />
    </Card>
  );
}
