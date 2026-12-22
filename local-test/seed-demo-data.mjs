// Fictional demo accounts for the landing-page shots (local test stack only).
export const DEMO = {
  en: {
    email: 'demo.en@multispace.test', name: 'Sara', lang: 'en',
    spaces: [
      { key: 'thesis', name: 'Graduation Project', type: 'study', color: 'violet', description: 'Research, chapters and the final defense.' },
      { key: 'client', name: 'Client Website', type: 'work', color: 'blue', description: 'Design and launch for a small bakery.' },
      { key: 'home', name: 'Home & Health', type: 'personal', color: 'emerald', description: 'Bills, workouts and weekly plans.' },
      { key: 'app', name: 'Mobile App', type: 'coding', color: 'amber', description: 'Side project: a habit tracker.' },
    ],
    tasks: [
      ['thesis', 'Write chapter 3 draft', 'in_progress', 1, 1], ['thesis', 'Meet supervisor', 'todo', 2, 2], ['thesis', 'Collect survey results', 'done', 2, -2],
      ['thesis', 'Literature review notes', 'done', 3, -4], ['client', 'Homepage design review', 'todo', 1, 0], ['client', 'Send invoice', 'done', 2, -1],
      ['client', 'Menu page layout', 'in_progress', 3, 3], ['home', 'Pay electricity bill', 'todo', 2, 4], ['home', 'Morning run', 'done', 4, 0],
      ['home', 'Plan weekly meals', 'done', 4, -3], ['app', 'Fix login screen', 'todo', 2, 5], ['app', 'Add streak counter', 'done', 3, -5],
    ],
    // The dashboard's "Next event" card; every task of its space prepares for it.
    event: { space: 'thesis', title: 'Project progress presentation', type: 'presentation', location: 'Main hall', days: 3, hour: 11, minutes: 60 },
    // Files, a journey and a chat for the landing page's promo film.
    extra: {
      files: [
        ['thesis', 'Chapter 3 draft.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 412, 'Documents'],
        ['thesis', 'Survey results.pdf', 'application/pdf', 1280, 'Documents'],
        ['client', 'Homepage mockup.png', 'image/png', 2350, 'Design'],
        ['client', 'Invoice December.pdf', 'application/pdf', 96, 'Finance'],
        ['home', 'Weekly meal plan.pdf', 'application/pdf', 210, 'General'],
        ['app', 'App icon.png', 'image/png', 640, 'Design'],
      ],
      journey: {
        space: 'thesis', title: 'Finish the graduation project', description: 'From research to the final defense.', days: 60,
        milestones: [['Choose the topic', 'completed', 100, -40], ['Literature review', 'completed', 100, -10], ['Write chapters 3 and 4', 'in_progress', 55, 20], ['Final defense', 'not_started', 0, 60]],
      },
      vault: {
        space: 'app', name: 'Habit Tracker', description: 'React Native app that keeps daily streaks.', language: 'TypeScript',
        versions: [['v0.1.0', 'First prototype: habits list'], ['v0.2.0', 'Streak counter and reminders'], ['v0.3.0', 'New login screen and dark mode']],
      },
      // Four in one Space and four in another, so the page shows two full rows of cards.
      apps: [
        ['client', 'Figma', 'https://figma.com', 'violet'], ['client', 'Notion', 'https://notion.so', 'amber'],
        ['client', 'Google Drive', 'https://drive.google.com', 'emerald'], ['client', 'Slack', 'https://slack.com', 'fuchsia'],
        ['app', 'GitHub', 'https://github.com', 'slate'], ['app', 'Trello', 'https://trello.com', 'ocean'],
        ['app', 'Canva', 'https://canva.com', 'teal'], ['app', 'Gmail', 'https://mail.google.com', 'coral'],
      ],
      friend: {
        email: 'demo.en.friend@multispace.test', name: 'Nour',
        messages: [[true, 'Hi! Did you get a chance to look at the survey results?'], [false, 'Yes, they are in the Graduation Project files now.'], [true, 'Great, I will add my notes before the meeting.'], [false, 'Perfect, see you on Thursday.']],
      },
    },
  },
  ar: {
    email: 'demo.ar@multispace.test', name: 'سارة', lang: 'ar',
    spaces: [
      { key: 'thesis', name: 'مشروع التخرج', type: 'study', color: 'violet', description: 'البحث والفصول والمناقشة النهائية.' },
      { key: 'client', name: 'موقع لعميل', type: 'work', color: 'blue', description: 'تصميم وإطلاق موقع لمخبز صغير.' },
      { key: 'home', name: 'البيت والصحة', type: 'personal', color: 'emerald', description: 'الفواتير والرياضة وخطة الأسبوع.' },
      { key: 'app', name: 'تطبيق موبايل', type: 'coding', color: 'amber', description: 'مشروع جانبي لمتابعة العادات.' },
    ],
    tasks: [
      ['thesis', 'كتابة مسودة الفصل الثالث', 'in_progress', 1, 1], ['thesis', 'مقابلة المشرف', 'todo', 2, 2], ['thesis', 'جمع نتائج الاستبيان', 'done', 2, -2],
      ['thesis', 'ملاحظات الدراسات السابقة', 'done', 3, -4], ['client', 'مراجعة تصميم الصفحة الرئيسية', 'todo', 1, 0], ['client', 'إرسال الفاتورة', 'done', 2, -1],
      ['client', 'تنسيق صفحة المنيو', 'in_progress', 3, 3], ['home', 'دفع فاتورة الكهرباء', 'todo', 2, 4], ['home', 'جري الصبح', 'done', 4, 0],
      ['home', 'تخطيط أكل الأسبوع', 'done', 4, -3], ['app', 'إصلاح شاشة الدخول', 'todo', 2, 5], ['app', 'إضافة عدّاد الأيام المتتالية', 'done', 3, -5],
    ],
    event: { space: 'thesis', title: 'عرض تقدّم المشروع', type: 'presentation', location: 'القاعة الرئيسية', days: 3, hour: 11, minutes: 60 },
    extra: {
      files: [
        ['thesis', 'مسودة الفصل الثالث.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 412, 'Documents'],
        ['thesis', 'نتائج الاستبيان.pdf', 'application/pdf', 1280, 'Documents'],
        ['client', 'تصميم الصفحة الرئيسية.png', 'image/png', 2350, 'Design'],
        ['client', 'فاتورة ديسمبر.pdf', 'application/pdf', 96, 'Finance'],
        ['home', 'خطة أكل الأسبوع.pdf', 'application/pdf', 210, 'General'],
        ['app', 'أيقونة التطبيق.png', 'image/png', 640, 'Design'],
      ],
      journey: {
        space: 'thesis', title: 'إنهاء مشروع التخرج', description: 'من البحث لحد المناقشة النهائية.', days: 60,
        milestones: [['اختيار الموضوع', 'completed', 100, -40], ['الدراسات السابقة', 'completed', 100, -10], ['كتابة الفصلين التالت والرابع', 'in_progress', 55, 20], ['المناقشة النهائية', 'not_started', 0, 60]],
      },
      vault: {
        space: 'app', name: 'متابعة العادات', description: 'تطبيق موبايل بيحسب الأيام المتتالية لكل عادة.', language: 'TypeScript',
        versions: [['v0.1.0', 'أول نموذج: قائمة العادات'], ['v0.2.0', 'عدّاد الأيام والتنبيهات'], ['v0.3.0', 'شاشة دخول جديدة والوضع الداكن']],
      },
      // Four in one Space and four in another, so the page shows two full rows of cards.
      apps: [
        ['client', 'Figma', 'https://figma.com', 'violet'], ['client', 'Notion', 'https://notion.so', 'amber'],
        ['client', 'Google Drive', 'https://drive.google.com', 'emerald'], ['client', 'Slack', 'https://slack.com', 'fuchsia'],
        ['app', 'GitHub', 'https://github.com', 'slate'], ['app', 'Trello', 'https://trello.com', 'ocean'],
        ['app', 'Canva', 'https://canva.com', 'teal'], ['app', 'Gmail', 'https://mail.google.com', 'coral'],
      ],
      friend: {
        email: 'demo.ar.friend@multispace.test', name: 'نور',
        messages: [[true, 'أهلًا! لحقت تبص على نتائج الاستبيان؟'], [false, 'أيوه، موجودة دلوقتي في ملفات مشروع التخرج.'], [true, 'تمام، هضيف ملاحظاتي قبل الاجتماع.'], [false, 'حلو جدًا، نتقابل يوم الخميس.']],
      },
    },
  },
};
