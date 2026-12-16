/**
 * Fictional test fixtures for the isolated local environment.
 * Every name, e-mail and file here is invented. `.test` is a reserved domain
 * (RFC 2606), so these addresses can never belong to a real mailbox.
 */
export const TEST_PASSWORD = 'LocalOnly#Test2026'; // local fictional accounts only

export const USERS = {
  owner:    { key: 'owner',    email: 'nour.owner@multispace.test',    name: 'Nour Owner' },
  editor:   { key: 'editor',   email: 'omar.editor@multispace.test',   name: 'Omar Editor' },
  viewer:   { key: 'viewer',   email: 'lina.viewer@multispace.test',   name: 'Lina Viewer' },
  outsider: { key: 'outsider', email: 'sami.outsider@multispace.test', name: 'Sami Outsider' },
  share:    { key: 'share',    email: 'hana.share@multispace.test',    name: 'Hana ShareOnly' },
};

/** Spaces. `owner` is a USERS key. */
export const SPACES = {
  labShared:      { owner: 'owner',    name: 'Lab Shared',      type: 'work',     description: 'Shared lab work (owner + editor + viewer).' },
  ownerPrivate:   { owner: 'owner',    name: 'Nour Private',    type: 'study',    description: 'Private Space of the owner.' },
  ownerIsolated:  { owner: 'owner',    name: 'Nour Isolated',   type: 'personal', description: 'Isolated by the owner (personal setting).' },
  ownerSuspended: { owner: 'owner',    name: 'Nour Suspended',  type: 'custom',   description: 'Suspended (frozen) by the owner.' },
  courseSource:   { owner: 'owner',    name: 'Course Source',   type: 'study',    description: 'Share Only source Space.' },
  editorPrivate:  { owner: 'editor',   name: 'Omar Private',    type: 'work',     description: 'Private Space of the editor.' },
  outsiderSpace:  { owner: 'outsider', name: 'Sami Space',      type: 'work',     description: 'Space of a non-member.' },
};

/** Day offsets are relative to "today" (local time of the machine running the seed). */
export const TASKS = {
  t1: { space: 'labShared',      by: 'owner',  title: 'Prepare lab report',      priority: 1, minutes: 60, dueDays: 2,  assignees: ['owner', 'editor'], doneBy: ['owner'] },
  t2: { space: 'labShared',      by: 'owner',  title: 'Review dataset',          priority: 2, minutes: 45, dueDays: 4,  assignees: ['editor'] },
  t3: { space: 'labShared',      by: 'owner',  title: 'Order lab supplies',      priority: 3, minutes: 20, dueDays: -1 },
  t4: { space: 'labShared',      by: 'owner',  title: 'Write weekly summary',    priority: 3, minutes: 30, dueDays: 0,  status: 'done' },
  t5: { space: 'ownerPrivate',   by: 'owner',  title: 'Study chapter 4',         priority: 2, minutes: 50, dueDays: 3 },
  t6: { space: 'ownerPrivate',   by: 'owner',  title: 'Practice quiz',           priority: 4, minutes: 25, dueDays: -3, status: 'done' },
  t7: { space: 'ownerPrivate',   by: 'owner',  title: 'Dropped reading list',    priority: 5, minutes: 15, dueDays: 5,  status: 'cancelled' },
  t8: { space: 'ownerIsolated',  by: 'owner',  title: 'Isolated secret task',    priority: 2, minutes: 30, dueDays: 1 },
  t9: { space: 'ownerSuspended', by: 'owner',  title: 'Suspended plan task',     priority: 3, minutes: 30, dueDays: 2 },
  t10:{ space: 'courseSource',   by: 'owner',  title: 'Read course intro',       priority: 3, minutes: 30, dueDays: 6 },
  t11:{ space: 'editorPrivate',  by: 'editor', title: 'Omar private task',       priority: 2, minutes: 40, dueDays: 2 },
  t12:{ space: 'outsiderSpace',  by: 'outsider', title: 'Sami private task',     priority: 2, minutes: 40, dueDays: 2 },
};

export const EVENTS = {
  labDemo: { by: 'owner', space: 'labShared', title: 'Lab demo', inDays: 1, hour: 10, minutes: 60, prepTasks: ['t1'] },
  dentist: { by: 'owner', space: null, title: 'Dentist appointment', inDays: 2, hour: 15, minutes: 45 },
};

/** Focus sessions: `task` may be null (session not linked to a task). */
export const FOCUS = [
  { by: 'owner',  task: 't5', daysAgo: 1, minutes: 25, reason: 'completed' },
  { by: 'owner',  task: null, daysAgo: 0, minutes: 15, reason: 'completed' },
  { by: 'editor', task: 't1', daysAgo: 0, minutes: 20, reason: 'stopped' },
];

export const FILES = {
  labNotes:  { by: 'owner',  space: 'labShared',    name: 'lab-notes.txt',  folder: null,      text: 'Fictional lab notes for local tests.' },
  report:    { by: 'owner',  space: 'labShared',    name: 'report.txt',     folder: 'Reports', text: 'Fictional report.' },
  omarData:  { by: 'editor', space: 'labShared',    name: 'omar-data.csv',  folder: null,      text: 'a,b\n1,2\n' },
  oldDraft:  { by: 'owner',  space: 'ownerPrivate', name: 'old-draft.txt',  folder: null,      text: 'Draft that is in Trash.', trashed: true },
};

export const JOURNEY = {
  by: 'owner', space: 'ownerPrivate', title: 'Thesis journey',
  milestones: [
    { title: 'Pick a topic',  status: 'completed',   tasks: [] },   // completed, no linked tasks (E2E-10)
    { title: 'Literature',    status: 'in_progress', tasks: ['t5'] },
    { title: 'First draft',   status: 'not_started', tasks: [] },
  ],
};

/** Simulated provider data for Connected Apps (served by the test, never by Google/GitHub). */
export const FEEDS = {
  owner:  { marker: 'OWNER-PRIVATE-MAIL-7F3A', subject: 'Owner private subject OWNER-PRIVATE-MAIL-7F3A' },
  editor: { marker: 'EDITOR-MAIL-91C2',        subject: 'Editor subject EDITOR-MAIL-91C2' },
};
