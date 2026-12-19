// Journeys, notes, Code Vault, files→task, accounts: service-level checks with the real app modules.
import { admin, anon, user, space, member, task, must, check, res, e, summary, appModules, PW } from './lib.mjs';
const A = await user('a6'); const B = await user('b6'); const ws = await space(A, 'S6'); await member(ws, B, 'editor');
const app = await appModules(A);
const realFetch = globalThis.fetch; const RealDate = Date;
const failOn = async (method, part, fn) => { let hits = 0; globalThis.fetch = (u, o) => { const url = String(u?.url || u); const m = (o?.method || u?.method || 'GET').toUpperCase(); if (m === method && url.includes(part)) { hits++; return Promise.reject(new TypeError('Failed to fetch')); } return realFetch(u, o); }; try { const r = await fn(); return { r, hits }; } finally { globalThis.fetch = realFetch; } };
const J = await app.load('/src/services/journey.service.js');
await check('J-07', 'a check-in saved at 00:30 in Cairo is dated with the Cairo day', async () => {
  const j = must(await A.c.from('journeys').insert({ user_id: A.id, title: 'J7' }).select().single());
  const at = RealDate.parse('2026-12-19T22:30:00Z'); // = 20 December 00:30 in Cairo
  class D extends RealDate { constructor(...a) { a.length ? super(...a) : super(at); } } D.now = RealDate.now;
  globalThis.Date = D; let r; try { r = await J.saveCheckin(j.id, { description: 'x', achievements: 'x' }); } finally { globalThis.Date = RealDate; }
  return res(r.data?.checkin_date === '2026-12-20', `saved date=${r.data?.checkin_date} expected 2026-12-20 ${r.error?.message || ''}`);
});
await check('N-01', 'two people edit the same note: the second save does not silently erase the first', async () => {
  const N = await app.load('/src/services/spaceNotes.service.js');
  const n = must(await A.c.from('space_notes').insert({ workspace_id: ws.id, created_by: A.id, title: 'Shared', content: 'start' }).select().single());
  must(await B.c.from('space_notes').update({ content: 'start + long text of B' }).eq('id', n.id).select());
  const r = await N.updateSpaceNote(n.id, { title: 'Shared', content: 'start + A', updated_at: new Date().toISOString() }, ws.id, A.id, { base: n.updated_at }); // like the note window: the version it was opened with
  const now = must(await admin.from('space_notes').select('content').eq('id', n.id).single());
  return res(now.content.includes('B'), `A saved from an old copy: ${r.error ? 'refused ' + r.error.message : 'accepted, no warning'}; final content="${now.content}"`);
});
await check('T-13', 'two people edit the same task: the second full save does not silently undo the first', async () => {
  const S = await app.load('/src/services/tasks.service.js'); const t = await task(A, ws, 'Both edit', { deadline: new Date(Date.now() + 864e5).toISOString() });
  must(await B.c.from('tasks').update({ title: 'Title by B' }).eq('id', t.id).select());
  const r = await S.updateTask(t.id, A.id, { title: 'Both edit', description: 'Description by A', priority: 3, deadline: t.deadline, base: t }); // like the task window: the task as it was opened
  const now = must(await admin.from('tasks').select('title,description').eq('id', t.id).single());
  return res(now.title === 'Title by B', `${r.error ? 'refused: ' + r.error.message : 'accepted, no warning'}; title="${now.title}" description="${now.description}"`);
});
const V = await app.load('/src/services/codeVault.service.js');
const proj = must(await A.c.from('code_projects').insert({ user_id: A.id, workspace_id: ws.id, project_name: 'P6' }).select().single());
const zip = () => new File([new Uint8Array([80, 75, 3, 4, 0, 0])], 'v.zip', { type: 'application/zip' });
await check('V-01', 'Code Vault: upload two versions, only the newest chosen one is current', async () => {
  const a = await V.uploadProjectVersion({ projectId: proj.id, userId: A.id, versionName: 'v1', file: zip(), makeCurrent: true }); const b = await V.uploadProjectVersion({ projectId: proj.id, userId: A.id, versionName: 'v2', file: zip(), makeCurrent: true });
  const rows = must(await admin.from('code_versions').select('version_name,is_current').eq('project_id', proj.id).order('created_at'));
  return res(!a.error && !b.error && JSON.stringify(rows.map((r) => r.is_current)) === '[false,true]', `${a.error?.message || ''} ${b.error?.message || ''} ${JSON.stringify(rows)}`);
});
await check('V-02', 'Code Vault: "make current" that fails half-way is reported and leaves one current version', async () => {
  const v1 = must(await admin.from('code_versions').select('id').eq('project_id', proj.id).eq('version_name', 'v1').single());
  const { r, hits } = await failOn('POST', 'rpc/set_current_code_version', () => V.markVersionAsCurrent({ projectId: proj.id, versionId: v1.id, userId: A.id }));
  const rows = must(await admin.from('code_versions').select('version_name,is_current').eq('project_id', proj.id)); const p = must(await admin.from('code_projects').select('current_version_id').eq('id', proj.id).single());
  return res(Boolean(r.error) && rows.filter((x) => x.is_current).length === 1, `injected=${hits}; reported error=${r.error?.message || 'none'}; current versions=${rows.filter((x) => x.is_current).length}; project points to v1=${p.current_version_id === v1.id}`);
});
await check('V-03', 'Code Vault: same version name twice is refused', async () => { const r = await V.uploadProjectVersion({ projectId: proj.id, userId: A.id, versionName: 'v2', file: zip() }); return res(Boolean(r.error), r.error ? r.error.message : 'accepted: two versions named v2'); });
await check('V-04', 'Code Vault: deleting a project also deletes its ZIP files from storage', async () => {
  const paths = must(await admin.from('code_versions').select('storage_path').eq('project_id', proj.id)).map((x) => x.storage_path).filter(Boolean);
  const r = await V.deleteProject(proj.id, A.id); const left = []; for (const p of paths) { const d = await admin.storage.from('space-files').download(p); if (!d.error) left.push(p); }
  return res(!r.error && paths.length > 0 && left.length === 0, `${e(r)}; ZIP files before=${paths.length}, still stored=${left.length}`);
});
await check('FI-12', 'convert a file to a task: a failed link is reported', async () => {
  const F = await app.load('/src/services/files.service.js'); const f = must(await A.c.from('files').insert({ user_id: A.id, workspace_id: ws.id, file_name: 'c.txt', storage_path: `${A.id}/x-${Date.now()}.txt`, file_size: 3, mime_type: 'text/plain' }).select().single());
  const { r, hits } = await failOn('PATCH', '/files', () => F.convertFileToTask({ file: f, userId: A.id, workspaceId: ws.id, status: 'todo', priority: 3, deadline: new Date(Date.now() + 864e5).toISOString() }));
  const now = must(await admin.from('files').select('linked_task_id').eq('id', f.id).single());
  return hits ? res(Boolean(r.error), `injected=${hits}; reported=${r.error?.message || 'success'}; file linked=${Boolean(now.linked_task_id)}`) : { status: 'NOT TESTED', evidence: 'injection not reached' };
});
await check('AU-01', 'sign up with an email that already exists makes no second account and keeps the password', async () => {
  const r = await anon().auth.signUp({ email: A.email, password: `${PW}-other1` }); const n = must(await admin.from('profiles').select('id').eq('id', A.id)).length; const old = await anon().auth.signInWithPassword({ email: A.email, password: PW }); const neu = await anon().auth.signInWithPassword({ email: A.email, password: `${PW}-other1` });
  return res(!old.error && Boolean(neu.error) && n === 1, `signUp: ${r.error?.message || 'no error'}; old password works=${!old.error}; other password works=${!neu.error}`);
});
await check('AU-02', 'wrong password and unknown email give the same answer', async () => { const a = await anon().auth.signInWithPassword({ email: A.email, password: 'wrong-pass-1' }); const b = await anon().auth.signInWithPassword({ email: 'nobody.here@multispace.test', password: 'wrong-pass-1' }); return res(a.error?.message === b.error?.message, `${a.error?.message} / ${b.error?.message}`); });
await check('AU-03', 'password reset request does not reveal whether an email exists', async () => { const a = await anon().auth.resetPasswordForEmail(B.email); const b = await anon().auth.resetPasswordForEmail('nobody.here@multispace.test'); return res(Boolean(a.error) === Boolean(b.error), `existing: ${a.error?.message || 'ok'}; unknown: ${b.error?.message || 'ok'}`); });
await check('AU-04', 'changed password: old one stops working', async () => { const C = await user('c6'); const r = await C.c.auth.updateUser({ password: `${PW}-new1` }); const o = await anon().auth.signInWithPassword({ email: C.email, password: PW }); const n = await anon().auth.signInWithPassword({ email: C.email, password: `${PW}-new1` }); return res(!r.error && Boolean(o.error) && !n.error, `${r.error?.message || 'changed'}; old works=${!o.error}; new works=${!n.error}`); });
summary(); await app.close(); process.exit(0);
