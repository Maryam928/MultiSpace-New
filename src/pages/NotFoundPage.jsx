import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, House } from '@phosphor-icons/react';
import PublicFrame, { PUBLIC_BTN } from '../components/layout/PublicFrame';
import { useAuth } from '../contexts/AuthContext';
import { useT } from '../contexts/LanguageContext';

/**
 * "Lost in space" 404: a dark planet card with a large 404 and a way back.
 * Inside the app it renders in the app frame; for public links (`standalone`) it
 * brings its own header and footer.
 */
function LostInSpace() {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const { session } = useAuth();
  const ar = lang === 'ar';
  const base = import.meta.env.BASE_URL;
  const home = session ? '/app' : '/welcome';

  return (
    <div className="dashboard-hero relative isolate mx-auto mt-6 max-w-[960px] overflow-hidden rounded-2xl px-6 py-14 text-white sm:px-12 sm:py-20">
      <span className="lp-glow" aria-hidden="true" />
      <img src={`${base}multispace-orbit.svg`} alt="" className="dashboard-orbit pointer-events-none absolute -end-28 top-10 h-[220px] w-[460px] max-w-none opacity-40 sm:-end-6 sm:top-12 sm:h-[250px] sm:w-[530px] sm:opacity-90" />
      <div className="relative z-10 max-w-[460px]">
        <p className="notfound-digits text-[88px] leading-none font-semibold tracking-[-0.05em] tabular-nums sm:text-[120px]" aria-hidden="true">404</p>
        <h1 className="mt-4 text-[26px] leading-tight font-semibold tracking-[-0.02em] sm:text-[32px]">
          {ar ? 'الصفحة دي تاهت في الفضاء.' : 'This page drifted off into space.'}
        </h1>
        <p className="mt-3 text-[15px] leading-7 text-white/75">{t('ui.the_page_youre_looking_for_doesnt_exist_or_has_m')}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to={home} className={PUBLIC_BTN.light}>
            <House className="size-4" weight="bold" />
            {session ? t('ui.back_to_dashboard') : (ar ? 'الصفحة الرئيسية' : 'Home page')}
          </Link>
          <button type="button" onClick={() => navigate(-1)} className={PUBLIC_BTN.ghostDark}>
            <ArrowLeft className="size-4 rtl:rotate-180" weight="bold" />
            {ar ? 'رجوع' : 'Go back'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function NotFoundPage({ standalone = false }) {
  if (!standalone) return <LostInSpace />;
  return (
    <PublicFrame>
      <main className="px-5 pb-16 sm:px-8"><LostInSpace /></main>
    </PublicFrame>
  );
}
