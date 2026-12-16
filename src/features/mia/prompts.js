/**
 * Suggested first prompts per space type. Configuration only: the assistant itself is the
 * same everywhere; its behaviour per type comes from the server-side persona.
 */
const PROMPTS = {
  all: {
    en: [
      'Plan my day across all my spaces',
      'Which space needs my attention first?',
      'What’s overdue in any of my spaces?',
      'Do any deadlines clash this week?',
    ],
    ar: [
      'خططلي يومي على كل مساحاتي',
      'أنهي مساحة محتاجة اهتمامي الأول؟',
      'إيه المتأخر في أي مساحة من مساحاتي؟',
      'فيه مواعيد بتتعارض مع بعض الأسبوع ده؟',
    ],
  },
  study: {
    en: [
      'What should I study first based on my deadlines?',
      'Make a study plan for this week from my tasks',
      'Explain a concept to me step by step',
      'Give me 5 practice questions on my current topic',
    ],
    ar: [
      'أذاكر إيه الأول حسب المواعيد النهائية؟',
      'اعملي خطة مذاكرة للأسبوع ده من مهامي',
      'اشرحلي مفهوم خطوة بخطوة',
      'اديني 5 أسئلة تدريب على الموضوع اللي بذاكره',
    ],
  },
  coding: {
    en: [
      'Summarize the state of my projects and versions',
      'Review a piece of code I’ll paste',
      'Help me find the bug in this error',
      'Which coding task should I tackle next?',
    ],
    ar: [
      'لخّصلي حالة المشاريع والإصدارات',
      'راجعي كود هبعتهولك',
      'ساعدني ألاقي سبب الخطأ ده',
      'أشتغل على أنهي مهمة برمجة بعد كده؟',
    ],
  },
  work: {
    en: [
      'Prioritize my open tasks for today',
      'Draft a short status update email from my tasks',
      'What’s overdue and what should I do about it?',
      'Plan my week around these deadlines',
    ],
    ar: [
      'رتّبلي أولويات مهامي النهارده',
      'اكتبلي إيميل قصير بآخر التحديثات من مهامي',
      'إيه المتأخر وأعمل فيه إيه؟',
      'نظّملي الأسبوع حسب المواعيد دي',
    ],
  },
  personal: {
    en: [
      'Help me plan my day',
      'Which of my tasks matter most this week?',
      'Break a big goal into small steps',
      'Suggest a simple routine I can stick to',
    ],
    ar: [
      'ساعدني أخطط ليومي',
      'أنهي مهامي أهم الأسبوع ده؟',
      'قسّملي هدف كبير لخطوات صغيرة',
      'اقترحلي روتين بسيط أقدر ألتزم بيه',
    ],
  },
  custom: {
    en: [
      'Give me an overview of this space',
      'What should I focus on next?',
      'What’s overdue or coming up soon?',
      'How could I organize this space better?',
    ],
    ar: [
      'اديني نظرة عامة على المساحة دي',
      'أركّز على إيه بعد كده؟',
      'إيه المتأخر أو اللي ميعاده قرب؟',
      'إزاي أنظّم المساحة دي أحسن؟',
    ],
  },
};

export function suggestedPrompts(type, lang) {
  const set = PROMPTS[type] || PROMPTS.custom;
  return set[lang === 'ar' ? 'ar' : 'en'];
}
