import { test, expect, settled, visit, mainText } from '../../e2e/helpers.mjs';
import { admin, user, space, member, task, must, PW } from '../lib.mjs';
export { test, expect, settled, visit, mainText, admin, user, space, member, task, must };
export async function signIn(page, u) { await page.goto('login'); await page.locator('#login-email').fill(u.email); await page.locator('#login-password').fill(PW); await page.locator('button[type="submit"]').click(); await page.waitForURL(/\/app(\/|$|\?)/, { timeout: 30_000 }); await page.getByText('Loading your profile…').waitFor({ state: 'detached', timeout: 20_000 }).catch(() => {}); }
export const note = (t) => { console.log(`   [${test.info().title.slice(0, 8)}] ${t}`); test.info().annotations.push({ type: 'evidence', description: t }); };
export const sessions = async (u) => must(await admin.from('focus_sessions').select('task_id,elapsed_seconds,ended_reason').eq('user_id', u.id).order('created_at'));
export const row = async (id) => must(await admin.from('tasks').select('title,status,estimated_minutes,original_estimated_minutes,focus_seconds').eq('id', id).single());
export const deadline = (d = 2) => { const x = new Date(Date.now() + d * 864e5); const p = (n) => String(n).padStart(2, '0'); return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T18:00`; };
