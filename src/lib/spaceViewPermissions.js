export const DEFAULT_SPACE_VIEW_PERMISSIONS = Object.freeze({
  tasks: true,
  files: true,
  connected_apps: true,
  code_vault: true,
  smart_scheduling: true,
  notes: true,
});

export const SPACE_VIEW_AREAS = [
  { key: 'tasks', labelKey: 'invites.view.tasks' },
  { key: 'files', labelKey: 'invites.view.files' },
  { key: 'connected_apps', labelKey: 'invites.view.apps' },
  { key: 'code_vault', labelKey: 'invites.view.code' },
  { key: 'smart_scheduling', labelKey: 'invites.view.scheduling' },
  { key: 'notes', labelKey: 'invites.view.notes' },
];

export function normalizeSpaceViewPermissions(value) {
  return Object.fromEntries(
    Object.keys(DEFAULT_SPACE_VIEW_PERMISSIONS).map((area) => [
      area,
      typeof value?.[area] === 'boolean' ? value[area] : DEFAULT_SPACE_VIEW_PERMISSIONS[area],
    ]),
  );
}

export function canViewSpaceContent(space, area) {
  if (!space || !Object.prototype.hasOwnProperty.call(DEFAULT_SPACE_VIEW_PERMISSIONS, area)) return false;
  if (space.my_role === 'owner' || space.my_role === 'editor') return true;
  if (space.my_role !== 'viewer' && !space.is_readonly) return false;
  const permission = space.view_permissions?.[area];
  // Spaces shared before selective access keep their previous all-visible behavior.
  return typeof permission === 'boolean' ? permission : DEFAULT_SPACE_VIEW_PERMISSIONS[area];
}
