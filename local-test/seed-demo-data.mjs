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
  },
};
