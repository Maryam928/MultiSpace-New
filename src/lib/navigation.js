import { AddressBook, HouseLine, Planet, Compass, Brain, CalendarCheck, NotePencil, Alarm, CheckSquareOffset, FolderSimpleStar, Vault, PlugsConnected, ChartDonut, GearSix, HourglassMedium, ChatsTeardrop, Path } from '@phosphor-icons/react';

/** Page icons are Phosphor, drawn with weight="duotone" in the brand color (see .ms-nav-icon). */

/**
 * Nav items now carry an i18n `key` instead of a hardcoded `label`.
 * The Sidebar looks up the actual label via t(item.key).
 * `label` is kept as a fallback for aria-labels and non-i18n contexts.
 */
/** `group: 'tools'` items render under "Tools & Preferences" in the sidebar. */
export const MAIN_NAV = [
  { to: '/app',            key: 'nav.dashboard', label: 'Dashboard',      icon: HouseLine, end: true },
  { to: '/app/spaces',     key: 'nav.spaces',    label: 'My Spaces',      icon: Planet },
  { to: '/app/contacts',   key: 'nav.contacts',  label: 'Contacts',       icon: AddressBook, group: 'tools', hidden: true },
  { to: '/app/chat',       key: 'nav.chat',      label: 'Chat',           icon: ChatsTeardrop, group: 'tools' },
  { to: '/app/tasks',      key: 'nav.tasks',     label: 'Task Manager',   icon: CheckSquareOffset },
  { to: '/app/schedule',   key: 'nav.schedule',  label: 'Schedule',       icon: CalendarCheck },
  { to: '/app/journey',    key: 'nav.journey',   label: 'My Journey',     icon: Path },
  { to: '/app/focus',      key: 'nav.focus',     label: 'Focus Timer',    icon: HourglassMedium },
  { to: '/app/files',      key: 'nav.files',     label: 'Files',          icon: FolderSimpleStar },
  { to: '/app/vault',      key: 'nav.vault',     label: 'Code Vault',     icon: Vault, more: true },
  { to: '/app/apps',       key: 'nav.apps',      label: 'Connected Apps', icon: PlugsConnected, group: 'tools', more: true },
  { to: '/app/resources',  key: 'nav.resources', label: 'Resources',      icon: ChartDonut, group: 'tools', more: true },
];

export const SECONDARY_NAV = [
  { to: '/app/settings', key: 'nav.settings', label: 'Settings', icon: GearSix },
];

/**
 * Tabs inside a single space. `codingOnly` tabs are hidden for non-coding
 * spaces (D-07). `soon` tabs are visible but not built yet.
 * Each tab now carries an i18n `key` for label lookup, and a Phosphor `icon`.
 * `more` tabs sit under the "More" menu so the pill row stays short.
 */
export const SPACE_TABS = [
  { path: '',           key: 'tab.overview',  label: 'Overview',         icon: Compass },
  { path: 'mia',        key: 'tab.mia',       label: 'MIA',              icon: Brain },
  { path: 'tasks',      key: 'tab.tasks',     label: 'Tasks',            icon: CheckSquareOffset },
  { path: 'focus',      key: 'tab.focus',     label: 'Focus',            icon: HourglassMedium },
  { path: 'files',      key: 'tab.files',     label: 'Files',            icon: FolderSimpleStar },
  { path: 'apps',       key: 'tab.apps',      label: 'Connected Apps',   icon: PlugsConnected, more: true },
  { path: 'resources',  key: 'tab.resources', label: 'Resources',        icon: ChartDonut, more: true },
  { path: 'vault',      key: 'tab.vault',     label: 'Code Vault',       icon: Vault, codingOnly: true },
  { path: 'scheduler',  key: 'tab.scheduler', label: 'Schedule',         icon: CalendarCheck },
  { path: 'notes',      key: 'tab.notes',     label: 'Notes',            icon: NotePencil },
  { path: 'deadlines',  key: 'tab.deadlines', label: 'Deadlines',        icon: Alarm },
];
