import { Link } from 'react-router-dom';
import PublicFrame from '../components/layout/PublicFrame';
import { useLanguage } from '../contexts/LanguageContext';

/**
 * Privacy Policy and Terms of Use (English + Arabic).
 * Plain-language summaries of how MultiSpace actually works today. Review them with a
 * legal adviser before launch, and set CONTACT_EMAIL so people have a way to reach you.
 */
const LAST_UPDATED = { en: 'December 17, 2026', ar: '17 ديسمبر 2026' };
// Shown in the "Contact" section of both pages when set, e.g. 'privacy@your-domain.com'.
export const CONTACT_EMAIL = 'multispace.app2026@gmail.com';

const PRIVACY = {
  en: {
    title: 'Privacy Policy',
    intro: 'This policy explains what information MultiSpace keeps, why, who can see it, and the choices you have. We wrote it in plain language on purpose.',
    sections: [
      ['Information we keep', [
        'Account details: your name, e-mail address and, if you add one, a profile picture. Passwords are handled by our sign-in provider; MultiSpace never sees or stores your password in readable form.',
        'What you create: Spaces, tasks, notes, deadlines, files, Code Vault uploads, journeys, focus sessions, chat messages and the links you save under Connected Apps.',
        'Settings: language, theme and similar preferences, saved to your account so they follow you between devices.',
      ]],
      ['How we use it', [
        'Only to run MultiSpace for you: showing your work, syncing it between devices, sharing it with the people you invite, and keeping the service secure.',
        'We do not sell your information, and we do not use it for advertising.',
      ]],
      ['MIA, the assistant', [
        'When you ask MIA something, the relevant details from the Spaces you choose are sent to an AI provider (Google Gemini) to write the answer. MIA reads your Spaces; it never changes anything in them.',
        'MIA memory is off until you turn it on. When it is on, it records events such as tasks created or completed and focus sessions — not the contents of your files or code. Your memory is private to you; you can pause it or delete parts of it at any time.',
      ]],
      ['Who can see your information', [
        'A Space is private to its owner. People you invite see that Space according to the role you give them (editor, viewer or read-only copy). Removing someone removes their access.',
        'Service providers that help run MultiSpace: Supabase (sign-in, database and file storage), Google (fonts, and Gemini for MIA) and GitHub (public repository details, only when you link a repository). They process data only to provide their service.',
        'We may disclose information if the law requires it.',
      ]],
      ['Security', [
        'Data travels over encrypted connections (HTTPS). Access rules are enforced in the database itself, so one account cannot read another account’s private Spaces. Files are stored privately and opened through short-lived links.',
        'No system is perfectly secure, so please use a strong, unique password.',
      ]],
      ['Your browser', [
        'MultiSpace keeps your sign-in session and a few preferences (such as theme and language) in your browser’s local storage. We do not use advertising or tracking cookies.',
      ]],
      ['Keeping and deleting your information', [
        'We keep your information while your account is active. You can delete items, Spaces and files at any time.',
        'In Settings › Privacy & data you can download a report of your data, delete all of your Spaces data, or delete your account completely.',
      ]],
      ['Your rights', [
        'You can ask to see, correct, export or delete the information we hold about you. Depending on where you live, you may have further rights under local law.',
      ]],
      ['Children', [
        'MultiSpace is not intended for children under 13, and we do not knowingly collect their information.',
      ]],
      ['Changes to this policy', [
        'If we make important changes, we will update the date at the top of this page and let you know inside MultiSpace.',
      ]],
    ],
  },
  ar: {
    title: 'سياسة الخصوصية',
    intro: 'السياسة دي بتوضح MultiSpace بيحتفظ بأنهي بيانات، وليه، ومين يقدر يشوفها، وإيه الاختيارات المتاحة. كتبناها بلغة بسيطة عن قصد.',
    sections: [
      ['البيانات اللي بنحتفظ بيها', [
        'بيانات الحساب: الاسم، والبريد الإلكتروني، وصورة الحساب لو اتضافت. كلمة المرور بيتعامل معاها مزوّد تسجيل الدخول، وMultiSpace عمره ما بيشوفها أو بيحفظها بشكل مقروء.',
        'المحتوى اللي بيتعمل على الموقع: المساحات، والمهام، والملاحظات، والمواعيد، والملفات، ورفعات خزنة الكود، والرحلات، وجلسات التركيز، ورسائل الشات، والروابط المحفوظة في التطبيقات المتصلة.',
        'الإعدادات: اللغة والثيم والتفضيلات المشابهة، ومحفوظة على الحساب عشان تفضل زي ما هي على أي جهاز.',
      ]],
      ['بنستخدمها في إيه', [
        'بس عشان نشغّل الخدمة: عرض الشغل، ومزامنته بين الأجهزة، ومشاركته مع الأشخاص المدعوين، والحفاظ على أمان الخدمة.',
        'مش بنبيع البيانات، ومش بنستخدمها في الإعلانات.',
      ]],
      ['المساعد MIA', [
        'عند سؤال MIA، التفاصيل المرتبطة من المساحات المختارة بتتبعت لمزوّد ذكاء اصطناعي (Google Gemini) عشان يكتب الرد. MIA بيقرا المساحات بس، ومش بيغيّر فيها أي حاجة.',
        'ذاكرة MIA مقفولة لحد ما تتفعّل. ولما تكون شغالة، بتسجل أحداث زي إنشاء المهام وإكمالها وجلسات التركيز، ومش بتسجل محتوى الملفات أو الكود. الذاكرة خاصة بصاحب الحساب بس، وممكن توقيفها أو مسح أجزاء منها في أي وقت.',
      ]],
      ['مين يقدر يشوف البيانات', [
        'المساحة خاصة بصاحبها. الأشخاص المدعوين بيشوفوها حسب الدور اللي اتحدد لهم (تعديل أو مشاهدة أو نسخة للقراءة بس)، وإزالة أي شخص بتشيل صلاحيته.',
        'مزوّدي الخدمات اللي بيساعدوا في تشغيل MultiSpace: Supabase (تسجيل الدخول وقاعدة البيانات وتخزين الملفات)، وGoogle (الخطوط، وGemini للمساعد MIA)، وGitHub (بيانات المستودعات العامة، بس عند ربط مستودع). بيتعاملوا مع البيانات بس عشان يقدموا خدمتهم.',
        'ممكن نكشف بيانات لو القانون طلب كده.',
      ]],
      ['الأمان', [
        'البيانات بتتنقل عبر اتصالات مشفّرة (HTTPS). قواعد الصلاحيات متطبقة جوه قاعدة البيانات نفسها، فمفيش حساب يقدر يقرا المساحات الخاصة بحساب تاني. والملفات محفوظة بشكل خاص وبتتفتح بروابط مؤقتة.',
        'مفيش نظام آمن بنسبة 100%، فالأفضل استخدام كلمة مرور قوية ومختلفة عن أي موقع تاني.',
      ]],
      ['المتصفح', [
        'MultiSpace بيحفظ جلسة تسجيل الدخول وشوية تفضيلات (زي الثيم واللغة) في التخزين المحلي للمتصفح. مش بنستخدم ملفات تعريف ارتباط (كوكيز) للإعلانات أو للتتبع.',
      ]],
      ['الاحتفاظ بالبيانات ومسحها', [
        'بنحتفظ بالبيانات طول ما الحساب شغال. ومسح أي عنصر أو مساحة أو ملف متاح في أي وقت.',
        'من الإعدادات › الخصوصية والبيانات، ممكن تنزيل تقرير بالبيانات، أو مسح كل بيانات المساحات، أو مسح الحساب نهائيًا.',
      ]],
      ['الحقوق', [
        'من حق صاحب الحساب يطلب يشوف بياناته أو يصححها أو ينزّلها أو يمسحها. وحسب مكان الإقامة، ممكن يكون فيه حقوق إضافية في القانون المحلي.',
      ]],
      ['الأطفال', [
        'MultiSpace مش موجّه للأطفال أقل من 13 سنة، ومش بنجمع بياناتهم عن قصد.',
      ]],
      ['التعديلات على السياسة', [
        'لو عملنا تغييرات مهمة، هنحدّث التاريخ اللي فوق الصفحة ونبلّغ بيها جوه MultiSpace.',
      ]],
    ],
  },
};

const TERMS = {
  en: {
    title: 'Terms of Use',
    intro: 'These terms are the agreement between you and MultiSpace when you use the service. By creating an account or using MultiSpace, you accept them.',
    sections: [
      ['Your account', [
        'Give accurate details when you sign up and keep your password safe. You are responsible for what happens under your account.',
        'Tell us straight away if you think someone else has access to your account.',
      ]],
      ['Acceptable use', [
        'Do not use MultiSpace to break the law, to share content you have no right to share, or to harass anyone.',
        'Do not upload malware, try to get around security or access rules, overload the service, or collect other people’s data.',
      ]],
      ['Your content', [
        'What you create in MultiSpace stays yours. You give us permission to store, process and display it only as needed to run the service for you and the people you share it with.',
        'Make sure you have the right to upload and share everything you add.',
      ]],
      ['Shared Spaces', [
        'The owner of a Space decides who can join and what each member can do. Content that members add to a shared Space is visible to the other members of that Space.',
      ]],
      ['MIA and AI answers', [
        'MIA’s answers are generated by AI and can be incomplete or wrong. Check important information before you rely on it.',
      ]],
      ['Other services', [
        'Connected Apps and GitHub links open services run by other companies, under their own terms and privacy policies. MultiSpace is not responsible for them.',
      ]],
      ['Limits', [
        'Storage has limits shown inside the app (for example, a maximum size per file and total storage per account). We may adjust limits to keep the service reliable.',
      ]],
      ['The service', [
        'We work to keep MultiSpace available and safe, but it is provided “as is”, without guarantees that it will always be uninterrupted or error-free. We may add, change or remove features.',
        'Keep your own copies of anything important. To the extent the law allows, MultiSpace is not liable for indirect losses or for lost data or profits.',
      ]],
      ['Suspension and closing', [
        'You can stop using MultiSpace at any time. We may suspend or close accounts that break these terms or put the service or other people at risk.',
      ]],
      ['Changes to these terms', [
        'If we change these terms, we will update the date at the top of this page. Continuing to use MultiSpace after a change means you accept the new terms.',
      ]],
    ],
  },
  ar: {
    title: 'شروط الاستخدام',
    intro: 'الشروط دي هي الاتفاق بين المستخدم وMultiSpace عند استخدام الخدمة. وإنشاء حساب أو استخدام MultiSpace معناه الموافقة عليها.',
    sections: [
      ['الحساب', [
        'لازم تكون بيانات التسجيل صحيحة، وكلمة المرور محفوظة في أمان. وصاحب الحساب مسؤول عن أي حاجة بتحصل من خلاله.',
        'لو فيه شك إن حد تاني دخل على الحساب، يتم إبلاغنا فورًا.',
      ]],
      ['الاستخدام المسموح', [
        'ممنوع استخدام MultiSpace في أي حاجة مخالفة للقانون، أو مشاركة محتوى من غير حق، أو مضايقة أي حد.',
        'ممنوع رفع برامج ضارة، أو محاولة تخطي قواعد الأمان والصلاحيات، أو الضغط على الخدمة، أو جمع بيانات الناس.',
      ]],
      ['المحتوى', [
        'أي محتوى بيتعمل على MultiSpace بيفضل ملك صاحبه. وصاحب المحتوى بيدّينا إذن نخزنه ونعالجه ونعرضه بس بالقدر اللي تحتاجه الخدمة، ليه وللناس اللي بيشاركه معاهم.',
        'لازم يكون فيه حق رفع ومشاركة كل حاجة بتتضاف.',
      ]],
      ['المساحات المشتركة', [
        'صاحب المساحة هو اللي بيحدد مين يدخل وكل عضو يقدر يعمل إيه. والمحتوى اللي الأعضاء بيضيفوه في مساحة مشتركة بيبان لباقي أعضائها.',
      ]],
      ['MIA وردود الذكاء الاصطناعي', [
        'ردود MIA بيكتبها ذكاء اصطناعي، وممكن تكون ناقصة أو غلط. الأفضل التأكد من أي معلومة مهمة قبل الاعتماد عليها.',
      ]],
      ['خدمات تانية', [
        'التطبيقات المتصلة وروابط GitHub بتفتح خدمات تبع شركات تانية، وليها شروطها وسياسات خصوصيتها. وMultiSpace مش مسؤول عنها.',
      ]],
      ['الحدود', [
        'التخزين ليه حدود ظاهرة جوه البرنامج (زي أقصى حجم للملف الواحد، وإجمالي التخزين لكل حساب). وممكن نعدّل الحدود دي عشان الخدمة تفضل مستقرة.',
      ]],
      ['الخدمة', [
        'بنشتغل عشان MultiSpace يفضل شغال وآمن، بس الخدمة متقدمة "كما هي"، من غير ضمان إنها هتفضل شغالة طول الوقت أو من غير أخطاء. وممكن نضيف مميزات أو نغيرها أو نشيلها.',
        'الأفضل الاحتفاظ بنسخة من أي حاجة مهمة. وفي حدود ما يسمح بيه القانون، MultiSpace مش مسؤول عن أي خسارة غير مباشرة أو ضياع بيانات أو أرباح.',
      ]],
      ['الإيقاف وقفل الحساب', [
        'وقف استخدام MultiSpace متاح في أي وقت. وممكن نوقف أو نقفل أي حساب بيخالف الشروط دي أو بيعرّض الخدمة أو الناس للخطر.',
      ]],
      ['التعديلات على الشروط', [
        'لو غيّرنا الشروط، هنحدّث التاريخ اللي فوق الصفحة. والاستمرار في استخدام MultiSpace بعد التغيير معناه الموافقة على الشروط الجديدة.',
      ]],
    ],
  },
};

function LegalDocument({ doc, otherLink }) {
  const { lang } = useLanguage();
  const ar = lang === 'ar';
  const content = doc[ar ? 'ar' : 'en'];

  return (
    <PublicFrame>
      <main className="mx-auto max-w-[760px] px-5 py-12 sm:px-8 sm:py-16">
        <p className="text-sm text-ink-500 dark:text-ink-400">{ar ? 'آخر تحديث:' : 'Last updated:'} {LAST_UPDATED[ar ? 'ar' : 'en']}</p>
        <h1 className="mt-2 text-[32px] leading-tight font-semibold tracking-[-0.02em] sm:text-[40px]">{content.title}</h1>
        <p className="mt-4 text-[15px] leading-7 text-ink-600 dark:text-ink-300">{content.intro}</p>

        <div className="mt-10 space-y-9">
          {content.sections.map(([heading, paragraphs], i) => (
            <section key={heading} aria-labelledby={`legal-${i}`}>
              <h2 id={`legal-${i}`} className="text-lg font-semibold">{heading}</h2>
              <div className="mt-3 space-y-3 text-[15px] leading-7 text-ink-600 dark:text-ink-300">
                {paragraphs.map((p) => <p key={p.slice(0, 40)}>{p}</p>)}
              </div>
            </section>
          ))}
          <section aria-labelledby="legal-contact">
            <h2 id="legal-contact" className="text-lg font-semibold">{ar ? 'التواصل' : 'Contact'}</h2>
            <p className="mt-3 text-[15px] leading-7 text-ink-600 dark:text-ink-300">
              {CONTACT_EMAIL
                ? <>{ar ? 'لأي سؤال، تواصلوا معنا على:' : 'Questions? Contact us at:'} <a className="font-medium text-brand-700 underline-offset-4 hover:underline dark:text-brand-300" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></>
                : (ar ? 'لأي سؤال عن الصفحة دي، يتم التواصل مع فريق MultiSpace.' : 'For questions about this page, contact the MultiSpace team.')}
            </p>
            <p className="mt-2 text-[15px]">
              <Link to="/contact" className="font-medium text-brand-700 underline-offset-4 hover:underline dark:text-brand-300">{ar ? 'أو إرسال رسالة من صفحة التواصل' : 'Or send a message from the contact page'}</Link>
            </p>
          </section>
        </div>

        <div className="mt-12 border-t border-ink-200 pt-6 text-sm dark:border-ink-800">
          <Link to={otherLink.to} className="font-medium text-brand-700 hover:underline dark:text-brand-300">{ar ? otherLink.ar : otherLink.en}</Link>
        </div>
      </main>
    </PublicFrame>
  );
}

export function PrivacyPage() {
  return <LegalDocument doc={PRIVACY} otherLink={{ to: '/terms', en: 'Read the Terms of Use', ar: 'قراءة شروط الاستخدام' }} />;
}

export function TermsPage() {
  return <LegalDocument doc={TERMS} otherLink={{ to: '/privacy', en: 'Read the Privacy Policy', ar: 'قراءة سياسة الخصوصية' }} />;
}
