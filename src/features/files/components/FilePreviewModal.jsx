import { useState, useEffect } from 'react';
import { Download, ExternalLink, AlertCircle, Eye } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import Spinner from '../../../components/ui/Spinner';
import FileTypeIcon, { fileKind } from './FileTypeIcon';
import { getSignedFileUrl } from '../../../services/files.service';
import { formatBytes } from '../../../utils/format';
import { useT } from '../../../contexts/LanguageContext';

export default function FilePreviewModal({ file, open, onClose, onDownload }) {
  const { t } = useT();
  const [signedUrl, setSignedUrl] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [textContent, setTextContent] = useState(null);

  useEffect(() => {
    if (open && file) {
      if (!file.storage_path) {
        setError(t('ui.no_storage_path_found_for_this_file'));
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);
      setTextContent(null);

      getSignedFileUrl(file.storage_path, { expiresIn: 3600 })
        .then(async ({ signedUrl: url, error: err }) => {
          if (err || !url) {
            setError(err?.message || 'Failed to generate preview URL');
            setLoading(false);
            return;
          }
          setSignedUrl(url);

          // If text file, optionally fetch content for direct viewing
          if (file.mime_type?.startsWith('text/')) {
            try {
              const res = await fetch(url);
              if (res.ok) {
                const text = await res.text();
                setTextContent(text);
              }
            } catch {
              // Fallback
            }
          }
          setLoading(false);
        })
        .catch((err) => {
          setError(err.message || 'Error loading preview');
          setLoading(false);
        });
    } else {
      setSignedUrl(null);
      setTextContent(null);
      setLoading(false);
    }
  }, [open, file]);

  if (!file) return null;

  const isImage = file.mime_type?.startsWith('image/');
  const isPdf = file.mime_type === 'application/pdf';
  const isText = file.mime_type?.startsWith('text/');

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={file.title || file.name || file.file_name}
      description={`${fileKind(file.mime_type).label} · ${formatBytes(file.file_size || file.size_bytes)}`}
      size="lg"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          {signedUrl && (
            <a
              href={signedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-brand-600 hover:underline dark:text-brand-300"
            >
              <ExternalLink className="size-3.5" />
              <span>{t('ui.open_in_new_tab')}</span>
            </a>
          )}
          <div className="flex items-center gap-2 ms-auto">
            <Button variant="ghost" onClick={onClose}>
              {t('ui.close')}
            </Button>
            <Button
              icon={Download}
              onClick={() => onDownload?.(file)}
            >
              {t('ui.download')}
            </Button>
          </div>
        </div>
      }
    >
      <div className="min-h-[280px] flex items-center justify-center">
        {loading ? (
          <div className="flex flex-col items-center justify-center p-8 text-center">
            <Spinner className="size-8 text-brand-500 mb-2" />
            <p className="text-xs text-ink-500">{t('ui.generating_secure_preview')}</p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center p-6 text-center text-xs text-rose-600 dark:text-rose-400">
            <AlertCircle className="size-8 mb-2 opacity-80" />
            <p className="font-semibold">{error}</p>
            <p className="text-ink-400 mt-1">{t('ui.you_can_still_attempt_to_download_the_file_direc')}</p>
          </div>
        ) : isImage && signedUrl ? (
          <div className="max-h-[60vh] overflow-hidden rounded-2xl flex items-center justify-center bg-ink-950/5 p-2 dark:bg-ink-950/40">
            <img
              src={signedUrl}
              alt={file.title || file.name}
              className="max-h-[55vh] max-w-full rounded-xl object-contain shadow-soft"
            />
          </div>
        ) : isPdf && signedUrl ? (
          <div className="w-full h-[65vh] rounded-2xl overflow-hidden border border-ink-200 dark:border-ink-700">
            <iframe
              src={signedUrl}
              title={file.title || file.name}
              className="w-full h-full border-none"
            />
          </div>
        ) : isText && textContent !== null ? (
          <div className="w-full max-h-[60vh] overflow-auto rounded-2xl border border-ink-200 bg-ink-50 p-4 font-mono text-xs text-ink-800 dark:border-ink-800 dark:bg-ink-950 dark:text-ink-200 whitespace-pre-wrap">
            {textContent}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center p-8 text-center space-y-3">
            <FileTypeIcon mime={file.mime_type} size="lg" />
            <div>
              <p className="text-sm font-bold text-ink-900 dark:text-white">
                {file.title || file.name || file.file_name}
              </p>
              <p className="text-xs text-ink-500 dark:text-ink-400 mt-0.5">
                Direct in-browser preview is not available for this format ({fileKind(file.mime_type).label}).
              </p>
            </div>
            <Button
              icon={Download}
              variant="secondary"
              onClick={() => onDownload?.(file)}
            >
              {t('ui.download_to_view')}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
