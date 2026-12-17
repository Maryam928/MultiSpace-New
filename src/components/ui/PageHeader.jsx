/**
 * Title block at the top of each page, with optional actions on the end side.
 * `eyebrow` is accepted but no longer shown: the top bar breadcrumb already names the page.
 */
// eslint-disable-next-line no-unused-vars
export default function PageHeader({ eyebrow, title, description, actions }) {
  return (
    <div className="mb-5 flex flex-col gap-4 sm:mb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-[26px] leading-tight font-bold tracking-tight text-ink-900 sm:text-[28px] dark:text-white">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-[13px] text-ink-500 dark:text-ink-400">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
