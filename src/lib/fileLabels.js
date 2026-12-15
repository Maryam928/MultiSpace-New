/**
 * Display labels for the site's own file categories and file kinds.
 * The stored values stay in English; a category the user typed is shown as-is.
 */
const CATEGORY_KEYS = {
  General: 'files.cat.general',
  'Lecture Notes': 'files.cat.lectureNotes',
  Assignment: 'files.cat.assignment',
  'Reference Material': 'files.cat.reference',
  Documentation: 'files.cat.documentation',
  'Code & Scripts': 'files.cat.code',
  Personal: 'files.cat.personal',
  Other: 'files.cat.other',
};

const KIND_KEYS = {
  All: 'files.type.all',
  PDF: 'files.kind.pdf',
  Image: 'files.kind.image',
  Document: 'files.kind.document',
  Spreadsheet: 'files.kind.spreadsheet',
  Archive: 'files.kind.archive',
  Code: 'files.kind.code',
  File: 'files.kind.file',
};

export function fileCategoryLabel(category, t) {
  const value = category || 'General';
  const key = CATEGORY_KEYS[value];
  return key && typeof t === 'function' ? t(key) : value;
}

export function fileKindLabel(kind, t) {
  const key = KIND_KEYS[kind];
  return key && typeof t === 'function' ? t(key) : kind;
}
