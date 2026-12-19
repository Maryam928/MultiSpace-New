import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Modal from '../ui/Modal';
import { useLanguage } from '../../contexts/LanguageContext';
import { useWorkspaces } from '../../contexts/WorkspaceContext';

/** Fired by the account menu (or anything else) to open the shortcuts sheet. */
export const OPEN_SHORTCUTS_EVENT = 'ms:open-shortcuts';

// "G then <key>" jumps to a page.
const GO = {
  d: { to: '/app', en: 'Dashboard', ar: 'الرئيسية' },
  s: { to: '/app/spaces', en: 'Spaces', ar: 'المساحات' },
  t: { to: '/app/tasks', en: 'Tasks', ar: 'المهام' },
  p: { to: '/app/schedule', en: 'Schedule', ar: 'الجدول' },
  f: { to: '/app/focus', en: 'Focus Timer', ar: 'مؤقت التركيز' },
  j: { to: '/app/journey', en: 'My Journey', ar: 'رحلتي' },
  m: { to: '/app/mia', en: 'MIA Assistant', ar: 'المساعد MIA' },
  c: { to: '/app/chat', en: 'Chat', ar: 'الشات' },
  e: { to: '/app/files', en: 'Files', ar: 'الملفات' },
};

const isTyping = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

/**
 * App-wide keyboard shortcuts and the "?" sheet that lists them.
 * Single keys only fire when nobody is typing and no dialog is open.
 */
export default function KeyboardShortcuts() {
  const navigate = useNavigate();
  const { lang } = useLanguage();
  const ar = lang === 'ar';
  const location = useLocation();
  const { workspaces } = useWorkspaces();
  // Inside a space, "N" adds the task to that space (unless it is read-only for you).
  const parts = location.pathname.split('/').filter(Boolean);
  const space = parts[1] === 'w' ? workspaces.find((w) => w.id === parts[2]) : null;
  const spaceTasks = space && space.my_role !== 'viewer' && !space.is_readonly ? `/app/w/${space.id}/tasks` : null;
  const [open, setOpen] = useState(false);
  const pendingG = useRef(0);

  useEffect(() => {
    const openSheet = () => setOpen(true);
    window.addEventListener(OPEN_SHORTCUTS_EVENT, openSheet);
    return () => window.removeEventListener(OPEN_SHORTCUTS_EVENT, openSheet);
  }, []);

  useEffect(() => {
    function onKey(e) {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTyping(e.target) || isTyping(document.activeElement)) return;
      if (document.querySelector('[role="dialog"]') && e.key !== '?') return;
      const key = e.key.toLowerCase();

      if (e.key === '?') { e.preventDefault(); setOpen((v) => !v); return; }
      if (pendingG.current && Date.now() - pendingG.current < 1200 && GO[key]) {
        e.preventDefault(); pendingG.current = 0; navigate(GO[key].to); return;
      }
      pendingG.current = key === 'g' ? Date.now() : 0;
      if (key === 'n') {
        e.preventDefault();
        navigate(spaceTasks || '/app/tasks', { state: { quickAddTask: true } });
      } else if (key === '/') {
        e.preventDefault();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [navigate, spaceTasks]);

  const groups = [
    {
      title: ar ? 'عام' : 'General',
      rows: [
        [['Ctrl', 'K'], ar ? 'البحث في كل حاجة' : 'Search everything'],
        [['/'], ar ? 'البحث (اختصار أسرع)' : 'Search (quicker)'],
        [['N'], ar ? 'مهمة جديدة' : 'New task'],
        [['?'], ar ? 'إظهار الاختصارات دي' : 'Show these shortcuts'],
        [['Esc'], ar ? 'قفل أي نافذة' : 'Close any window'],
      ],
    },
    {
      title: ar ? 'التنقل' : 'Go to',
      rows: Object.entries(GO).map(([k, v]) => [['G', k.toUpperCase()], ar ? v.ar : v.en]),
    },
  ];

  return (
    <Modal open={open} onClose={() => setOpen(false)} title={ar ? 'اختصارات الكيبورد' : 'Keyboard shortcuts'} description={ar ? 'شغالة في أي مكان، طول ما مفيش كتابة في خانة.' : 'They work anywhere, as long as you are not typing in a field.'}>
      <div className="grid gap-6 sm:grid-cols-2">
        {groups.map((g) => (
          <section key={g.title}>
            <h3 className="text-xs font-semibold text-ink-500 dark:text-ink-400">{g.title}</h3>
            <ul className="mt-2 divide-y divide-ink-100 dark:divide-ink-800">
              {g.rows.map(([keys, label]) => (
                <li key={label} className="flex items-center justify-between gap-3 py-2 text-sm text-ink-700 dark:text-ink-200">
                  <span>{label}</span>
                  <span className="flex shrink-0 items-center gap-1" dir="ltr">
                    {keys.map((k, i) => (
                      <span key={k} className="flex items-center gap-1">
                        {i > 0 && <span className="text-[11px] text-ink-400">{keys[0] === 'G' ? (ar ? 'ثم' : 'then') : '+'}</span>}
                        <kbd className="ms-kbd">{k}</kbd>
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
