/** Newest first. Keep in step with "version" in package.json (it becomes the manifest version). */
export const CHANGELOG: { version: string; changes: string[] }[] = [
  {
    version: '0.2.2',
    changes: [
      'Unified extension Favorites and saved links without mixing Chrome native pinned tabs (no real browser tab needed).',
      'Promoting a saved link to Favorites or dragging a Favorite into folders moves it cleanly without duplicating.',
      'Open Favorite tiles now show a `-` button (and middle-click / Close tab) to close only the browser tab while keeping the favorite.',
    ],
  },
  {
    version: '0.2.1',
    changes: [
      'Chrome-pinned tiles inside Favorites can now be dragged to reorder and accept dropped tabs/links.',
      'Right-click empty space in Favorites to add the current tab to favorites.',
    ],
  },
  {
    version: '0.2.0',
    changes: [
      'Arc-style pinned links: closing a tab keeps its shortcut and always reopens at its saved default URL.',
      'New Tab and Clear now sit above loose tabs; tabs bound to Favorites or folders no longer duplicate below.',
      'Drag an open tab directly into an empty space pinned area (or use Add current tab) to pin and bind it.',
      'Hardened incognito isolation, serialized session storage, WCAG AA contrast, full keyboard/ARIA support, and visible dist/chrome-mv3 output.',
    ],
  },
  {
    version: '0.1.0',
    changes: [
      'Arc-style menus: rename, icon, duplicate, nested folder, folder to space, edit pinned page, mute, move to.',
      'Space title row with a menu, Clear and Archive for loose tabs, 4-column favorites.',
      'Ctrl/Cmd+S shows or hides the sidebar; shortcuts are listed and explained in Settings.',
      'Settings page in the style of Chrome settings, with a side menu.',
    ],
  },
  { version: '0.0.0', changes: ['First version: favorites, folders, tabs, spaces, quick search, downloads, GitHub live folders.'] },
];
