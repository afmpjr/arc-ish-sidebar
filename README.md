# Arc-ish Sidebar

Chromium side panel extension (MV3), modeled on the Arc sidebar: favorites (pinned tabs plus your own),
folders and subfolders, open tabs with Chrome tab groups, spaces (each with its own folders, favorites
and tabs), unread counters read from tab titles, a quick-search palette, downloads, and GitHub
"live folders" (a search query that becomes a folder of PRs with a count badge).

Stack: WXT, Solid, TypeScript strict, pragmatic-drag-and-drop.

Works on Chromium-based browsers (Chrome 114+, Edge, Brave, Vivaldi, etc.) on Linux, macOS and Windows.

## Install (prebuilt release)

1. Download the `.zip` archive from the [latest GitHub Release](https://github.com/afmpjr/arc-ish-sidebar/releases/latest) and extract it.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder (the one containing `manifest.json`).

## Build from source

Requires Node.js + `pnpm` (or `make`):

```sh
pnpm install
pnpm build            # or: make build (dev HMR: pnpm dev)
```

Then open `chrome://extensions` -> **Developer mode** -> **Load unpacked** -> select `dist/chrome-mv3`.

Click the toolbar icon (or `Ctrl/Cmd+S`) to show or hide the panel. First install opens the extension's
Settings page, also reachable from the gear in the panel (`About`, `How to use`, `Keyboard shortcuts`,
`Panel position`, `GitHub`, `Backup`). To put the panel on the left like Arc: Chrome **Settings > Appearance > Side panel position > Left**.

Version: `version` in `package.json` becomes the manifest version; keep `lib/changelog.ts` in sync.
To package a distributable zip: `pnpm zip` (outputs to `dist/`).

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
- Saved links in folders and Favorites act like Arc pinned tabs: opening one binds the Chrome tab to that shortcut (without duplicating it below `New Tab`), keeps it bound even if you navigate in-place, and closing the tab (with `Ctrl/Cmd+W`, middle-click, `-` button, or context menu `Close tab`) closes only the Chrome tab while keeping the shortcut. Reopening always loads the saved default URL. Only loose tabs below `New Tab` are closed/archived by `Close` or `Clear`.
- Open tabs below `New Tab`: click to switch, middle-click or `x` to close, drag onto a folder or Favorites to save/pin. Chrome tab groups appear as colored labels: click to collapse, drop a tab on a label to add it to the group. The collapsed "Pinned" label lists Chrome-pinned tabs. `Clear` (next to `New Tab`) archives only the loose tabs below `New Tab`; `Archive` in the bottom bar reopens them.
- The space title row has a `...` menu (rename, icon, theme color, delete).
- Settings > Keyboard shortcuts lists the current keys, links to Chrome's shortcut page (the only place keys are
  edited) and explains the rules; the list refreshes when you come back to the tab.
- Keyboard & accessibility: full keyboard navigation (`Tab`, `Enter`/`Space`, `ArrowLeft`/`ArrowRight` on folders, `ArrowUp`/`ArrowDown` in menus/palette, `Shift+F10`/`ContextMenu` for item actions, `Esc` to close dialogs/menus with focus restoration) and WCAG AA contrast.
- Not possible for an extension: Share/AirDrop, Split View, browser profiles, dragging from Chrome's native tab strip into the panel, and hiding Chrome's panel header.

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
- Tabs of private windows are never written to storage (`urlSpaces`, `session:tabSpaces`, `archive`) or counted in the toolbar badge, in case the extension is allowed in incognito. Stored data (saved links, favorites, page urls per space, archive) stays in the browser profile, unencrypted; the JSON export contains your saved urls.
- Strict extension-page CSP (production build).
- Imported JSON and GitHub responses are validated (`http(s)` URLs only, safe IDs rejecting prototype keys, cycle/depth checks; PR URLs are rebuilt from validated `owner`/`name`/positive integer number). Archived urls are re-checked before reopening.

## Checks

```sh
pnpm check            # tsc --noEmit + check:tree + check:github (or: make check)
pnpm e2e              # cross-OS Playwright Chromium smoke test (or: make e2e; supports CHROMIUM_PATH / PLAYWRIGHT_BROWSERS_PATH)
```

Helpers: `node scripts/probe-commands.mjs` (which shortcuts Chromium assigned), `node scripts/probe-install.mjs`
(tabs opened on first install), `node scripts/shot-options.mjs <section> <png>` (settings screenshot in `dist/options.png`).
