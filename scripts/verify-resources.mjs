#!/usr/bin/env node
/**
 * MultiSpace · Resource Dashboard Verification Suite
 * --------------------------------------------------
 * Verifies:
 *  1. MIME type categorization into user-friendly chart groups.
 *  2. Priority mapping (P1 Critical to P5 Minimal).
 *  3. Real activity time-series generation across date ranges (7, 14, 30 days).
 *  4. Storage aggregation (files + code vault archives).
 *  5. Task completion calculation (completed vs pending).
 *  6. Empty state safeguards when zero records exist.
 *
 * USAGE:
 *   node scripts/verify-resources.mjs
 */

import {
  categorizeMimeType,
  PRIORITY_LABELS,
  buildRealActivitySeries,
  calculateRealResourceMetrics,
} from '../src/services/resources.service.js';

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${!ok && detail ? `  →  ${detail}` : ''}`);
  if (!ok) failures += 1;
}

async function run() {
  console.log('\n=======================================================');
  console.log(' MultiSpace · Resource Dashboard Verification Suite');
  console.log('=======================================================\n');

  // --- 1. MIME Type Categorization ---
  console.log('--- 1. File MIME Type Categorization ---');
  check('1a. Identifies PDF files', categorizeMimeType('application/pdf', 'lecture.pdf') === 'PDF Documents');
  check('1b. Identifies PNG/JPG images', categorizeMimeType('image/png', 'photo.png') === 'Images');
  check('1c. Identifies Word/Text documents', categorizeMimeType('application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'notes.docx') === 'Word & Text');
  check('1d. Identifies Spreadsheets & CSV', categorizeMimeType('text/csv', 'data.csv') === 'Spreadsheets');
  check('1e. Identifies ZIP & Code archives', categorizeMimeType('application/zip', 'project-v1.zip') === 'Archives & Code');

  // --- 2. Priority Mapping ---
  console.log('\n--- 2. Priority Mapping ---');
  check('2a. P1 mapped to Critical with rose tone', PRIORITY_LABELS[1]?.label.includes('Critical') && PRIORITY_LABELS[1]?.color === '#f43f5e');
  check('2b. P2 mapped to High with peach tone', PRIORITY_LABELS[2]?.label.includes('High') && PRIORITY_LABELS[2]?.color === '#f26d3d');
  check('2c. P3 mapped to Medium with violet tone', PRIORITY_LABELS[3]?.label.includes('Medium') && PRIORITY_LABELS[3]?.color === '#8b5cf6');

  // --- 3. Real Activity Time Series ---
  console.log('\n--- 3. Activity Time Series ---');
  const now = new Date();
  const mockTasks = [
    { id: 't1', created_at: now.toISOString(), status: 'done', completed_at: now.toISOString() },
    { id: 't2', created_at: now.toISOString(), status: 'todo' },
  ];
  const mockFiles = [
    { id: 'f1', created_at: now.toISOString(), file_size: 1024 * 500 },
  ];

  const series14 = buildRealActivitySeries(mockTasks, mockFiles, 14);
  check('3a. Generates 14 daily buckets for 14-day filter', series14.length === 14);

  const todayBucket = series14[series14.length - 1];
  check('3b. Records today created tasks correctly', todayBucket.created === 2);
  check('3c. Records today completed tasks correctly', todayBucket.completed === 1);
  check('3d. Records today uploaded files correctly', todayBucket.filesUploaded === 1);

  // --- 4. Metrics Aggregation & Scoping ---
  console.log('\n--- 4. Metrics Aggregation & Scoping ---');
  const mockWorkspaces = [
    { id: 'ws-1', name: 'Study', type: 'study', color: 'sky' },
    { id: 'ws-2', name: 'Coding', type: 'coding', color: 'violet' },
  ];
  const testTasks = [
    { id: 't-1', workspace_id: 'ws-1', status: 'done', priority: 1, estimated_minutes: 60 },
    { id: 't-2', workspace_id: 'ws-1', status: 'todo', priority: 2, estimated_minutes: 30 },
    { id: 't-3', workspace_id: 'ws-2', status: 'in_progress', priority: 3, estimated_minutes: 45 },
  ];
  const testFiles = [
    { id: 'f-1', workspace_id: 'ws-1', file_size: 2000000, mime_type: 'application/pdf', file_name: 'test.pdf' },
    { id: 'f-2', workspace_id: 'ws-2', file_size: 1000000, mime_type: 'image/png', file_name: 'image.png' },
  ];

  const globalMetrics = await calculateRealResourceMetrics({
    userId: 'mock-user',
    workspaces: mockWorkspaces,
    tasks: testTasks,
    files: testFiles,
    selectedSpaceId: 'all',
  });

  check('4a. Correct total spaces count', globalMetrics.spacesCount === 2);
  check('4b. Correct total tasks count (3)', globalMetrics.tasksTotal === 3);
  check('4c. Correct completed tasks count (1)', globalMetrics.tasksCompleted === 1);
  check('4d. Correct pending tasks count (2)', globalMetrics.tasksPending === 2);
  check('4e. Correct total files count (2)', globalMetrics.filesCount === 2);
  check('4f. Correct total files storage bytes (3 MB)', globalMetrics.filesBytes === 3000000);

  // Scoped to ws-1
  const scopedMetrics = await calculateRealResourceMetrics({
    userId: 'mock-user',
    workspaces: mockWorkspaces,
    tasks: testTasks,
    files: testFiles,
    selectedSpaceId: 'ws-1',
  });

  check('4g. Space filter isolates tasks to chosen space (2 tasks in ws-1)', scopedMetrics.tasksTotal === 2);
  check('4h. Space filter isolates files to chosen space (1 file in ws-1)', scopedMetrics.filesCount === 1);

  // --- 5. Empty State Safeguards ---
  console.log('\n--- 5. Empty States ---');
  const emptyMetrics = await calculateRealResourceMetrics({
    userId: 'mock-user',
    workspaces: [],
    tasks: [],
    files: [],
    selectedSpaceId: 'all',
  });

  check('5a. Handles zero tasks without dividing by zero', emptyMetrics.tasksTotal === 0 && emptyMetrics.tasksCompleted === 0);
  check('5b. Priority distribution empty array when zero tasks', emptyMetrics.priorityData.length === 0);
  check('5c. File types distribution empty array when zero files', emptyMetrics.fileTypesData.length === 0);

  console.log('\n=======================================================');
  if (failures === 0) {
    console.log('  ALL RESOURCE DASHBOARD CHECKS PASSED');
  } else {
    console.log(`  ${failures} CHECK(S) FAILED`);
  }
  console.log('=======================================================\n');
}

run().catch((err) => {
  console.error('Test run failed:', err);
  process.exit(1);
});
