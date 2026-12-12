import { Check, Circle } from 'lucide-react';
import { passwordRules } from '../../../lib/validation';
import { cn } from '../../../utils/cn';
import { useT } from '../../../contexts/LanguageContext';

/** Live checklist under the "new password" field. Turns green as each rule is met. */
export default function PasswordRules({ password, id }) {
  const { t } = useT();
  const labels = { length: t('auth.passwordRule.label'), letter: t('auth.passwordRule.letter'), number: t('auth.passwordRule.number') };
  return (
    <ul id={id} aria-label={t('auth.passwordRule.requirements')} className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
      {passwordRules(password).map((rule) => (
        <li
          key={rule.id}
          className={cn(
            'flex items-center gap-1.5 text-xs transition-colors',
            rule.ok ? 'text-mint-700 dark:text-mint-300' : 'text-ink-500 dark:text-ink-400',
          )}
        >
          {rule.ok ? <Check className="size-3.5" aria-hidden="true" /> : <Circle className="size-3 opacity-60" aria-hidden="true" />}
          <span>
            {labels[rule.id]}
            <span className="sr-only">{` — ${rule.ok ? t('auth.passwordRule.done') : t('auth.passwordRule.pending')}`}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
