// Builds the branded Arabic auth emails (pasted into the hosted Auth → Email Templates page).
// Run: node supabase/email-templates/build.mjs  → writes one .html per template here.
import fs from 'node:fs';
import path from 'node:path';

const LOGO = 'https://multispace-app.pages.dev/icons/icon-192.png';
const SITE = 'https://multispace-app.pages.dev';
const BRAND = '#563abd';

const page = ({ title, intro, button, note }) => `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#f4f2fa;font-family:Tahoma,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2fa;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e6e2f3;border-radius:16px;">
        <tr><td style="padding:28px 32px 8px;text-align:right;" dir="rtl">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="padding-left:10px;"><img src="${LOGO}" width="40" height="40" alt="MultiSpace" style="display:block;border-radius:10px;"></td>
            <td style="font-size:18px;font-weight:bold;color:#1c1830;">MultiSpace</td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:16px 32px 0;text-align:right;" dir="rtl">
          <h1 style="margin:0 0 12px;font-size:22px;line-height:1.4;color:#1c1830;">${title}</h1>
          <p style="margin:0 0 24px;font-size:15px;line-height:1.8;color:#4a4560;">${intro}</p>
          <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:10px;background:${BRAND};">
            <a href="{{ .ConfirmationURL }}" style="display:inline-block;padding:13px 28px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;">${button}</a>
          </td></tr></table>
          <p style="margin:24px 0 0;font-size:13px;line-height:1.8;color:#7a7590;">${note}</p>
          <p style="margin:12px 0 0;font-size:12px;line-height:1.7;color:#9a95ad;">إذا لم يعمل الزر، يمكن نسخ الرابط التالي وفتحه في نفس المتصفح:<br><a href="{{ .ConfirmationURL }}" style="color:${BRAND};word-break:break-all;">{{ .ConfirmationURL }}</a></p>
        </td></tr>
        <tr><td style="padding:24px 32px 28px;" dir="rtl">
          <hr style="border:none;border-top:1px solid #eeebf6;margin:0 0 16px;">
          <p style="margin:0;font-size:12px;line-height:1.7;color:#9a95ad;text-align:right;">وصلت هذه الرسالة لأن طلبًا تم باستخدام هذا البريد على <a href="${SITE}" style="color:${BRAND};text-decoration:none;">MultiSpace</a>. في حال عدم طلبها، يمكن تجاهلها والحساب سيبقى آمنًا.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>
`;

// Wording is gender-neutral (no feminine/masculine address).
const templates = {
  confirm_signup: {
    subject: 'تأكيد الحساب في MultiSpace',
    title: 'مرحبًا في MultiSpace',
    intro: 'خطوة واحدة متبقية: تأكيد البريد الإلكتروني لبدء استخدام الحساب.',
    button: 'تأكيد الحساب',
    note: 'يُفضَّل فتح الرابط من نفس الجهاز والمتصفح المستخدَم في إنشاء الحساب.',
  },
  reset_password: {
    subject: 'إعادة تعيين كلمة السر في MultiSpace',
    title: 'إعادة تعيين كلمة السر',
    intro: 'وصل طلب لتغيير كلمة السر الخاصة بالحساب. الزر التالي يفتح صفحة اختيار كلمة سر جديدة.',
    button: 'اختيار كلمة سر جديدة',
    note: 'يُفضَّل فتح الرابط من نفس الجهاز والمتصفح الذي طُلب منه التغيير. الرابط صالح لمرة واحدة ولمدة محدودة.',
  },
  magic_link: {
    subject: 'رابط الدخول إلى MultiSpace',
    title: 'رابط الدخول',
    intro: 'الزر التالي يفتح الحساب مباشرةً بدون كلمة سر.',
    button: 'الدخول إلى الحساب',
    note: 'الرابط صالح لمرة واحدة ولمدة محدودة.',
  },
  change_email: {
    subject: 'تأكيد تغيير البريد في MultiSpace',
    title: 'تأكيد البريد الجديد',
    intro: 'الزر التالي يؤكد أن هذا هو البريد الجديد للحساب.',
    button: 'تأكيد البريد',
    note: 'في حال عدم طلب هذا التغيير، يمكن تجاهل الرسالة.',
  },
  invite_user: {
    subject: 'دعوة للانضمام إلى MultiSpace',
    title: 'دعوة للانضمام',
    intro: 'وصلت دعوة للانضمام إلى MultiSpace. الزر التالي يفتح صفحة قبول الدعوة وإنشاء الحساب.',
    button: 'قبول الدعوة',
    note: 'في حال عدم توقع هذه الدعوة، يمكن تجاهل الرسالة.',
  },
};

const dir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const subjects = {};
for (const [name, t] of Object.entries(templates)) {
  fs.writeFileSync(path.join(dir, `${name}.html`), page(t));
  subjects[name] = t.subject;
}
fs.writeFileSync(path.join(dir, 'subjects.json'), JSON.stringify(subjects, null, 2) + '\n');
console.log('wrote', Object.keys(templates).join(', '));
