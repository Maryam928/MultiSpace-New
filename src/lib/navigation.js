import { ContactRound, LayoutDashboard, Layers, ListTodo, FolderOpen, Braces, Plug, Gauge, Settings, Timer, MessageCircle, Map } from 'lucide-react';

/**
 * Nav items now carry an i18n `key` instead of a hardcoded `label`.
 * The Sidebar looks up the actual label via t(item.key).
 * `label` is kept as a fallback for aria-labels and non-i18n contexts.
 */
/** `group: 'tools'` items render under "Tools & Preferences" in the sidebar. */
export const MAIN_NAV = [
  { to: '/app',            key: 'nav.dashboard', label: 'Dashboard',      icon: LayoutDashboard, end: true },
  { to: '/app/spaces',     key: 'nav.spaces',    label: 'My Spaces',      icon: Layers },
  { to: '/app/contacts',   key: 'nav.contacts',  label: 'Contacts',       icon: ContactRound, group: 'tools', hidden: true },
  { to: '/app/chat',       key: 'nav.chat',      label: 'Chat',           icon: MessageCircle, group: 'tools' },
  { to: '/app/tasks',      key: 'nav.tasks',     label: 'Task Manager',   icon: ListTodo },
  { to: '/app/journey',    key: 'nav.journey',   label: 'My Journey',     icon: Map },
  { to: '/app/focus',      key: 'nav.focus',     label: 'Focus Timer',    icon: Timer },
  { to: '/app/files',      key: 'nav.files',     label: 'Files',          icon: FolderOpen },
  { to: '/app/vault',      key: 'nav.vault',     label: 'Code Vault',     icon: Braces },
  { to: '/app/apps',       key: 'nav.apps',      label: 'Connected Apps', icon: Plug, group: 'tools' },
  { to: '/app/resources',  key: 'nav.resources', label: 'Resources',      icon: Gauge, group: 'tools' },
];

export const SECONDARY_NAV = [
  { to: '/app/settings', key: 'nav.settings', label: 'Settings', icon: Settings },
];

/**
 * Tabs inside a single space. `codingOnly` tabs are hidden for non-coding
 * spaces (D-07). `soon` tabs are visible but not built yet.
 * Each tab now carries an i18n `key` for label lookup.
 */
export const SPACE_TABS = [
  { path: '',           key: 'tab.overview',  label: 'Overview' },
  { path: 'mia',        key: 'tab.mia',       label: 'MIA' },
  { path: 'tasks',      key: 'tab.tasks',     label: 'Tasks' },
  { path: 'focus',      key: 'tab.focus',     label: 'Focus' },
  { path: 'files',      key: 'tab.files',     label: 'Files' },
  { path: 'apps',       key: 'tab.apps',      label: 'Connected Apps' },
  { path: 'resources',  key: 'tab.resources', label: 'Resources' },
  { path: 'vault',      key: 'tab.vault',     label: 'Code Vault',  codingOnly: true },
  { path: 'scheduler',  key: 'tab.scheduler', label: 'Smart Scheduling' },
  { path: 'notes',      key: 'tab.notes',     label: 'Notes' },
  { path: 'deadlines',  key: 'tab.deadlines', label: 'Deadlines' },
];
