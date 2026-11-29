# Arc-ish Sidebar

Chrome side panel (MV3), modeled on the Arc sidebar: favorites (Chrome's pinned tabs plus your own),
folders and subfolders, open tabs with Chrome tab groups, spaces (each with its own folders, favorites
and tabs), unread counters read from tab titles, a quick-search palette, downloads, and GitHub
"live folders" (a search query that becomes a folder of PRs with a count badge).

Stack: WXT, Solid, TypeScript strict, pragmatic-drag-and-drop.

## Run

    pnpm install
    pnpm build            # or: pnpm dev
    # chrome://extensions -> Developer mode -> Load unpacked -> .output/chrome-mv3

Click the toolbar icon (or Ctrl/Cmd+S) to show or hide the panel. The first install opens the extension's
Settings page, also reachable from the gear in the panel. Sections: About (version, ID, changelog), How to use,
Keyboard shortcuts, Panel position, GitHub, Backup (JSON export/import). The panel side (left, like Arc) is a
Chrome setting: Settings > Appearance > Side panel position.

Version: `version` in `package.json` becomes the manifest version; add a matching entry to `lib/changelog.ts`.
To publish: `pnpm zip` builds the Chrome Web Store package in `.output/`.

## Behavior notes

- Favorites follow the order of Chrome's pinned tabs. A saved favorite takes the slot of the pinned tab of the
  same site; favorites without an open pinned tab come last.
- Pinned tabs are global (every space). Other tabs belong to the space active when they were opened, and keep it
  across browser restarts: the layout is saved by page url (`local:urlSpaces`) and handed back about 1.5 s after
  the worker starts with no session data. Tabs with the same url get their spaces back in strip order.
- The toolbar badge sums unread counters from every tab title plus open GitHub PRs.
- Shortcuts (rebind at chrome://extensions/shortcuts): Ctrl/Cmd+S shows or hides the panel (Chrome's "Activate the
  extension"; it takes over "Save page"; Chrome applies suggested keys only on first install, so on an existing
  install set it by hand), Alt+Shift+Right/Left switch space, Alt+Shift+K opens quick search. "Move tab to next
  space" has no default key (Chrome allows 4); assign one there. Ctrl/Cmd+K or / does the same as quick search
  inside the panel only: a bare "/" or Ctrl/Cmd+K on web pages would need a content script, which this extension avoids.
- Right-click menus are the extension's own (the browser's image menu is suppressed); tree rows, favorites,
  tabs, tab groups and spaces each have one.
- Arc-style menus: Rename, Change icon (emoji), Duplicate, New nested folder, Turn folder into space, Move to,
  Edit pinned page (replace URL with current / edit), Mute, Archive tab / tabs below. Submenus expand inline.
- The space title row has a "..." menu (rename, icon, theme color, delete). "Clear" next to New Tab archives the
  loose open tabs of the space (not the active one, not groups); the Archive button in the bottom bar reopens them.
- Settings > Keyboard shortcuts lists the current keys, links to Chrome's shortcut page (the only place keys are
  edited) and explains the rules; the list refreshes when you come back to the tab.
- Not possible for an extension: Share/AirDrop, Split View, browser profiles, dragging from Chrome's native tab strip into the panel, and hiding Chrome's
  panel header.

## GitHub (no token)

Live folders use your signed-in github.com session. The worker calls the JSON that
the github.com search page itself uses (`/search?type=pullrequests`), because
api.github.com does not accept cookie auth. This endpoint is undocumented: if GitHub
changes it, the live folder shows an error instead of wrong data. Signed out ->
"Not signed in to github.com".

## Security posture

- Permissions: sidePanel, tabs, tabGroups, storage, alarms, favicon, downloads, downloads.open; host: `https://github.com/search*` only
  (the session cannot be used for any other github.com page). Cookies are sent by the
  browser; the extension never reads them.
- No content scripts, no web_accessible_resources, no remote code, no message listeners (nothing can talk to it).
- Tabs of private windows are never written to storage (space layout, Archive), in case the extension is allowed
  in incognito. Stored data (saved links, favorites, page urls per space, archive) stays in the browser profile,
  unencrypted; the JSON export contains your saved urls.
- Strict extension-page CSP (production build).
- Imported JSON and GitHub responses are validated (http(s) URLs only; PR URLs are
  rebuilt from validated owner/name/positive integer number). Archived urls are re-checked before reopening.

## Checks

    pnpm compile
    pnpm check:tree
    pnpm check:github
    make e2e              # throwaway Chromium profile (needs internet; a few steps are flaky on slow loads)

Helpers: `node scripts/probe-commands.mjs` (which shortcuts Chromium assigned), `node scripts/probe-install.mjs`
(tabs opened on first install), `node scripts/shot-options.mjs <section> <png>` (settings screenshot).
