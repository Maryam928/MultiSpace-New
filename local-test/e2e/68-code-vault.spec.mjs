// Code Vault: the repository link and the current version are really saved.
// Own fictional account, removed at the end.
import { createClient } from '@supabase/supabase-js';
import { TEST_PASSWORD } from '../fixtures/fixtures.mjs';
import { readLocalEnv } from '../lib/safety.mjs';
import { adminClient, expect, settled, test } from './helpers.mjs';

const EMAIL = `vault.${Date.now()}.${process.pid}@multispace.test`;
const LINK = 'https://example.test/owner/repo';
const db = adminClient();
const env = readLocalEnv();
const me = createClient(env.url, env.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
const ok = (res) => { if (res.error) throw new Error(res.error.message); return res.data; };
let uid;
let session;
let project;

test.beforeAll(async () => {
  uid = ok(await db.auth.admin.createUser({ email: EMAIL, password: TEST_PASSWORD, email_confirm: true, user_metadata: { display_name: 'Vault Tester' } })).user.id;
  session = ok(await me.auth.signInWithPassword({ email: EMAIL, password: TEST_PASSWORD })).session;
  const ws = ok(await me.from('workspaces').insert({ user_id: uid, name: 'Vault Lab', type: 'coding', color: 'sky' }).select('id').single()).id;
  project = ok(await me.from('code_projects').insert({ user_id: uid, workspace_id: ws, project_name: 'Weather app' }).select('id').single()).id;
  for (const version_name of ['v1.0', 'v2.0']) {
    ok(await me.from('code_versions').insert({ user_id: uid, project_id: project, version_name }));
  }
});
test.afterAll(async () => { if (uid) await db.auth.admin.deleteUser(uid); });

const current = async () => ({
  pointer: ok(await me.from('code_projects').select('current_version_id').eq('id', project).single()).current_version_id,
  marked: ok(await me.from('code_versions').select('id, version_name').eq('project_id', project).eq('is_current', true)),
});

test('the repository link and the current version survive a reload', async ({ page }) => {
  await page.addInitScript(([key, value]) => {
    localStorage.setItem('ms-lang', 'en');
    if (!localStorage.getItem(key)) localStorage.setItem(key, value);
  }, [`sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`, JSON.stringify(session)]);
  await page.goto(`app/vault?project=${project}`);
  await settled(page);

  await page.getByRole('button', { name: 'Edit Project' }).click();
  await page.getByRole('dialog').getByLabel('GitHub Repository URL').fill(LINK);
  await page.getByRole('dialog').getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByText('Project updated')).toBeVisible();

  for (const name of ['v1.0', 'v2.0']) {
    // Only the versions that are not current have this button; the newest is listed first.
    await page.getByRole('button', { name: 'Mark as Current' }).nth(name === 'v1.0' ? -1 : 0).click();
    await expect.poll(async () => (await current()).marked.map((v) => v.version_name)).toEqual([name]);
    const { pointer, marked } = await current();
    expect(pointer).toBe(marked[0].id);
  }

  await page.reload();
  await settled(page);
  await expect(page.getByRole('button', { name: 'GitHub', exact: true })).toBeVisible();
  await expect(page.getByText('Current Active', { exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Edit Project' }).click();
  await expect(page.getByRole('dialog').getByLabel('GitHub Repository URL')).toHaveValue(LINK);
});

test('every project shows its own number of versions, open or not', async ({ page }) => {
  const { workspace_id } = ok(await me.from('code_projects').select('workspace_id').eq('id', project).single());
  const empty = ok(await me.from('code_projects').insert({ user_id: uid, workspace_id, project_name: 'Empty app' }).select('id').single()).id;
  try {
    await page.addInitScript(([key, value]) => {
      localStorage.setItem('ms-lang', 'en');
      if (!localStorage.getItem(key)) localStorage.setItem(key, value);
    }, [`sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`, JSON.stringify(session)]);
    const card = (name) => page.locator('aside button[aria-pressed]', { hasText: name });
    for (const open of [empty, project]) {
      await page.goto(`app/vault?project=${open}`);
      await settled(page);
      await expect(card('Weather app')).toContainText('2 versions');
      await expect(card('Weather app')).toContainText('v2.0');
      await expect(card('Empty app')).toContainText('0 versions');
    }
  } finally {
    await me.from('code_projects').delete().eq('id', empty);
  }
});

test('an Editor uploads to and edits a project of the owner, and the owner can delete that version', async ({ page, browser }) => {
  const email = `vault.editor.${Date.now()}.${process.pid}@multispace.test`;
  const editor = ok(await db.auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true, user_metadata: { display_name: 'Vault Editor' } })).user.id;
  try {
    const client = createClient(env.url, env.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const signedIn = ok(await client.auth.signInWithPassword({ email, password: TEST_PASSWORD })).session;
    const { workspace_id } = ok(await me.from('code_projects').select('workspace_id').eq('id', project).single());
    ok(await db.from('workspace_members').insert({ workspace_id, user_id: editor, role: 'editor', invited_by: uid }));

    await page.addInitScript(([key, value]) => {
      localStorage.setItem('ms-lang', 'en');
      if (!localStorage.getItem(key)) localStorage.setItem(key, value);
    }, [`sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`, JSON.stringify(signedIn)]);
    await page.goto(`app/w/${workspace_id}/vault?project=${project}`);
    await settled(page);
    await page.getByRole('button', { name: 'Upload Version', exact: true }).first().click();
    const dialog = page.getByRole('dialog');
    // The smallest valid ZIP: an empty archive.
    const zip = Buffer.concat([Buffer.from('PK\x05\x06', 'latin1'), Buffer.alloc(18)]);
    await dialog.locator('input[type="file"]').setInputFiles({ name: 'weather.zip', mimeType: 'application/zip', buffer: zip });
    await dialog.getByLabel('Version Label / Tag').fill('v3.0');
    await dialog.getByRole('button', { name: 'Upload Version', exact: true }).click();
    await expect(page.getByText('Version uploaded', { exact: true })).toBeVisible();

    // The owner sees it as the current version, with its author, and can open the file.
    const row = ok(await me.from('code_versions').select('id, user_id, storage_path').eq('project_id', project).eq('version_name', 'v3.0').single());
    expect(row.user_id).toBe(editor);
    expect((await current()).pointer).toBe(row.id);
    ok(await me.storage.from('space-files').createSignedUrl(row.storage_path, 60));

    // The Editor can change the project, but can delete only their own version.
    await page.getByRole('button', { name: 'Edit Project' }).click();
    await dialog.getByLabel('Project Name').fill('Weather app 2');
    await expect(dialog.getByRole('button', { name: 'Delete Project' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByText('Project updated')).toBeVisible();
    expect(ok(await me.from('code_projects').select('project_name').eq('id', project).single()).project_name).toBe('Weather app 2');
    await expect(page.getByRole('button', { name: 'Delete version v3.0' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete version v1.0' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete Project' })).toHaveCount(0);
    ok(await client.storage.from('space-files').remove([row.storage_path]));

    // The owner deletes the Editor's version; the newest one left becomes current.
    const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, locale: 'en-US' });
    const owner = await context.newPage();
    await owner.addInitScript(([key, value]) => {
      localStorage.setItem('ms-lang', 'en');
      if (!localStorage.getItem(key)) localStorage.setItem(key, value);
    }, [`sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`, JSON.stringify(ok(await me.auth.getSession()).session)]);
    await owner.goto(`app/w/${workspace_id}/vault?project=${project}`);
    await settled(owner);
    await expect(owner.getByRole('button', { name: 'Delete Project' })).toBeVisible();
    await owner.getByRole('button', { name: 'Delete version v3.0' }).click();
    await owner.getByRole('button', { name: 'Delete permanently' }).click();
    await expect(owner.getByText('Version v3.0 deleted')).toBeVisible();
    await expect.poll(async () => (await current()).marked.map((v) => v.version_name)).toEqual(['v2.0']);
    await context.close();
  } finally {
    await db.auth.admin.deleteUser(editor);
  }
});
