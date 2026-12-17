import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Mail, Send } from 'lucide-react';
import PublicFrame from '../components/layout/PublicFrame';
import Button from '../components/ui/Button';
import { Field, Input } from '../components/ui/FormControls';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { CONTACT_EMAIL } from './LegalPages';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const TEXT = {
  ar: {
    title: 'التواصل معنا',
    lead: 'لأي سؤال أو اقتراح أو مشكلة، يمكن إرسال رسالة من هنا، والرد بيوصل على البريد في أقرب وقت.',
    name: 'الاسم',
    email: 'البريد الإلكتروني',
    message: 'الرسالة',
    messagePh: 'نص الرسالة…',
    send: 'إرسال الرسالة',
    sending: 'جارٍ الإرسال…',
    doneTitle: 'وصلت الرسالة، شكرًا',
    doneBody: 'هنرد على البريد ده في أقرب وقت:',
    another: 'إرسال رسالة أخرى',
    or: 'أو التواصل مباشرة على:',
    errName: 'الاسم مطلوب.',
    errEmail: 'البريد غير صحيح.',
    errMessage: 'الرسالة لازم تكون 10 حروف على الأقل.',
    errLimit: 'تم إرسال رسائل كتير في وقت قصير. يُرجى المحاولة بعد ساعة.',
    errGeneric: 'الرسالة لم تُرسل. يُرجى المحاولة بعد قليل.',
  },
  en: {
    title: 'Contact us',
    lead: 'A question, an idea or a problem? Write to us here and we will reply to your email soon.',
    name: 'Name',
    email: 'Email',
    message: 'Message',
    messagePh: 'Write your message…',
    send: 'Send message',
    sending: 'Sending…',
    doneTitle: 'Message received, thank you',
    doneBody: 'We will reply to this address soon:',
    another: 'Send another message',
    or: 'Or email us directly at:',
    errName: 'Name is required.',
    errEmail: 'Enter a valid email address.',
    errMessage: 'The message needs at least 10 characters.',
    errLimit: 'Too many messages in a short time. Please try again in an hour.',
    errGeneric: 'The message was not sent. Please try again shortly.',
  },
};

export default function ContactPage() {
  const { lang, isRTL } = useLanguage();
  const { user, profile } = useAuth();
  const ar = lang === 'ar';
  const T = TEXT[ar ? 'ar' : 'en'];

  const [values, setValues] = useState(() => ({
    name: profile?.display_name || '',
    email: user?.email || '',
    message: '',
    website: '', // honeypot: people never see or fill it
  }));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState('');

  const set = (field) => (e) => {
    setValues((v) => ({ ...v, [field]: e.target.value }));
    if (errors[field]) setErrors((er) => ({ ...er, [field]: '' }));
  };

  async function handleSubmit(e) {
    e.preventDefault();
    if (sending) return;
    const name = values.name.trim();
    const email = values.email.trim();
    const message = values.message.trim();
    const next = {
      name: name ? '' : T.errName,
      email: EMAIL_RE.test(email) ? '' : T.errEmail,
      message: message.length >= 10 ? '' : T.errMessage,
    };
    setErrors(next);
    setFormError('');
    const first = ['name', 'email', 'message'].find((f) => next[f]);
    if (first) {
      document.getElementById(`contact-${first}`)?.focus();
      return;
    }
    // A bot filled the hidden field: pretend it worked, save nothing.
    if (values.website) {
      setSentTo(email);
      return;
    }

    setSending(true);
    const { data: id, error } = await supabase.rpc('submit_contact_message', {
      p_name: name.slice(0, 80),
      p_email: email,
      p_message: message.slice(0, 4000),
      p_lang: ar ? 'ar' : 'en',
    });
    if (error) {
      setSending(false);
      setFormError(String(error.message || '').includes('contact_rate_limited') ? T.errLimit : T.errGeneric);
      return;
    }
    // The message is saved; the e-mail copy is best effort (it stays saved even if this fails).
    await supabase.functions.invoke('contact-notify', { body: { id } }).catch(() => {});
    setSending(false);
    setSentTo(email);
    setValues((v) => ({ ...v, message: '' }));
  }

  return (
    <PublicFrame>
      <main dir={isRTL ? 'rtl' : 'ltr'} className="mx-auto w-full max-w-[640px] px-5 py-12 sm:px-8 sm:py-16">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{T.title}</h1>
        <p className="mt-3 text-[15px] leading-7 text-ink-600 dark:text-ink-300">{T.lead}</p>

        <div className="mt-8 rounded-2xl border border-ink-200/80 bg-white p-5 shadow-sm sm:p-7 dark:border-ink-800 dark:bg-ink-900">
          {sentTo ? (
            <div role="status" className="flex flex-col items-center py-6 text-center">
              <CheckCircle2 className="size-12 text-emerald-500" aria-hidden="true" />
              <h2 className="mt-4 text-xl font-semibold">{T.doneTitle}</h2>
              <p className="mt-2 text-sm text-ink-600 dark:text-ink-300">{T.doneBody}</p>
              <p className="mt-1 text-sm font-semibold" dir="ltr">{sentTo}</p>
              <Button variant="secondary" className="mt-6" onClick={() => setSentTo('')}>{T.another}</Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={T.name} htmlFor="contact-name" error={errors.name}>
                  <Input id="contact-name" autoComplete="name" maxLength={80} value={values.name} onChange={set('name')} disabled={sending} />
                </Field>
                <Field label={T.email} htmlFor="contact-email" error={errors.email}>
                  <Input id="contact-email" type="email" dir="ltr" autoComplete="email" maxLength={254} value={values.email} onChange={set('email')} disabled={sending} />
                </Field>
              </div>
              <Field label={T.message} htmlFor="contact-message" error={errors.message}>
                <textarea
                  id="contact-message"
                  rows={6}
                  maxLength={4000}
                  placeholder={T.messagePh}
                  value={values.message}
                  onChange={set('message')}
                  disabled={sending}
                  className="w-full resize-y rounded-lg border border-ink-200 bg-white px-3 py-2 text-[13px] leading-6 text-ink-800 placeholder:text-ink-400 transition focus:border-brand-400 focus:ring-4 focus:ring-brand-500/10 focus:outline-none disabled:opacity-60 aria-invalid:border-rose-400 dark:border-ink-700 dark:bg-ink-850 dark:text-ink-100"
                />
              </Field>
              {/* Honeypot, hidden from people and screen readers. */}
              <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={values.website} onChange={set('website')} className="hidden" />
              {formError && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{formError}</p>}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-ink-400">{values.message.length}/4000</span>
                <Button type="submit" icon={Send} loading={sending}>{sending ? T.sending : T.send}</Button>
              </div>
            </form>
          )}
        </div>

        {CONTACT_EMAIL && (
          <p className="mt-6 flex flex-wrap items-center gap-1.5 text-sm text-ink-500 dark:text-ink-400">
            <Mail className="size-4" aria-hidden="true" /> {T.or}
            <a className="font-medium text-brand-700 hover:underline dark:text-brand-300" dir="ltr" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </p>
        )}
        <p className="mt-2 text-xs text-ink-400">
          <Link to="/privacy" className="hover:underline">{ar ? 'سياسة الخصوصية' : 'Privacy Policy'}</Link>
        </p>
      </main>
    </PublicFrame>
  );
}
