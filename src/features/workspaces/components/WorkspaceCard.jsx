import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, TriangleAlert, MoreHorizontal, Pencil, Trash2, Lock } from 'lucide-react';
import Card from '../../../components/ui/Card';
import Badge from '../../../components/ui/Badge';
import ProgressBar from '../../../components/ui/ProgressBar';
import Dropdown, { DropdownItem } from '../../../components/ui/Dropdown';
import WorkspaceIcon from './WorkspaceIcon';
import SpaceScene from './SpaceScene';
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

  const openCount = usage.todo + usage.in_progress;

  return (
    <Card
      onClick={handleCardClick}
      padded={false}
      className={cn(
        'group ms-lift relative block cursor-pointer overflow-hidden p-4 text-start hover:border-brand-200 dark:hover:border-brand-500/40',
        isSuspended && 'opacity-70 grayscale-[25%] border-dashed border-amber-300/80 dark:border-amber-500/30',
      )}
    >
      <div className="flex items-start gap-3">
        <WorkspaceIcon workspace={workspace} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="truncate text-xl font-semibold tracking-tight text-ink-900 dark:text-white">{workspace.name}</h3>
            {workspace.my_role && workspace.my_role !== 'owner' && <Badge tone="brand">{t('invites.shared')}</Badge>}
            {readOnly && <Badge tone="neutral">{t('invites.role.viewer')}</Badge>}
          </div>
          {!compact && (
            <p className="mt-0.5 line-clamp-1 text-[13px] text-ink-500 dark:text-ink-400">
              {workspace.description || (isAr ? 'لا يوجد وصف.' : 'No description provided.')}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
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
                    className="grid size-8 place-items-center rounded-lg text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200"
                    aria-label={`Options for ${workspace.name}`}
                  >
                    <MoreHorizontal className="size-4" />
                  </button>
                )}
              >
                {({ close }) => (
                  <div className="py-1">
                    {onEdit && (
                      <DropdownItem icon={Pencil} onClick={(e) => { e.stopPropagation(); close(); onEdit(workspace); }}>
                        Edit Space
                      </DropdownItem>
                    )}
                    {onDelete && (
                      <DropdownItem icon={Trash2} danger onClick={(e) => { e.stopPropagation(); close(); onDelete(workspace); }}>
                        Delete Space
                      </DropdownItem>
                    )}
                  </div>
                )}
              </Dropdown>
            </div>
          )}
          <span className="grid size-8 place-items-center rounded-lg bg-ink-100 text-brand-600 transition group-hover:bg-brand-50 dark:bg-ink-800 dark:text-brand-300">
            <ArrowUpRight className="size-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5" />
          </span>
        </div>
      </div>

      {/* Picture: a small scene for the space's icon, in the space's color. */}
      <div className="relative mt-4 h-[112px] overflow-hidden rounded-[10px] border border-ink-900/5 dark:border-white/5" aria-hidden="true">
        <SpaceScene icon={workspace.icon} hex={accent.hex} />
        <span
          title={processState.tip}
          aria-label={`${processState.label}: ${processState.tip}`}
          className={cn('pointer-events-auto absolute end-2.5 top-2.5 inline-flex cursor-help items-center gap-[5px] rounded-full border border-ink-900/10 px-2 py-[3px] text-[10px] font-semibold tracking-[0.04em] backdrop-blur-[6px] dark:border-white/10', processState.cls.replace(/(^|\s)(dark:)?bg-\S+/g, ' '), 'bg-white/75 dark:bg-[rgb(13_14_18/0.65)]')}
        >
          <span className={cn('size-[5px] rounded-full', processState.dot)} />
          {processState.label}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2">
        <div className="cursor-help" title={isAr ? 'المهام المفتوحة (لسه ماخلصتش)' : 'Open tasks (not done yet)'}>
          <p className="text-lg leading-tight font-semibold text-ink-900 dark:text-white">{openCount}</p>
          <p className="text-[11px] text-ink-600 dark:text-ink-400">{isAr ? 'مهام مفتوحة' : 'open tasks'}</p>
        </div>
        <div className="cursor-help" title={isAr ? 'عدد الملفات' : 'Files'}>
          <p className="text-lg leading-tight font-semibold text-ink-900 dark:text-white">{usage.files_count}</p>
          <p className="text-[11px] text-ink-600 dark:text-ink-400">{isAr ? 'ملفات' : 'files'}</p>
        </div>
        <div
          className="cursor-help"
          title={isAr ? 'صحة المساحة (من 100): بتعلى كل ما تخلّص مهام، وبتقل 20 عن كل مهمة متأخرة.' : 'Space health (out of 100): rises as tasks get done, drops 20 for each overdue task.'}
        >
          <p className="flex items-center gap-1.5 text-lg leading-tight font-semibold text-ink-900 dark:text-white">
            {healthScore}%
            {usage.overdue > 0 && (
              <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-rose-600 dark:text-rose-300" title={isAr ? 'مهام فات ميعادها ولسه ماخلصتش' : 'Tasks past their deadline and not done'}>
                <TriangleAlert className="size-3" />{usage.overdue}
              </span>
            )}
          </p>
          <p className="text-[11px] text-ink-600 dark:text-ink-400">{isAr ? 'صحة المساحة' : 'health'}</p>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-3">
        <ProgressBar value={pct} color={ACCENT_TO_BAR[workspace.color] || 'brand'} size="sm" label={`${workspace.name} progress`} className="flex-1" />
        <span className="text-[11px] font-medium text-ink-500 dark:text-ink-400">{usage.done}/{active}</span>
        <button
          type="button"
          data-isolate-btn
          onClick={(e) => {
            e.stopPropagation();
            setIsolationOpen(true);
          }}
          className="inline-flex items-center gap-1 rounded-md bg-ink-100 px-2 py-1 text-[11px] font-semibold text-ink-700 transition hover:bg-brand-600 hover:text-white dark:bg-ink-800 dark:text-ink-200 dark:hover:bg-brand-500"
          title={isAr ? 'فتح وضع العزل لهذه المساحة' : 'Isolate this space'}
        >
          <Lock className="size-3" />
          {isAr ? 'عزل' : 'Isolate'}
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
