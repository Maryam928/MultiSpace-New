import { useState, useEffect, useId } from 'react';
import { Check, Sparkles, Folder } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import Badge from '../../../components/ui/Badge';
import { Field, Input } from '../../../components/ui/FormControls';
import Alert from '../../../components/ui/Alert';
import { WORKSPACE_ICONS, ACCENTS, getAccent } from '../../../lib/constants';
import { cn } from '../../../utils/cn';
import { useT } from '../../../contexts/LanguageContext';

export const CATEGORIES = [
  {
    id: 'study',
    label: 'Study',
    icon: 'book-open',
    color: 'sky',
    hint: 'Exam prep, courses, lectures and reading',
  },
  {
    id: 'coding',
    label: 'Coding',
    icon: 'braces',
    color: 'violet',
    hint: 'Projects, repositories and Code Vault',
  },
  {
    id: 'work',
    label: 'Work',
    icon: 'briefcase',
    color: 'peach',
    hint: 'Meetings, deliverables and client tasks',
  },
  {
    id: 'personal',
    label: 'Personal',
    icon: 'heart',
    color: 'mint',
    hint: 'Habits, wellness, family and hobbies',
  },
  {
    id: 'custom',
    label: 'Custom',
    icon: 'folder',
    color: 'lavender',
    hint: 'Tailor a space for anything you need',
  },
];

const AVAILABLE_ICONS = [
  { key: 'book-open', label: 'Book' },
  { key: 'braces', label: 'Braces' },
  { key: 'briefcase', label: 'Briefcase' },
  { key: 'heart', label: 'Heart' },
  { key: 'folder', label: 'Folder' },
  { key: 'graduation-cap', label: 'Cap' },
  { key: 'rocket', label: 'Rocket' },
  { key: 'dumbbell', label: 'Fitness' },
  { key: 'music', label: 'Music' },
  { key: 'sparkles', label: 'Sparkles' },
  { key: 'palette', label: 'Palette' },
  { key: 'globe', label: 'Globe' },
  { key: 'target', label: 'Target' },
  { key: 'flame', label: 'Flame' },
  { key: 'lightbulb', label: 'Idea' },
  { key: 'compass', label: 'Compass' },
  { key: 'coffee', label: 'Coffee' },
  { key: 'camera', label: 'Camera' },
  { key: 'activity', label: 'Activity' },
  { key: 'atom', label: 'Atom' },
  { key: 'bookmark', label: 'Saved' },
  { key: 'bot', label: 'Bot' },
  { key: 'calendar', label: 'Calendar' },
  { key: 'clipboard', label: 'Tasks' },
  { key: 'code', label: 'Code' },
  { key: 'database', label: 'Database' },
  { key: 'file-text', label: 'Notes' },
  { key: 'laptop', label: 'Laptop' },
  { key: 'map', label: 'Map' },
  { key: 'message', label: 'Chat' },
  { key: 'puzzle', label: 'Puzzle' },
  { key: 'star', label: 'Star' },
  { key: 'users', label: 'Team' },
  { key: 'wallet', label: 'Wallet' },
];

export default function SpaceModal({ open, onClose, onSave, initialData = null }) {
  const { t } = useT();
  const isEditing = Boolean(initialData);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('study');
  const [icon, setIcon] = useState('book-open');
  const [color, setColor] = useState('sky');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const nameId = useId();
  const descId = useId();

  // Reset or populate state when modal opens or initialData changes
  useEffect(() => {
    if (open) {
      if (initialData) {
        setName(initialData.name || '');
        setDescription(initialData.description || '');
        setCategory(initialData.type || 'custom');
        setIcon(initialData.icon || 'folder');
        setColor(initialData.color || 'violet');
      } else {
        setName('');
        setDescription('');
        setCategory('study');
        setIcon('book-open');
        setColor('sky');
      }
      setError(null);
      setSubmitting(false);
    }
  }, [open, initialData]);

  // Handle category change: update defaults if user hasn't explicitly customized
  const handleCategorySelect = (cat) => {
    setCategory(cat.id);
    if (!isEditing) {
      setIcon(cat.icon);
      setColor(cat.color);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = name.trim();

    if (!trimmed) {
      setError(t('ui.please_enter_a_name_for_your_space'));
      return;
    }
    if (trimmed.length > 80) {
      setError(t('ui.space_name_must_be_80_characters_or_fewer'));
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const payload = {
        name: trimmed,
        description: description.trim(),
        type: category,
        icon,
        color,
      };

      const res = await onSave(payload);
      if (res?.error) {
        setError(res.error.message || t('spaceModal.saveFailed'));
        setSubmitting(false);
      } else {
        onClose();
      }
    } catch (err) {
      setError(err.message || t('common.unexpected'));
      setSubmitting(false);
    }
  };

  const selectedAccent = getAccent(color);
  const PreviewIcon = WORKSPACE_ICONS[icon] || Folder;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t(isEditing ? 'spaceModal.editTitle' : 'spaceModal.createTitle')}
      description={
        isEditing
          ? t('spaceModal.editHint')
          : t('spaceModal.createHint')
      }
      size="lg"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <Button variant="ghost" type="button" onClick={onClose} disabled={submitting}>
            {t('ui.cancel')}
          </Button>
          <Button
            type="submit"
            form="space-form"
            loading={submitting}
            icon={isEditing ? null : Sparkles}
          >
            {t(isEditing ? 'ui.save_changes' : 'spaceModal.create')}
          </Button>
        </div>
      }
    >
      <form id="space-form" onSubmit={handleSubmit} noValidate className="space-y-6">
        {error && <Alert tone="error" title={error} />}

        {/* Live Preview Card */}
        <div className="rounded-2xl border border-ink-200/80 bg-ink-50/50 p-4 transition-all dark:border-ink-800 dark:bg-ink-850/50">
          <p className="mb-2 text-xs font-bold tracking-wider text-ink-400 uppercase">{t('ui.live_preview')}</p>
          <div className="relative overflow-hidden rounded-2xl border border-ink-200 bg-white p-4 shadow-soft dark:border-ink-800 dark:bg-ink-900">
            <div className={cn('absolute inset-x-0 top-0 h-1 bg-gradient-to-r', selectedAccent.gradient)} />
            <div className="flex items-center gap-3.5">
              <span
                className={cn(
                  'grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-white shadow-soft',
                  selectedAccent.gradient,
                )}
              >
                <PreviewIcon className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h4 className="truncate text-base font-bold text-ink-900 dark:text-white">
                    {name.trim() || t('spaceModal.untitled')}
                  </h4>
                  <Badge className={cn(selectedAccent.soft, selectedAccent.text)}>
                    {t(`spaces.kind.${category}`)}
                  </Badge>
                </div>
                <p className="mt-0.5 truncate text-xs text-ink-500 dark:text-ink-400">
                  {description.trim() || t('spaceModal.noDesc')}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Category Selection */}
        <div>
          <label className="mb-2 block text-sm font-semibold text-ink-700 dark:text-ink-200">
            {t('ui.select_category')}
          </label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {CATEGORIES.map((cat) => {
              const active = category === cat.id;
              const CatIcon = WORKSPACE_ICONS[cat.icon] || Folder;
              const catAccent = getAccent(cat.color);

              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleCategorySelect(cat)}
                  className={cn(
                    'group relative flex flex-col items-center gap-2 rounded-2xl border p-3 text-center transition-all',
                    active
                      ? 'border-brand-500 bg-brand-50/60 shadow-sm dark:border-brand-400 dark:bg-brand-500/10'
                      : 'border-ink-200 bg-white hover:border-ink-300 hover:bg-ink-50 dark:border-ink-800 dark:bg-ink-850 dark:hover:border-ink-700 dark:hover:bg-ink-800',
                  )}
                >
                  <span
                    className={cn(
                      'grid size-9 place-items-center rounded-xl bg-gradient-to-br text-white shadow-soft transition-transform group-hover:scale-105',
                      catAccent.gradient,
                    )}
                  >
                    <CatIcon className="size-4" />
                  </span>
                  <span
                    className={cn(
                      'text-xs font-semibold',
                      active ? 'text-brand-700 dark:text-brand-300' : 'text-ink-700 dark:text-ink-300',
                    )}
                  >
                    {t(`spaces.kind.${cat.id}`)}
                  </span>
                  {active && (
                    <span className="absolute top-2 end-2 size-2 rounded-full bg-brand-500 ring-2 ring-white dark:ring-ink-900" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Space Name */}
        <Field label={t('ui.space_name')} htmlFor={nameId} hint={t('ui.a_friendly_title_like_operating_systems_or_perso')}>
          <Input
            id={nameId}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('spaceModal.namePh')}
            maxLength={80}
            required
            autoFocus
          />
        </Field>

        {/* Space Description */}
        <Field label={t('ui.description_optional')} htmlFor={descId} hint={t('ui.briefly_describe_what_goes_into_this_space')}>
          <Input
            id={descId}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('spaceModal.descPh')}
            maxLength={250}
          />
        </Field>

        {/* Icon & Color Customization */}
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          {/* Icon Picker */}
          <div>
            <label className="mb-2 block text-sm font-semibold text-ink-700 dark:text-ink-200">
              {t('ui.choose_an_icon')}
            </label>
            <div className="grid grid-cols-4 gap-2">
              {AVAILABLE_ICONS.map((item) => {
                const ItemIcon = WORKSPACE_ICONS[item.key] || Folder;
                const active = icon === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setIcon(item.key)}
                    title={t(`ui.icon.${item.label.toLowerCase()}`)}
                    className={cn(
                      'flex flex-col items-center justify-center gap-1 rounded-xl border p-2 transition',
                      active
                        ? 'border-brand-500 bg-brand-50 text-brand-700 shadow-sm dark:border-brand-400 dark:bg-brand-500/15 dark:text-brand-300'
                        : 'border-ink-200 bg-white text-ink-600 hover:bg-ink-50 dark:border-ink-800 dark:bg-ink-850 dark:text-ink-300 dark:hover:bg-ink-800',
                    )}
                  >
                    <ItemIcon className="size-4" />
                    <span className="text-[10px] font-medium leading-none truncate max-w-full">
                      {t(`ui.icon.${item.label.toLowerCase()}`)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Color Picker */}
          <div>
            <label className="mb-2 block text-sm font-semibold text-ink-700 dark:text-ink-200">
              {t('ui.choose_color_theme')}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(ACCENTS).map(([key, item]) => {
                const active = color === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setColor(key)}
                    className={cn(
                      'flex items-center gap-2.5 rounded-xl border p-2.5 text-start transition',
                      active
                        ? 'border-ink-900 bg-ink-50 shadow-sm dark:border-white dark:bg-ink-800'
                        : 'border-ink-200 bg-white hover:bg-ink-50 dark:border-ink-800 dark:bg-ink-850 dark:hover:bg-ink-800',
                    )}
                  >
                    <span
                      className={cn(
                        'grid size-5 shrink-0 place-items-center rounded-full',
                        item.solid,
                        item.light ? 'text-ink-900' : 'text-white',
                      )}
                    >
                      {active && <Check className="size-3 stroke-[3]" />}
                    </span>
                    <span className="text-xs font-semibold text-ink-800 dark:text-ink-200">
                      {t(`ui.color.${key}`)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </form>
    </Modal>
  );
}
