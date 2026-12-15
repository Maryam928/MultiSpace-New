/** Display shared ownership clearly anywhere a Space is offered as a choice. */
export function workspaceChoiceLabel(workspace, sharedLabel = 'Shared') {
  const role = workspace?.my_role ?? workspace?.role;
  const name = workspace?.name || '';
  return role && role !== 'owner' ? `${name} · ${sharedLabel}` : name;
}
