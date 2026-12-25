import { FileText, FileImage, FileArchive, FileSpreadsheet, FileCode, File } from 'lucide-react';
import { cn } from '../../../utils/cn';

/** Maps a MIME type to a friendly kind, icon and color. */
export function fileKind(mime = '') {
  if (mime.startsWith('image/')) return { label: 'Image', icon: FileImage, className: 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300' };
  if (mime === 'application/pdf') return { label: 'PDF', icon: FileText, className: 'bg-brand-500/10 text-brand-600 dark:bg-brand-500/20 dark:text-[color-mix(in_srgb,var(--color-brand-500)_55%,white)]' };
  if (mime.includes('zip')) return { label: 'Archive', icon: FileArchive, className: 'bg-peach-50 text-peach-600 dark:bg-peach-500/15 dark:text-peach-300' };
  if (mime.includes('spreadsheet') || mime.includes('ms-excel')) return { label: 'Spreadsheet', icon: FileSpreadsheet, className: 'bg-mint-50 text-mint-600 dark:bg-mint-500/15 dark:text-mint-300' };
  if (mime.startsWith('text/')) return { label: 'Code', icon: FileCode, className: 'bg-slate-100 text-slate-600 dark:bg-slate-500/15 dark:text-slate-300' };
  if (mime.includes('word') || mime.includes('presentation') || mime.includes('powerpoint')) return { label: 'Document', icon: FileText, className: 'bg-lavender-100 text-lavender-700 dark:bg-lavender-500/15 dark:text-lavender-300' };
  return { label: 'File', icon: File, className: 'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300' };
}

export default function FileTypeIcon({ mime, size = 'md' }) {
  const { icon: Icon, className } = fileKind(mime);
  return (
    <span className={cn('grid shrink-0 place-items-center', size === 'lg' ? 'size-14 rounded-2xl' : 'size-10 rounded-xl', className)}>
      <Icon className={size === 'lg' ? 'size-7' : 'size-5'} />
    </span>
  );
}
