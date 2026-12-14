import { SPACE_VIEW_AREAS, normalizeSpaceViewPermissions } from '../../../lib/spaceViewPermissions';

export default function ViewerContentPermissionsFields({ value, onChange, t, idPrefix = 'viewer-content' }) {
  const permissions = normalizeSpaceViewPermissions(value);

  return (
    <fieldset className="rounded-xl border border-ink-200 p-3 dark:border-ink-800">
      <legend className="px-1 text-xs font-semibold text-ink-700 dark:text-ink-200">
        {t('invites.view.title')}
      </legend>
      <p className="mb-2 text-[11px] text-ink-500 dark:text-ink-400">{t('invites.view.description')}</p>
      <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
        {SPACE_VIEW_AREAS.map(({ key, labelKey }) => (
          <label key={key} htmlFor={`${idPrefix}-${key}`} className="flex cursor-pointer items-center gap-2 text-xs text-ink-700 dark:text-ink-300">
            <input
              id={`${idPrefix}-${key}`}
              type="checkbox"
              checked={permissions[key]}
              onChange={(event) => onChange({ ...permissions, [key]: event.target.checked })}
              className="size-4 rounded border-ink-300 accent-brand-600 dark:border-ink-700"
            />
            <span>{t(labelKey)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
