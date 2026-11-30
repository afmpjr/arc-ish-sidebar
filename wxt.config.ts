import { defineConfig } from 'wxt';

// Strict CSP only in build: the dev server needs localhost for HMR.
const csp =
  "default-src 'self'; script-src 'self'; object-src 'self'; style-src 'self'; " +
  "img-src 'self' data:; connect-src https://github.com";

export default defineConfig({
  outDir: 'dist',
  modules: ['@wxt-dev/module-solid'],
  manifest: ({ command }) => ({
    name: 'Arc-ish Sidebar',
    description: 'Side panel with folders, favorites and GitHub live folders.',
    minimum_chrome_version: '114',
    permissions: ['sidePanel', 'tabs', 'tabGroups', 'storage', 'alarms', 'favicon', 'downloads', 'downloads.open'],
    // Search path only: the worker can use your github.com session for nothing else.
    host_permissions: ['https://github.com/search*'],
    action: { default_title: 'Open sidebar' },
    // Chrome allows at most 4 suggested shortcuts; users can rebind at chrome://extensions/shortcuts.
    commands: {
      'next-space': {
        suggested_key: { default: 'Alt+Shift+Right' },
        description: 'Switch to the next space',
      },
      'prev-space': {
        suggested_key: { default: 'Alt+Shift+Left' },
        description: 'Switch to the previous space',
      },
      'quick-search': {
        suggested_key: { default: 'Alt+Shift+K' },
        description: 'Quick search: jump to a tab, favorite or saved link',
      },
      // The toolbar action opens the panel and toggles it (openPanelOnActionClick), so its key is the show/hide key.
      _execute_action: {
        suggested_key: { default: 'Ctrl+S', mac: 'Command+S' },
        description: 'Show or hide the sidebar',
      },
      'move-tab-next-space': {
        description: 'Move the current tab to the next space and follow it',
      },
    },
    ...(command === 'build' ? { content_security_policy: { extension_pages: csp } } : {}),
  }),
});
