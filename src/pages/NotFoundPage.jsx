import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import EmptyState from '../components/ui/EmptyState';
import { useT } from '../contexts/LanguageContext';

export default function NotFoundPage() {
  const { t } = useT();
  return (
    <EmptyState
      icon={Compass}
      title={t('ui.page_not_found')}
      description={t('ui.the_page_youre_looking_for_doesnt_exist_or_has_m')}
      action={
        <Link to="/app" className="inline-flex h-10 items-center rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white shadow-glow hover:bg-brand-700">
          {t('ui.back_to_dashboard')}
        </Link>
      }
      className="mt-10"
    />
  );
}
