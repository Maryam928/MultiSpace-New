import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { WORKSPACE_TYPES, WORKSPACE_ICONS, ACCENTS, getAccent } from '../src/lib/constants.js';
import { SPACE_TABS } from '../src/lib/navigation.js';

describe('MultiSpace Workspace Configuration & Logic', () => {
  it('defines the 5 required space categories', () => {
    const expected = ['study', 'coding', 'work', 'personal', 'custom'];
    assert.deepEqual(WORKSPACE_TYPES, expected);
  });

  it('provides all workspace icons', () => {
    const requiredIcons = [
      'book-open',
      'braces',
      'briefcase',
      'heart',
      'folder',
      'graduation-cap',
      'rocket',
      'dumbbell',
      'music',
      'sparkles',
      'palette',
      'globe',
    ];
    for (const iconKey of requiredIcons) {
      assert.ok(WORKSPACE_ICONS[iconKey], `Missing icon: ${iconKey}`);
    }
  });

  it('provides all accent colors with theme styling tokens', () => {
    const requiredColors = ['violet', 'sky', 'mint', 'peach', 'lavender', 'blush'];
    for (const colorKey of requiredColors) {
      const accent = ACCENTS[colorKey];
      assert.ok(accent, `Missing accent: ${colorKey}`);
      assert.ok(accent.solid);
      assert.ok(accent.soft);
      assert.ok(accent.text);
      assert.ok(accent.gradient);
    }
    // Red was retired from Space colors (it reads as overdue); older spaces map to a near one.
    for (const old of ['rose', 'red', 'wine']) {
      assert.equal(ACCENTS[old], undefined);
      assert.notEqual(getAccent(old).label, undefined);
    }
    // Default fallback
    assert.equal(getAccent('non_existent').label, ACCENTS.violet.label);
  });

  it('defines the reusable space layout tabs', () => {
    const tabLabels = SPACE_TABS.map((t) => t.label);
    assert.ok(tabLabels.includes('Overview'), 'Should have Overview tab');
    assert.ok(tabLabels.includes('Tasks'), 'Should have Tasks tab');
    assert.ok(tabLabels.includes('Files'), 'Should have Files tab');
    assert.ok(tabLabels.includes('Connected Apps'), 'Should have Connected Apps tab');
    assert.ok(tabLabels.includes('Resources'), 'Should have Resources tab');
    assert.ok(tabLabels.includes('Code Vault'), 'Should have Code Vault tab');
  });

  it('hides Code Vault for non-coding spaces and displays it for coding spaces', () => {
    const codingTabs = SPACE_TABS.filter((t) => !t.codingOnly || 'coding' === 'coding');
    const studyTabs = SPACE_TABS.filter((t) => !t.codingOnly || 'study' === 'coding');
    const workTabs = SPACE_TABS.filter((t) => !t.codingOnly || 'work' === 'coding');

    assert.ok(codingTabs.some((t) => t.label === 'Code Vault'), 'Coding space must have Code Vault');
    assert.ok(!studyTabs.some((t) => t.label === 'Code Vault'), 'Study space must NOT have Code Vault');
    assert.ok(!workTabs.some((t) => t.label === 'Code Vault'), 'Work space must NOT have Code Vault');
  });

  it('calculates independent data per space', () => {
    const space1Id = 'ws-test-1';
    const space2Id = 'ws-test-2';

    const tasks = [
      { id: 't1', workspace_id: space1Id, status: 'todo', estimated_minutes: 60 },
      { id: 't2', workspace_id: space1Id, status: 'done', estimated_minutes: 30 },
      { id: 't3', workspace_id: space2Id, status: 'in_progress', estimated_minutes: 45 },
    ];

    const files = [
      { id: 'f1', workspace_id: space1Id, file_size: 1024 },
      { id: 'f2', workspace_id: space2Id, file_size: 2048 },
    ];

    // Compute metrics for space 1
    const s1Tasks = tasks.filter((t) => t.workspace_id === space1Id);
    const s1Files = files.filter((f) => f.workspace_id === space1Id);
    assert.equal(s1Tasks.length, 2);
    assert.equal(s1Files.length, 1);
    assert.equal(s1Files[0].file_size, 1024);

    // Compute metrics for space 2
    const s2Tasks = tasks.filter((t) => t.workspace_id === space2Id);
    const s2Files = files.filter((f) => f.workspace_id === space2Id);
    assert.equal(s2Tasks.length, 1);
    assert.equal(s2Files.length, 1);
    assert.equal(s2Files[0].file_size, 2048);

    // Space 1 does not leak into Space 2
    assert.ok(!s2Tasks.some((t) => t.id === 't1'));
  });
});
