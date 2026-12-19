import { AlertTriangle, CalendarClock, CalendarDays, Clock, Flag, Pin, Settings2, SlidersHorizontal, Sparkles, Target } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { TASK_SESSIONS } from '../../../lib/planning';

/** Plain-language guide to the schedule page. Every section uses existing app actions only. */
export default function ScheduleGuideModal({ open, onClose, onOpenHours, readOnly = false, t }) {
  const Section = ({ icon: Icon, title, children }) => (
    <section className="flex gap-3">
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 space-y-1.5 text-sm text-ink-600 dark:text-ink-300">
        <h3 className="font-semibold text-ink-900 dark:text-ink-50">{title}</h3>
        {children}
      </div>
    </section>
  );
  const Item = ({ icon: Icon, children, className = '' }) => (
    <li className="flex items-start gap-2">
      {Icon ? <Icon className={`mt-0.5 size-3.5 shrink-0 ${className}`} aria-hidden="true" /> : <span className="mt-2 size-1 shrink-0 rounded-full bg-ink-400" aria-hidden="true" />}
      <span>{children}</span>
    </li>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('schedule.guide.title')}
      description={t('schedule.guide.intro')}
      size="lg"
      footer={<Button onClick={onClose}>{t('schedule.guide.done')}</Button>}
    >
      <div className="space-y-5">
        <Section icon={Sparkles} title={t('schedule.guide.start.title')}>
          <ol className="list-inside list-decimal space-y-1">
            <li>{t('schedule.guide.start.1')}</li>
            <li>{t('schedule.guide.start.2')}</li>
            <li>{t('schedule.guide.start.3')}</li>
          </ol>
          <Button
            variant="secondary"
            size="sm"
            icon={Settings2}
            disabled={readOnly}
            onClick={() => {
              onClose();
              onOpenHours();
            }}
          >
            {t('schedule.guide.start.hours')}
          </Button>
        </Section>

        <Section icon={CalendarDays} title={t('schedule.guide.read.title')}>
          <ul className="space-y-1">
            <Item>{t('schedule.guide.read.1')}</Item>
            <Item>{t('schedule.guide.read.2')}</Item>
            <Item>{t('schedule.guide.read.3')}</Item>
            <Item icon={CalendarClock}>{t('schedule.guide.read.4')}</Item>
            <Item icon={Flag} className="text-rose-500">{t('schedule.guide.read.5')}</Item>
            <Item>{t('schedule.guide.read.6')}</Item>
          </ul>
        </Section>

        <Section icon={Target} title={t('schedule.guide.events.title')}>
          <ul className="space-y-1">
            <Item>{t('schedule.guide.events.1')}</Item>
            <Item>{t('schedule.guide.events.2')}</Item>
            <Item>{t('schedule.guide.events.3')}</Item>
          </ul>
        </Section>

        <Section icon={Pin} title={t('schedule.guide.pin.title')}>
          <p>{t('schedule.guide.pin.1')}</p>
        </Section>

        <Section icon={SlidersHorizontal} title={t('schedule.guide.style.title')}>
          <ul className="space-y-1">
            {TASK_SESSIONS.map((s) => (
              <Item key={s}>
                <span className="font-medium text-ink-800 dark:text-ink-100">{t(`schedule.work.taskSessions.${s}`)}:</span> {t(`schedule.work.taskSessions.${s}.hint`)}
              </Item>
            ))}
          </ul>
        </Section>

        <Section icon={AlertTriangle} title={t('schedule.guide.fix.title')}>
          <ul className="space-y-1">
            <Item>{t('schedule.guide.fix.1')}</Item>
            <Item>{t('schedule.guide.fix.2')}</Item>
            <Item>{t('schedule.guide.fix.3')}</Item>
          </ul>
        </Section>

        <Section icon={Clock} title={t('schedule.guide.safe.title')}>
          <p>{t('schedule.guide.safe.1')}</p>
        </Section>
      </div>
    </Modal>
  );
}
