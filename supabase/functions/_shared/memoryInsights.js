/**
 * MIA Memory insights — turns the bounded `memory_summary` document into
 * facts, observations (with evidence) and recommendations (with evidence).
 *
 * Plain JavaScript with no imports, shared by the mia-chat Edge Function (Deno)
 * and the web app (Vite), and unit-tested with node:test.
 *
 * Principles:
 *  - Facts are counts straight from the summary.
 *  - Observations and recommendations appear ONLY above the thresholds below.
 *    Below them, a "limit" explains what cannot be concluded yet.
 *  - Imported history is always labelled; focus data exists only since activation.
 *  - No motivational filler; every recommendation names its evidence.
 */

export const THRESHOLDS = Object.freeze({
  trendMinMonths: 3,          // months with any activity
  trendMinCompletions: 10,    // completions in the window
  trendMinPerHalf: 3,         // completions in each half compared
  trendMinChange: 0.2,        // 20 % change before calling it a trend
  focusMinSessions: 8,
  focusMinMonths: 2,
  cycleMinPerHalf: 5,
  cycleMinChange: 0.25,
  lateMinWithDeadline: 5,
  lateMinRatio: 0.4,
  estimateMinIncreases: 5,
  estimateMinAvgPct: 25,
  unfinishedMin: 3,
  interruptMinRatio: 0.4,
  reopenedMin: 3,
  stalledMinCreated: 3,
  stalledDays: 30,
});

const RETRO_EN = /\b(improv\w*|progress\w*|over time|history|historical|pattern\w*|slow\w*|habit\w*|trend\w*|focus time|achiev\w*|forg[eo]t\w*|unfinished|never finish\w*|start(ed)? but|easier|faster|last (few |\d+ )?(weeks?|months?|years?)|this year|recommend\w*|retrospective)\b/i;
const RETRO_AR = /(اتحسن|تحسن|تحسّن|تطور|تطوّر|الشهور|شهور|أشهر|اشهر|السنة|تاريخ|نمط|أنماط|انماط|بيعطل|يعطل|بيأخر|بيأخّر|تأخير|إنجاز|انجاز|إنجازات|نسيت|ماخلصتش|ما خلصتش|مخلصتش|لم أنه|ماكملتش|أسهل|اسهل|أسرع|اسرع|وقت التركيز|التركيز|توصي|توصيات|نصيحة|نصايح|اقتراح)/;

/** True when the message asks about the past, patterns or advice based on history. */
export function isRetrospectiveQuestion(message) {
  const m = String(message || '');
  return RETRO_EN.test(m) || RETRO_AR.test(m);
}

const pct = (x) => `${Math.round(x * 100)}%`;
const num = (v) => Number(v) || 0;

function halves(list) {
  const mid = Math.floor(list.length / 2);
  return [list.slice(0, mid), list.slice(list.length - mid)];
}

/**
 * @param {object} summary  result of public.memory_summary
 * @param {{ lang?: 'ar'|'en', now?: Date }} [opts]
 */
export function buildMemoryInsights(summary, { lang = 'en', now = new Date() } = {}) {
  const ar = lang === 'ar';
  const tr = (en, a) => (ar ? a : en);
  const T = THRESHOLDS;

  if (!summary || summary.enabled === false) {
    return {
      enabled: false,
      facts: [],
      observations: [],
      recommendations: [],
      limits: [tr('Personal Memory is off, so there is no history to analyse.', 'ذاكرة MIA مش مفعّلة، فمفيش تاريخ يتحلل.')],
    };
  }

  const facts = [];
  const observations = [];
  const recommendations = [];
  const limits = [];

  const monthly = Array.isArray(summary.monthly) ? summary.monthly : [];
  const cov = summary.coverage || {};
  const suff = summary.sufficiency || {};
  const focus = summary.focus || {};
  const delays = summary.delays || {};
  const unfinished = summary.unfinished || { count: 0, items: [] };
  const spaces = Array.isArray(summary.spaces) ? summary.spaces : [];
  const months = num(summary.window?.months) || monthly.length;

  // ── Facts ─────────────────────────────────────────────────────────────────
  const captured = monthly.reduce((s, m) => s + num(m.completed), 0);
  const imported = monthly.reduce((s, m) => s + num(m.observed), 0);
  const created = monthly.reduce((s, m) => s + num(m.created), 0);
  facts.push(tr(
    `Last ${months} month(s): ${captured} completion(s) recorded live, ${imported} imported from older history, ${created} task(s) created.`,
    `آخر ${months} شهر: ${captured} مهمة مكتملة اتسجلت مباشرة، و${imported} مستوردة من التاريخ القديم، و${created} مهمة اتعملت.`,
  ));
  if (num(focus.sessions) > 0) {
    facts.push(tr(
      `Focus: ${focus.sessions} session(s), ${focus.minutes} minute(s) in total; longest ${focus.longest_minutes} minute(s).`,
      `التركيز: ${focus.sessions} جلسة، إجمالي ${focus.minutes} دقيقة، وأطول جلسة ${focus.longest_minutes} دقيقة.`,
    ));
  }
  if (cov.first_captured_at) {
    facts.push(tr(
      `Live recording started on ${String(cov.first_captured_at).slice(0, 10)}${num(cov.pauses) ? `, paused ${cov.pauses} time(s) since` : ''}.`,
      `التسجيل المباشر بدأ يوم ${String(cov.first_captured_at).slice(0, 10)}${num(cov.pauses) ? `، واتوقف مؤقتًا ${cov.pauses} مرة من ساعتها` : ''}.`,
    ));
  }
  const ach = Array.isArray(summary.achievements) ? summary.achievements : [];
  if (ach.length) {
    facts.push(tr('Completed more than 30 days ago: ', 'حاجات خلصت من أكتر من 30 يوم: ')
      + ach.slice(0, 5).map((a) => `“${a.title}” (${String(a.at).slice(0, 10)}${a.source === 'imported' ? tr(', imported', '، مستوردة') : ''})`).join('، '));
  }

  // ── Completion trend ──────────────────────────────────────────────────────
  const enoughTrend = Boolean(suff.enough_for_trends)
    && num(suff.months_with_activity) >= T.trendMinMonths
    && num(suff.completions) >= T.trendMinCompletions;
  if (enoughTrend && monthly.length >= 2) {
    const [early, late] = halves(monthly);
    const e = early.reduce((s, m) => s + num(m.completed) + num(m.observed), 0);
    const l = late.reduce((s, m) => s + num(m.completed) + num(m.observed), 0);
    if (e >= T.trendMinPerHalf && l >= T.trendMinPerHalf) {
      const change = (l - e) / e;
      const evidence = tr(
        `${e} completion(s) in ${early[0].month}…${early[early.length - 1].month} vs ${l} in ${late[0].month}…${late[late.length - 1].month}${imported ? ' (includes imported history)' : ''}.`,
        `${e} مهمة مكتملة في ${early[0].month}…${early[early.length - 1].month} مقابل ${l} في ${late[0].month}…${late[late.length - 1].month}${imported ? ' (فيها تاريخ مستورد)' : ''}.`,
      );
      if (Math.abs(change) >= T.trendMinChange) {
        observations.push({
          text: change > 0
            ? tr(`You complete more tasks than before (+${pct(change)}).`, `عدد المهام المكتملة زاد عن الأول (+${pct(change)}).`)
            : tr(`You complete fewer tasks than before (${pct(change)}).`, `عدد المهام المكتملة قلّ عن الأول (${pct(change)}).`),
          evidence,
        });
      } else {
        observations.push({ text: tr('Your completion rate is roughly stable.', 'معدل إنجازك تقريبًا ثابت.'), evidence });
      }
    } else {
      limits.push(tr('Each half of the period needs at least 3 completions to compare.', 'كل نص من الفترة محتاج 3 مهام مكتملة على الأقل عشان نقارن.'));
    }
  } else {
    limits.push(tr(
      `Not enough history for trends yet: ${num(suff.months_with_activity)} month(s) with activity and ${num(suff.completions)} completion(s); at least ${T.trendMinMonths} months and ${T.trendMinCompletions} completions are needed.`,
      `التاريخ مش كفاية لسه لاستنتاج اتجاه: ${num(suff.months_with_activity)} شهر فيه نشاط و${num(suff.completions)} مهمة مكتملة؛ محتاجين ${T.trendMinMonths} شهور و${T.trendMinCompletions} مهام على الأقل.`,
    ));
  }

  // ── Focus trend (live data only) ──────────────────────────────────────────
  const since = cov.first_captured_at ? String(cov.first_captured_at).slice(0, 7) : null;
  const focusMonths = since ? monthly.filter((m) => m.month >= since) : [];
  if (num(focus.sessions) >= T.focusMinSessions && focusMonths.length >= T.focusMinMonths) {
    const [early, late] = halves(focusMonths);
    const e = early.reduce((s, m) => s + num(m.focus_minutes), 0);
    const l = late.reduce((s, m) => s + num(m.focus_minutes), 0);
    if (e > 0) {
      const change = (l - e) / e;
      const evidence = tr(`${e} focus minute(s) in the earlier months vs ${l} in the later months (since recording started).`,
        `${e} دقيقة تركيز في الشهور الأولى مقابل ${l} في الشهور الأخيرة (من ساعة بداية التسجيل).`);
      observations.push({
        text: Math.abs(change) < T.trendMinChange
          ? tr('Your focus time is roughly stable.', 'وقت تركيزك تقريبًا ثابت.')
          : change > 0
            ? tr(`Your focus time went up (+${pct(change)}).`, `وقت تركيزك زاد (+${pct(change)}).`)
            : tr(`Your focus time went down (${pct(change)}).`, `وقت تركيزك قلّ (${pct(change)}).`),
        evidence,
      });
    }
  } else {
    limits.push(tr(
      `Focus history is too short for a trend (${num(focus.sessions)} session(s); ${T.focusMinSessions}+ over ${T.focusMinMonths}+ months needed). Focus before activation is not available.`,
      `تاريخ التركيز قصير على استنتاج اتجاه (${num(focus.sessions)} جلسة؛ محتاجين ${T.focusMinSessions}+ على ${T.focusMinMonths}+ شهور). التركيز قبل التفعيل مش متاح.`,
    ));
  }

  // ── Faster / slower task types (by priority) ──────────────────────────────
  for (const c of summary.cycle_by_priority || []) {
    if (num(c.early_n) >= T.cycleMinPerHalf && num(c.late_n) >= T.cycleMinPerHalf && num(c.early_median_h) > 0) {
      const change = (num(c.late_median_h) - num(c.early_median_h)) / num(c.early_median_h);
      if (Math.abs(change) >= T.cycleMinChange) {
        observations.push({
          text: change < 0
            ? tr(`P${c.priority} tasks get done faster now.`, `مهام الأولوية ${c.priority} بقت بتخلص أسرع.`)
            : tr(`P${c.priority} tasks take longer now.`, `مهام الأولوية ${c.priority} بقت بتاخد وقت أطول.`),
          evidence: tr(
            `Median time from creation to completion: ${c.early_median_h} h (${c.early_n} tasks) → ${c.late_median_h} h (${c.late_n} tasks).`,
            `متوسط (الوسيط) الوقت من الإنشاء للإكمال: ${c.early_median_h} ساعة (${c.early_n} مهمة) ← ${c.late_median_h} ساعة (${c.late_n} مهمة).`,
          ),
        });
      }
    }
  }

  // ── Spaces ────────────────────────────────────────────────────────────────
  const nowMs = now.getTime();
  for (const s of spaces) {
    const done = num(s.completed) + num(s.observed);
    const idleDays = s.last_at ? Math.floor((nowMs - new Date(s.last_at).getTime()) / 86400000) : 0;
    if (num(s.created) >= T.stalledMinCreated && done === 0 && idleDays >= T.stalledDays) {
      recommendations.push({
        text: tr(`Decide what to do with “${s.label}”: finish one task there, or archive it.`, `"${s.label}" محتاجة قرار: إكمال مهمة واحدة فيها، أو أرشفتها.`),
        evidence: tr(`${s.created} task(s) created there, none completed, no activity for ${idleDays} days.`,
          `اتعمل فيها ${s.created} مهمة، ومفيش ولا واحدة خلصت، ومفيش نشاط من ${idleDays} يوم.`),
      });
    }
  }
  if (spaces.length >= 2) {
    const top = [...spaces].sort((a, b) => (num(b.completed) + num(b.observed)) - (num(a.completed) + num(a.observed)))[0];
    const topDone = num(top.completed) + num(top.observed);
    if (topDone > 0) {
      facts.push(tr(`Most completions: “${top.label}” (${topDone}).`, `أكتر مساحة فيها إنجاز: "${top.label}" (${topDone}).`));
    }
  }

  // ── Recommendations from repeated slow-downs ──────────────────────────────
  const withDeadline = num(delays.completed_with_deadline);
  const late = num(delays.completed_late);
  if (withDeadline >= T.lateMinWithDeadline && late / withDeadline >= T.lateMinRatio) {
    recommendations.push({
      text: tr('Split tasks that have deadlines into smaller steps and start them earlier.', 'تقسيم المهام اللي ليها ميعاد تسليم لخطوات أصغر، والبدء فيها بدري.'),
      evidence: tr(`${late} of ${withDeadline} tasks with a deadline were completed after it.`, `${late} من ${withDeadline} مهمة ليها ميعاد تسليم خلصت بعد معادها.`),
    });
  }
  const inc = num(delays.estimate_increases);
  if (inc >= T.estimateMinIncreases && num(delays.avg_increase_pct) >= T.estimateMinAvgPct && inc > num(delays.estimate_decreases)) {
    recommendations.push({
      text: tr(`Add about ${delays.avg_increase_pct}% to your first estimates.`, `زيادة حوالي ${delays.avg_increase_pct}% على تقديراتك الأولى.`),
      evidence: tr(`You raised an estimate ${inc} time(s) by ${delays.avg_increase_pct}% on average, and lowered one ${num(delays.estimate_decreases)} time(s).`,
        `التقدير اترفع ${inc} مرة بمتوسط ${delays.avg_increase_pct}%، واتنزّل ${num(delays.estimate_decreases)} مرة.`),
    });
  }
  if (num(unfinished.count) >= T.unfinishedMin) {
    const names = (unfinished.items || []).slice(0, 3).map((u) => `“${u.title || tr('untitled', 'من غير اسم')}”`).join('، ');
    recommendations.push({
      text: tr(`Review your oldest open tasks and finish, reschedule or cancel them: ${names}.`, `مراجعة أقدم مهامك المفتوحة: إكمالها أو تغيير معادها أو إلغاؤها: ${names}.`),
      evidence: tr(`${unfinished.count} task(s) you created are still open after more than 14 days.`, `${unfinished.count} مهمة من إنشائك لسه مفتوحة بعد أكتر من 14 يوم.`),
    });
  }
  const sessions = num(focus.sessions);
  if (sessions >= T.focusMinSessions && num(focus.interrupted) / sessions >= T.interruptMinRatio) {
    recommendations.push({
      text: tr('Try shorter focus sessions, or remove the usual interruption before starting.', 'جلسات تركيز أقصر، أو التخلص من سبب المقاطعة المعتاد قبل البداية.'),
      evidence: tr(`${focus.interrupted} of ${sessions} focus sessions were stopped, skipped or switched before the end.`,
        `${focus.interrupted} من ${sessions} جلسة تركيز اتوقفت أو اتخطت أو اتغيرت قبل ما تخلص.`),
    });
  }
  if (num(delays.reopened) >= T.reopenedMin) {
    recommendations.push({
      text: tr('Write a short “done means…” checklist before marking tasks complete.', 'قايمة صغيرة لمعنى "خلصت" قبل تعليم المهمة كمكتملة.'),
      evidence: tr(`${delays.reopened} completed task(s) were reopened.`, `${delays.reopened} مهمة مكتملة اتفتحت تاني.`),
    });
  }

  if (num(unfinished.count) > 0 && num(unfinished.count) < T.unfinishedMin) {
    facts.push(tr(`${unfinished.count} of your tasks have been open for more than 14 days.`, `${unfinished.count} من مهامك مفتوحة من أكتر من 14 يوم.`));
  }
  if (num(cov.imported_events) > 0) {
    limits.push(tr('Imported completions do not say who completed them, and older ones may use an approximate date.',
      'المهام المستوردة مش معروف مين خلّصها، والقديمة منها ممكن تاريخها يكون تقريبي.'));
  }
  if (num(cov.pauses) > 0) {
    limits.push(tr('Recording was paused at times; nothing was recorded during pauses.', 'التسجيل اتوقف مؤقتًا في أوقات؛ ومفيش حاجة اتسجلت فيها.'));
  }
  if (spaces.some((s) => s.access_lost)) {
    limits.push(tr('Some spaces are shown as “Shared space” because you no longer have access; other members’ details were removed.',
      'بعض المساحات ظاهرة كـ "مساحة مشتركة" لأن الصلاحية راحت، وتفاصيل الأعضاء التانيين اتشالت.'));
  }

  return { enabled: true, facts, observations, recommendations, limits };
}

/** Compact text block for the model (bounded size). */
export function memoryInsightsToPrompt(summary, insights, maxChars = 3500) {
  if (!insights.enabled) {
    return 'Personal Memory is OFF for this user. You have no history. If they ask about the past, say so and that they can enable it in Settings → MIA memory. Do not guess.';
  }
  const lines = [];
  lines.push(`Window: ${summary.window?.from?.slice?.(0, 10) ?? ''} → ${summary.window?.to?.slice?.(0, 10) ?? ''} (${summary.window?.time_zone ?? 'UTC'})`);
  lines.push('Monthly (created / completed live / completed imported / focus min):');
  for (const m of summary.monthly || []) {
    lines.push(`  ${m.month}: ${m.created} / ${m.completed} / ${m.observed} / ${m.focus_minutes}`);
  }
  const sec = (title, items, map) => {
    lines.push(`${title}:`);
    if (!items.length) lines.push('  (none)');
    for (const it of items) lines.push(`  - ${map(it)}`);
  };
  sec('FACTS', insights.facts, (f) => f);
  sec('OBSERVATIONS', insights.observations, (o) => `${o.text} [evidence: ${o.evidence}]`);
  sec('RECOMMENDATIONS', insights.recommendations, (r) => `${r.text} [evidence: ${r.evidence}]`);
  sec('LIMITS (say these when relevant; do not conclude beyond them)', insights.limits, (l) => l);
  const unf = summary.unfinished?.items || [];
  if (unf.length) {
    lines.push('Open tasks older than 14 days (title · space · days open · status):');
    for (const u of unf) lines.push(`  - ${u.title || 'untitled'} · ${u.space || ''} · ${u.days_open} · ${u.last_status}`);
  }
  let text = lines.join('\n');
  if (text.length > maxChars) text = `${text.slice(0, maxChars - 1)}…`;
  return text;
}

// ── Work style ("For you") — from public.memory_work_patterns ───────────────

export const STYLE_THRESHOLDS = Object.freeze({
  timeMinCompletions: 12,     // own exact-time completions before naming a best time
  timeMinShare: 0.35,         // the best time block holds ≥ 35 % of them
  focusMinSessions: 8,
  dayMinCompletions: 12,
  dayMinShare: 0.3,
  sessionMinPerBucket: 4,
  sessionMinGap: 0.2,         // 20 points better finish rate
  sizeMinPerBucket: 4,
  sizeMinRatio: 2,            // large tasks take ≥ 2× longer than small ones
});

const BLOCKS = [
  { from: 5, to: 9, en: 'early morning (5–9)', ar: 'الصبح بدري (5–9)' },
  { from: 9, to: 12, en: 'late morning (9–12)', ar: 'الصبح (9–12)' },
  { from: 12, to: 15, en: 'early afternoon (12–3 pm)', ar: 'الضهر (12–3)' },
  { from: 15, to: 18, en: 'late afternoon (3–6 pm)', ar: 'العصر (3–6)' },
  { from: 18, to: 21, en: 'evening (6–9 pm)', ar: 'بالليل (6–9)' },
  { from: 21, to: 24, en: 'late evening (9 pm–12)', ar: 'آخر الليل (9–12)' },
  { from: 0, to: 5, en: 'after midnight (12–5 am)', ar: 'بعد نص الليل (12–5)' },
];
const DAYS = {
  en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  ar: ['الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت', 'الحد'],
};
const SESSION_LABEL = { '<15': '<15', '15-29': '15–29', '30-49': '30–49', '50+': '50+' };

function bestBlock(byHour, field) {
  const blocks = BLOCKS.map((b) => ({
    ...b,
    v: (byHour || []).filter((h) => h.hour >= b.from && h.hour < b.to).reduce((s, h) => s + num(h[field]), 0),
  }));
  const total = blocks.reduce((s, b) => s + b.v, 0);
  const top = blocks.reduce((a, b) => (b.v > a.v ? b : a), blocks[0]);
  return { top, total };
}

/**
 * Work-style suggestions with evidence. Nothing is suggested below the thresholds.
 * @param {object} patterns result of public.memory_work_patterns
 */
export function buildWorkStyleInsights(patterns, { lang = 'en' } = {}) {
  const ar = lang === 'ar';
  const tr = (en, a) => (ar ? a : en);
  const T = STYLE_THRESHOLDS;
  if (!patterns || patterns.enabled === false) {
    return { enabled: false, suggestions: [], limits: [tr('Personal Memory is off.', 'ذاكرة MIA مش مفعّلة.')] };
  }
  const suggestions = [];
  const limits = [];
  const totals = patterns.totals || {};
  const months = num(patterns.window?.months);
  const done = num(totals.completions_by_me);

  // Best time to get things done
  if (done >= T.timeMinCompletions) {
    const { top, total } = bestBlock(patterns.by_hour, 'completions');
    if (total && top.v / total >= T.timeMinShare) {
      suggestions.push({
        kind: 'time',
        text: tr(`Plan your hardest tasks for the ${top.en}.`, `أصعب مهامك الأفضل تكون في ${top.ar}.`),
        evidence: tr(`${top.v} of your ${total} completions in the last ${months} month(s) happened then.`,
          `${top.v} من ${total} مهمة مكتملة في آخر ${months} شهر كانت في الوقت ده.`),
      });
    }
  } else {
    limits.push(tr(`Best time of day: needs ${T.timeMinCompletions}+ tasks you completed yourself (now ${done}).`,
      `أحسن وقت في اليوم: محتاجين ${T.timeMinCompletions}+ مهمة مكتملة بنفسك (دلوقتي ${done}).`));
  }

  // Best time to focus
  const sessions = num(totals.focus_sessions);
  if (sessions >= T.focusMinSessions) {
    const { top, total } = bestBlock(patterns.by_hour, 'focus_minutes');
    if (total && top.v / total >= T.timeMinShare) {
      suggestions.push({
        kind: 'focus_time',
        text: tr(`Book focus sessions in the ${top.en}.`, `جلسات التركيز الأفضل تكون في ${top.ar}.`),
        evidence: tr(`${top.v} of your ${total} focus minutes were then.`, `${top.v} من ${total} دقيقة تركيز كانت في الوقت ده.`),
      });
    }
  }

  // Strongest weekday
  if (done >= T.dayMinCompletions) {
    const days = patterns.by_weekday || [];
    const top = days.reduce((a, b) => (num(b.completions) > num(a.completions) ? b : a), days[0] || { completions: 0 });
    if (top && num(top.completions) / done >= T.dayMinShare) {
      const name = (ar ? DAYS.ar : DAYS.en)[num(top.dow) - 1];
      suggestions.push({
        kind: 'day',
        text: tr(`Keep ${name} for the work that matters most.`, `يوم ${name} الأفضل يكون للشغل الأهم.`),
        evidence: tr(`${top.completions} of ${done} completions were on ${name}s.`, `${top.completions} من ${done} مهمة خلصت يوم ${name}.`),
      });
    }
  }

  // Session length that you finish
  const buckets = (patterns.sessions || []).filter((b) => num(b.sessions) >= T.sessionMinPerBucket)
    .map((b) => ({ ...b, rate: num(b.finished) / num(b.sessions) }));
  if (buckets.length >= 2) {
    const best = buckets.reduce((a, b) => (b.rate > a.rate ? b : a));
    const worst = buckets.reduce((a, b) => (b.rate < a.rate ? b : a));
    if (best.rate - worst.rate >= T.sessionMinGap) {
      suggestions.push({
        kind: 'session',
        text: tr(`Use ${SESSION_LABEL[best.bucket]}-minute focus sessions.`, `جلسات تركيز ${SESSION_LABEL[best.bucket]} دقيقة هي الأنسب.`),
        evidence: tr(
          `You finish ${pct(best.rate)} of ${SESSION_LABEL[best.bucket]}-minute sessions vs ${pct(worst.rate)} of ${SESSION_LABEL[worst.bucket]}-minute ones.`,
          `نسبة الإكمال ${pct(best.rate)} في جلسات الـ ${SESSION_LABEL[best.bucket]} دقيقة، مقابل ${pct(worst.rate)} من جلسات الـ ${SESSION_LABEL[worst.bucket]} دقيقة.`,
        ),
      });
    }
  } else if (sessions > 0) {
    limits.push(tr(`Best session length: needs ${T.sessionMinPerBucket}+ sessions in at least two lengths.`,
      `أنسب طول للجلسة: محتاجين ${T.sessionMinPerBucket}+ جلسات في طولين مختلفين على الأقل.`));
  }

  // Task size
  const sizes = Object.fromEntries((patterns.sizes || []).map((s) => [s.bucket, s]));
  const small = sizes['s<=30'];
  const large = sizes['xl>120'] || sizes['l61-120'];
  if (small && large && num(small.tasks) >= T.sizeMinPerBucket && num(large.tasks) >= T.sizeMinPerBucket
      && num(small.median_hours) > 0 && num(large.median_hours) / num(small.median_hours) >= T.sizeMinRatio) {
    suggestions.push({
      kind: 'size',
      text: tr('Split big tasks into pieces of about 30 minutes.', 'تقسيم المهام الكبيرة لحتت حوالي 30 دقيقة.'),
      evidence: tr(
        `Tasks estimated ≤30 min take ${small.median_hours} h from creation to done (median, ${small.tasks} tasks); bigger ones take ${large.median_hours} h (${large.tasks} tasks).`,
        `المهام اللي تقديرها 30 دقيقة أو أقل بتخلص في ${small.median_hours} ساعة من إنشائها (الوسيط، ${small.tasks} مهمة)، والأكبر بتاخد ${large.median_hours} ساعة (${large.tasks} مهمة).`,
      ),
    });
  }

  return { enabled: true, suggestions, limits };
}

/** Short, bounded data block used when the user asks MIA for ideas. */
export function ideasPromptData(summary, patterns, styleInsights) {
  const titles = (patterns?.recent_titles || []).slice(0, 20).map((t) => `- ${String(t).slice(0, 80)}`);
  const open = (summary?.unfinished?.items || []).slice(0, 8).map((u) => `- ${String(u.title || '').slice(0, 80)}`);
  const spaces = (patterns?.spaces || []).map((s) => `${s.label} (${s.completions})`).join(', ');
  const style = (styleInsights?.suggestions || []).map((s) => `- ${s.text} [${s.evidence}]`);
  return [
    'Recently completed by the user:', ...(titles.length ? titles : ['- (none)']),
    'Still open for 14+ days:', ...(open.length ? open : ['- (none)']),
    `Spaces with completions: ${spaces || '(none)'}`,
    'Measured work style:', ...(style.length ? style : ['- (not enough data)']),
  ].join('\n').slice(0, 3000);
}

/** Parses the model's JSON answer for ideas; tolerant of ```json fences. */
export function parseIdeas(text) {
  const raw = String(text || '').replace(/```(?:json)?/gi, '').trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const obj = JSON.parse(raw.slice(start, end + 1));
    const clip = (s, n) => String(s || '').trim().slice(0, n);
    const ideas = (Array.isArray(obj.ideas) ? obj.ideas : []).slice(0, 3)
      .map((i) => ({ title: clip(i.title, 120), why: clip(i.why, 300), first_step: clip(i.first_step, 200) }))
      .filter((i) => i.title && i.why);
    return ideas.length ? { ideas } : null;
  } catch {
    return null;
  }
}
