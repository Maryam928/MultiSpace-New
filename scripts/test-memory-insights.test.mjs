import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMemoryInsights,
  isRetrospectiveQuestion,
  memoryInsightsToPrompt,
} from '../supabase/functions/_shared/memoryInsights.js';

const month = (m, o = {}) => ({ month: m, created: 0, completed: 0, observed: 0, focus_sessions: 0, focus_minutes: 0, ...o });
const base = (o = {}) => ({
  enabled: true,
  status: 'active',
  window: { months: 6, from: '2026-01-01T00:00:00Z', to: '2026-06-15T12:00:00Z', time_zone: 'UTC' },
  coverage: { captured_events: 0, imported_events: 0, first_captured_at: '2026-01-02T00:00:00Z', pauses: 0 },
  monthly: ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'].map((m) => month(m)),
  spaces: [],
  cycle_by_priority: [],
  delays: { completed_with_deadline: 0, completed_late: 0, estimate_increases: 0, estimate_decreases: 0, avg_increase_pct: null, reopened: 0 },
  focus: { sessions: 0, minutes: 0, interrupted: 0, longest_minutes: 0 },
  unfinished: { count: 0, items: [] },
  achievements: [],
  sufficiency: { months_with_activity: 0, completions: 0, enough_for_trends: false },
  ...o,
});
const NOW = new Date('2026-06-15T12:00:00Z');

describe('MIA memory insights', () => {
  it('memory off → no analysis, explicit limit', () => {
    const r = buildMemoryInsights({ enabled: false });
    assert.equal(r.enabled, false);
    assert.equal(r.recommendations.length, 0);
    assert.match(memoryInsightsToPrompt({}, r), /OFF/);
  });

  it('insufficient history → no trends, no recommendations, says why', () => {
    const s = base({
      monthly: base().monthly.map((m, i) => (i === 5 ? { ...m, created: 2, completed: 1 } : m)),
      sufficiency: { months_with_activity: 1, completions: 1, enough_for_trends: false },
    });
    const r = buildMemoryInsights(s, { now: NOW });
    assert.equal(r.observations.length, 0);
    assert.equal(r.recommendations.length, 0);
    assert.ok(r.limits.some((l) => /Not enough history/.test(l)));
  });

  it('reports a completion increase only with evidence for both halves', () => {
    const counts = [1, 1, 2, 4, 4, 4];
    const s = base({
      monthly: base().monthly.map((m, i) => ({ ...m, completed: counts[i], created: counts[i] })),
      sufficiency: { months_with_activity: 6, completions: 16, enough_for_trends: true },
    });
    const r = buildMemoryInsights(s, { now: NOW });
    const o = r.observations.find((x) => /more tasks/.test(x.text));
    assert.ok(o, 'expected an improvement observation');
    assert.match(o.evidence, /4 completion\(s\).*12/);
  });

  it('does not call a small change a trend', () => {
    const counts = [3, 3, 3, 3, 3, 4];
    const s = base({
      monthly: base().monthly.map((m, i) => ({ ...m, completed: counts[i] })),
      sufficiency: { months_with_activity: 6, completions: 19, enough_for_trends: true },
    });
    const r = buildMemoryInsights(s, { now: NOW });
    assert.ok(r.observations.some((x) => /roughly stable/.test(x.text)));
    assert.ok(!r.observations.some((x) => /more tasks|fewer tasks/.test(x.text)));
  });

  it('labels imported history in the evidence', () => {
    const s = base({
      monthly: base().monthly.map((m, i) => ({ ...m, observed: i < 3 ? 2 : 0, completed: i >= 3 ? 4 : 0 })),
      coverage: { ...base().coverage, imported_events: 6 },
      sufficiency: { months_with_activity: 6, completions: 18, enough_for_trends: true },
    });
    const r = buildMemoryInsights(s, { now: NOW });
    assert.ok(r.observations.some((x) => /imported/.test(x.evidence)));
    assert.ok(r.limits.some((l) => /Imported completions/.test(l)));
    assert.match(r.facts[0], /12 completion\(s\) recorded live, 6 imported/);
  });

  it('recommendations need thresholds and carry evidence', () => {
    const s = base({
      delays: { completed_with_deadline: 6, completed_late: 4, estimate_increases: 6, estimate_decreases: 1, avg_increase_pct: 40, reopened: 3 },
      focus: { sessions: 10, minutes: 200, interrupted: 5, longest_minutes: 50 },
      unfinished: { count: 4, items: [{ title: 'A', days_open: 40 }, { title: 'B', days_open: 30 }, { title: 'C', days_open: 20 }] },
    });
    const r = buildMemoryInsights(s, { now: NOW });
    assert.equal(r.recommendations.length, 5);
    for (const rec of r.recommendations) assert.ok(rec.evidence && rec.evidence.length > 10);
    assert.ok(r.recommendations.some((x) => /40%/.test(x.text)));
    assert.ok(r.recommendations.some((x) => /“A”/.test(x.text)));
  });

  it('below thresholds → no recommendation', () => {
    const s = base({
      delays: { completed_with_deadline: 4, completed_late: 4, estimate_increases: 4, estimate_decreases: 0, avg_increase_pct: 80, reopened: 2 },
      focus: { sessions: 7, minutes: 100, interrupted: 7, longest_minutes: 20 },
      unfinished: { count: 2, items: [] },
    });
    assert.equal(buildMemoryInsights(s, { now: NOW }).recommendations.length, 0);
  });

  it('stalled space and faster priority need enough data', () => {
    const s = base({
      spaces: [
        { label: 'Thesis', created: 5, completed: 0, observed: 0, last_at: '2026-04-01T00:00:00Z' },
        { label: 'Work', created: 2, completed: 0, observed: 0, last_at: '2026-03-01T00:00:00Z' },
      ],
      cycle_by_priority: [
        { priority: 2, early_n: 6, early_median_h: 48, late_n: 6, late_median_h: 20 },
        { priority: 3, early_n: 2, early_median_h: 48, late_n: 9, late_median_h: 5 },
      ],
    });
    const r = buildMemoryInsights(s, { now: NOW });
    assert.equal(r.recommendations.filter((x) => /Thesis/.test(x.text)).length, 1);
    assert.ok(!r.recommendations.some((x) => /Work/.test(x.text)));
    assert.ok(r.observations.some((x) => /P2 tasks get done faster/.test(x.text)));
    assert.ok(!r.observations.some((x) => /P3/.test(x.text)));
  });

  it('Arabic output', () => {
    const r = buildMemoryInsights(base(), { lang: 'ar', now: NOW });
    assert.match(r.facts[0], /آخر 6 شهر/);
  });

  it('prompt block is bounded', () => {
    const s = base({ unfinished: { count: 10, items: Array.from({ length: 10 }, (_, i) => ({ title: 'x'.repeat(120) + i, space: 'S', days_open: 20, last_status: 'todo' })) } });
    const text = memoryInsightsToPrompt(s, buildMemoryInsights(s, { now: NOW }), 1500);
    assert.ok(text.length <= 1500);
  });

  it('detects retrospective questions in English and Arabic', () => {
    for (const q of [
      'How have I improved over the last six months?',
      'Which projects did I start but never finish?',
      'What repeatedly slows down my progress?',
      'Which types of tasks have become easier or faster?',
      'How has my focus time changed?',
      'What achievements might I have forgotten?',
      'اتحسنت إزاي في آخر 6 شهور؟',
      'إيه المشاريع اللي بدأتها وماخلصتش؟',
      'إيه اللي بيعطلني دايمًا؟',
    ]) assert.ok(isRetrospectiveQuestion(q), q);
    assert.equal(isRetrospectiveQuestion('Summarize the README file'), false);
  });
});

import { buildWorkStyleInsights, parseIdeas, ideasPromptData } from '../supabase/functions/_shared/memoryInsights.js';

const hours = (map) => Array.from({ length: 24 }, (_, h) => ({ hour: h, completions: map[h]?.c || 0, focus_minutes: map[h]?.f || 0 }));
const days = (map) => Array.from({ length: 7 }, (_, i) => ({ dow: i + 1, completions: map[i + 1] || 0, focus_minutes: 0 }));
const pat = (o = {}) => ({
  enabled: true,
  window: { months: 3 },
  totals: { completions_by_me: 0, focus_sessions: 0, focus_minutes: 0 },
  by_hour: hours({}),
  by_weekday: days({}),
  sessions: [],
  sizes: [],
  recent_titles: [],
  spaces: [],
  ...o,
});

describe('MIA work-style suggestions', () => {
  it('no data → no suggestions, explains what is missing', () => {
    const r = buildWorkStyleInsights(pat());
    assert.equal(r.suggestions.length, 0);
    assert.ok(r.limits.some((l) => /Best time of day/.test(l)));
  });

  it('names the best time only with enough completions and a clear peak', () => {
    const r = buildWorkStyleInsights(pat({
      totals: { completions_by_me: 14, focus_sessions: 0 },
      by_hour: hours({ 9: { c: 4 }, 10: { c: 4 }, 11: { c: 2 }, 15: { c: 2 }, 20: { c: 2 } }),
      by_weekday: days({ 1: 3, 2: 3, 3: 3, 4: 3, 5: 2 }),
    }));
    const s = r.suggestions.find((x) => x.kind === 'time');
    assert.ok(s);
    assert.match(s.text, /late morning/);
    assert.match(s.evidence, /10 of your 14/);
    assert.ok(!r.suggestions.some((x) => x.kind === 'day'), 'no weekday peak → no weekday suggestion');
  });

  it('flat distribution → no time suggestion', () => {
    const map = {};
    for (const h of [6, 10, 13, 16, 19, 22, 2]) map[h] = { c: 2 };
    const r = buildWorkStyleInsights(pat({ totals: { completions_by_me: 14 }, by_hour: hours(map) }));
    assert.ok(!r.suggestions.some((x) => x.kind === 'time'));
  });

  it('session length and task size need enough samples', () => {
    const r = buildWorkStyleInsights(pat({
      totals: { completions_by_me: 0, focus_sessions: 12 },
      sessions: [{ bucket: '15-29', sessions: 6, finished: 5 }, { bucket: '50+', sessions: 6, finished: 2 }],
      sizes: [{ bucket: 's<=30', tasks: 5, median_hours: 6 }, { bucket: 'xl>120', tasks: 4, median_hours: 30 }],
    }));
    assert.ok(r.suggestions.some((x) => x.kind === 'session' && /15–29/.test(x.text)));
    assert.ok(r.suggestions.some((x) => x.kind === 'size'));
    const few = buildWorkStyleInsights(pat({
      totals: { focus_sessions: 5 },
      sessions: [{ bucket: '15-29', sessions: 3, finished: 3 }, { bucket: '50+', sessions: 2, finished: 0 }],
      sizes: [{ bucket: 's<=30', tasks: 3, median_hours: 1 }, { bucket: 'xl>120', tasks: 9, median_hours: 50 }],
    }));
    assert.equal(few.suggestions.length, 0);
  });

  it('Arabic weekday', () => {
    const r = buildWorkStyleInsights(pat({ totals: { completions_by_me: 12 }, by_weekday: days({ 7: 6, 1: 2, 2: 2, 3: 2 }) }), { lang: 'ar' });
    assert.ok(r.suggestions.some((x) => /الحد/.test(x.text)));
  });

  it('parses model ideas safely', () => {
    assert.equal(parseIdeas('no json here'), null);
    const p = parseIdeas('```json\n{"ideas":[{"title":"Study planner","why":"You finished 6 thesis tasks","first_step":"List chapters"},{"title":""}]}\n```');
    assert.equal(p.ideas.length, 1);
    assert.equal(p.ideas[0].title, 'Study planner');
  });

  it('ideas data block is bounded and own-data only', () => {
    const text = ideasPromptData({ unfinished: { items: [{ title: 'Open one' }] } }, pat({ recent_titles: Array.from({ length: 40 }, (_, i) => `t${i}`) }), { suggestions: [] });
    assert.ok(text.length <= 3000);
    assert.ok(text.includes('t19') && !text.includes('t20'));
  });
});
