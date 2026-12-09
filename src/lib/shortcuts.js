/** The app-wide keyboard shortcuts (handled by components/KeyboardShortcuts.jsx;
 * the same list drives the help dialog, the header menu and the Profile tab). */
export const SHORTCUTS = [
  { keys: ['Ctrl', 'K'], label: 'Open search' },
  { keys: ['/'], label: 'Focus search' },
  { keys: ['?'], label: 'Show keyboard shortcuts' },
  { keys: ['Ctrl', 'I'], label: 'Account settings' },
  { keys: ['F'], label: 'Full screen' },
  { keys: ['-'], label: 'Crossfade' },
  { keys: ['.'], label: 'Minimize' },
  { keys: ['Ctrl', 'M'], label: 'Switch theme (light / dark / default)' },
];

export const SHOW_SHORTCUTS_EVENT = 'juow:show-shortcuts';
export const FOCUS_SEARCH_EVENT = 'juow:focus-search';
