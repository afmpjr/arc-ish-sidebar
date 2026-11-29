/** Newest first. Keep in step with "version" in package.json (it becomes the manifest version). */
export const CHANGELOG: { version: string; changes: string[] }[] = [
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
