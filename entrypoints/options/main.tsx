import { createResource, createSignal, For, onCleanup, Show, type JSX } from 'solid-js';
import { render } from 'solid-js/web';
import { activeSpaceItem, pinsItem, spacesItem, treeItem } from '@/lib/storage';
import { CHANGELOG } from '@/lib/changelog';
import { dropUnknownSpaces, parseImport, parsePins, parseSpaces } from '@/lib/tree';
import './style.css';

const SECTIONS = [
  { id: 'about', title: 'About', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 5v.01M12 11v6' },
  { id: 'usage', title: 'How to use', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-2.500 6.500a2.500 2.500 0 1 1 3.500 2.300c-.7.400-1 .9-1 1.700m0 2.500v.01' },
  { id: 'shortcuts', title: 'Keyboard shortcuts', icon: 'M3 7h18v10H3Zm4 3h.01M11 10h.01M15 10h.01M8 14h8' },
  { id: 'position', title: 'Panel position', icon: 'M3 5h18v14H3Zm6 0v14' },
  { id: 'github', title: 'GitHub', icon: 'M9 19c-4 1.5-4-2-6-2m12 4v-3.5c0-1 .1-1.400-.5-2 2.800-.3 5.500-1.400 5.500-6a4.600 4.600 0 0 0-1.300-3.200 4.200 4.200 0 0 0-.1-3.200s-1.100-.3-3.500 1.300a12 12 0 0 0-6.200 0C6.500 2.800 5.400 3.100 5.400 3.100a4.200 4.200 0 0 0-.1 3.200A4.600 4.600 0 0 0 4 9.500c0 4.600 2.700 5.700 5.500 6-.6.600-.6 1.200-.5 2V21' },
  { id: 'backup', title: 'Backup', icon: 'M12 4v11m0 0-4-4m4 4 4-4M4 19h16' },
] as const;
const LABELS: Record<string, string> = { _execute_action: 'Show or hide the sidebar' };
const HINTS: Record<string, string> = {
  _execute_action: 'Same as clicking the toolbar icon: opens the panel, closes it if already open.',
  'quick-search': 'Opens the panel with the search box focused.',
  'move-tab-next-space': 'The tab also switches you to the destination space.',
};
const PANEL_KEYS: [string, string][] = [
  ['Ctrl/Cmd+K or /', 'Quick search'],
  ['Up / Down, Enter', 'Move and open in quick search'],
  ['Esc', 'Close menus, dialogs and quick search'],
];
const SHORTCUT_HELP: [string, string][] = [
  [
    'How to set a shortcut',
    'Open Chrome shortcut settings and find "Arc-ish Sidebar". Click the field of a command and press the keys. The x next to a field clears it. Come back here and the list refreshes.',
  ],
  [
    'Rules Chrome enforces',
    'A shortcut needs Ctrl (Cmd on Mac) or Alt plus a key; Shift is optional. Chrome keeps some keys for itself (Ctrl/Cmd+T, W, N) and refuses them. "Not set" means no key, or a refused one. If two extensions use the same keys, only one works: clear the other.',
  ],
  [
    'In Chrome or Global',
    'Each shortcut has a scope. "In Chrome" works only while a Chrome window is focused; "Global" works anywhere in the system. Keep "In Chrome" unless you need global.',
  ],
  [
    'Ideas',
    'Quick search on Ctrl/Cmd+K like Arc (it overrides the page\'s own Ctrl/Cmd+K). Show or hide the sidebar defaults to Ctrl/Cmd+S and replaces "Save page"; pick another key if you still save pages. Chrome calls that command "Activate the extension". Move tab to next space has no default key because Chrome allows 4 suggested shortcuts per extension; assign one yourself. Chrome applies suggested keys only on first install, so on an existing install set them by hand.',
  ],
];
type SectionId = (typeof SECTIONS)[number]['id'];
const fromHash = (): SectionId => SECTIONS.find((s) => `#${s.id}` === location.hash)?.id ?? 'about';

function Options() {
  const [section, setSection] = createSignal<SectionId>(fromHash());
  const go = (id: SectionId) => {
    setSection(id);
    history.replaceState(null, '', `#${id}`);
  };
  const manifest = browser.runtime.getManifest();
  const [msg, setMsg] = createSignal('');
  let fileInput: HTMLInputElement | undefined;
  const [commands, { refetch }] = createResource(() => browser.commands.getAll());
  // Shortcuts are edited in another tab: re-read them when this page is shown again.
  const onShow = () => document.visibilityState === 'visible' && void refetch();
  document.addEventListener('visibilitychange', onShow);
  window.addEventListener('focus', onShow);
  onCleanup(() => {
    document.removeEventListener('visibilitychange', onShow);
    window.removeEventListener('focus', onShow);
  });

  const exportJson = async () => {
    const body = JSON.stringify({ version: 1, nodes: await treeItem.getValue(), pins: await pinsItem.getValue(), spaces: await spacesItem.getValue() }, null, 2);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
    a.download = 'arc-ish-sidebar.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const raw: unknown = JSON.parse(await file.text());
      const parsedNodes = parseImport(raw);
      const parsedPins = parsePins(raw);
      const spaces = parseSpaces(raw) ?? (await spacesItem.getValue());
      await spacesItem.setValue(spaces);
      await activeSpaceItem.setValue(spaces[0]!.id);
      await treeItem.setValue(dropUnknownSpaces(parsedNodes, spaces));
      if (parsedPins) await pinsItem.setValue(dropUnknownSpaces(parsedPins, spaces));
      setMsg('Imported. The sidebar was replaced.');
    } catch (err) {
      setMsg(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div class="shell">
      <header class="top">
        <svg class="logo" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <path d="M9 4v16" />
        </svg>
        <h1>Settings</h1>
      </header>
      <div class="body">
        <nav class="nav" aria-label="Sections">
          <For each={SECTIONS}>
            {(s) => (
              <a
                href={`#${s.id}`}
                class="nav-item"
                classList={{ on: section() === s.id }}
                aria-current={section() === s.id ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  go(s.id);
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={s.icon} />
                </svg>
                <span>{s.title}</span>
              </a>
            )}
          </For>
        </nav>

        <main class="content">
          <h2>{SECTIONS.find((s) => s.id === section())!.title}</h2>

          <Show when={section() === 'usage'}>
            <div class="card">
              <Item title="Toolbar icon">
                Click it to open the sidebar. The icon badge sums unread counters (tab titles such as "(3) Inbox") and open GitHub PRs.
              </Item>
              <Item title="Favorites">
                Top tiles. Chrome's pinned tabs show here, in the same order as the tab strip. Drag an open tab or a link
                onto the tile area to add a favorite of your own (it takes the place of the pinned tab of the same site).
                Right-click a tile to rename it, change its icon, replace its URL with the current page, move or remove it.
              </Item>
              <Item title="Folders">
                Use + at the bottom, then New folder. Drag items to reorder or nest; drop in the middle of a folder to move
                inside it. Right-click for rename, icon, nested folder, duplicate, turn into a space, copy all links and delete.
              </Item>
              <Item title="Open tabs">
                Click to switch, middle-click or x to close, drag onto a folder to save it as a link. Chrome tab groups
                appear as colored labels: click to collapse, drop a tab on a label to add it to the group. The collapsed
                "Pinned" label lists the pinned tabs. Right-click a tab for pin, mute, duplicate, archive, favorite, group
                and space actions. Clear (next to New Tab) archives the loose tabs of the space; the Archive button in the
                bottom bar reopens them.
              </Item>
              <Item title="Live folders">
                New live folder (GitHub) lists the results of a GitHub search with a counter. It uses your github.com
                session. Edit the title and query from the right-click menu.
              </Item>
              <Item title="Spaces">
                Switch in the bottom bar. Each space has its own folders, favorites and open tabs; pinned tabs belong to
                every space. Drag a tab, folder or favorite onto a space in the bar, or use right-click, Move to. Tabs
                return to their space after Chrome restarts. Use the ... button beside the space name (or right-click a
                space) to rename it, change its icon or color, or delete it.
              </Item>
              <Item title="Quick search">
                Ctrl/Cmd+K or / inside the panel, or the quick search shortcut from any page. Type to filter open tabs,
                favorites and saved links; Enter opens, Esc closes.
              </Item>
              <Item title="Limits">
                Tabs dragged inside Chrome's own tab strip cannot be dropped on the sidebar; use the sidebar's tab list.
              </Item>
            </div>
          </Show>

          <Show when={section() === 'shortcuts'}>
            <h2>Anywhere in Chrome</h2>
            <div class="card">
              <Show when={commands()} fallback={<div class="item">Loading...</div>}>
                <For each={commands()!.filter((c) => c.name)}>
                  {(c) => (
                    <div class="item split">
                      <span class="desc">
                        <b>{LABELS[c.name!] ?? c.description}</b>
                        <Show when={HINTS[c.name!]}>
                          <small>{HINTS[c.name!]}</small>
                        </Show>
                      </span>
                      <kbd classList={{ unset: !c.shortcut }}>{c.shortcut || 'not set'}</kbd>
                    </div>
                  )}
                </For>
              </Show>
              <div class="item split">
                <span class="desc">
                  <b>Change shortcuts</b>
                  <small>Chrome edits them on its own page. This list refreshes when you come back.</small>
                </span>
                <button onClick={() => void browser.tabs.create({ url: 'chrome://extensions/shortcuts' })}>
                  Open Chrome shortcut settings
                </button>
              </div>
            </div>

            <h2>Inside the sidebar</h2>
            <div class="card">
              <For each={PANEL_KEYS}>
                {([keys, what]) => (
                  <div class="item split">
                    <span>{what}</span>
                    <kbd>{keys}</kbd>
                  </div>
                )}
              </For>
              <div class="item">
                <small class="muted">
                  Fixed: they work only while the sidebar has focus. A plain "/" on web pages would need a script in
                  every page, which this extension does not use.
                </small>
              </div>
            </div>

            <h2>Help</h2>
            <div class="card">
              <For each={SHORTCUT_HELP}>
                {([title, body]) => (
                  <details class="item">
                    <summary>{title}</summary>
                    <p>{body}</p>
                  </details>
                )}
              </For>
            </div>
          </Show>

          <Show when={section() === 'position'}>
            <div class="card">
              <Item title="Chrome decides the side">
                Extensions cannot change which side the side panel opens on. To put it on the left, like Arc: open Chrome
                Settings, then Appearance, find "Side panel position" and set "Chrome panels" to Left. The setting is per
                Chrome profile, so repeat it in any other profile where you install this.
              </Item>
              <div class="item split">
                <span class="desc">
                  <b>Appearance settings</b>
                  <small>chrome://settings/appearance</small>
                </span>
                <button onClick={() => void browser.tabs.create({ url: 'chrome://settings/appearance' })}>
                  Open Chrome appearance settings
                </button>
              </div>
            </div>
          </Show>

          <Show when={section() === 'github'}>
            <div class="card">
              <Item title="Signed-in session">
                Live folders use your signed-in github.com session in this browser. There is no token to configure: if a
                live folder shows "Not signed in", sign in to github.com in this profile.
              </Item>
            </div>
          </Show>

          <Show when={section() === 'about'}>
            <div class="card">
              <div class="item split">
                <span class="desc">
                  <b>{manifest.name}</b>
                  <small>{manifest.description}</small>
                </span>
                <kbd>v{manifest.version}</kbd>
              </div>
              <Item title="Extension ID">{browser.runtime.id}</Item>
              <Item title="Requires">Chrome {manifest.minimum_chrome_version} or newer. Stored data stays in this browser profile.</Item>
              <div class="item split">
                <span class="desc">
                  <b>Extension page</b>
                  <small>Reload or remove it in chrome://extensions</small>
                </span>
                <button onClick={() => void browser.tabs.create({ url: `chrome://extensions/?id=${browser.runtime.id}` })}>
                  Open details
                </button>
              </div>
            </div>
            <h2>What is new</h2>
            <div class="card">
              <For each={CHANGELOG}>
                {(r) => (
                  <div class="item">
                    <b>{r.version}</b>
                    <ul class="log">
                      <For each={r.changes}>{(c) => <li>{c}</li>}</For>
                    </ul>
                  </div>
                )}
              </For>
            </div>
          </Show>

          <Show when={section() === 'backup'}>
            <div class="card">
              <div class="item split">
                <span class="desc">
                  <b>Export</b>
                  <small>Folder tree, favorites and spaces as a JSON file.</small>
                </span>
                <button onClick={() => void exportJson()}>Export</button>
              </div>
              <div class="item split">
                <span class="desc">
                  <b>Import</b>
                  <small>Replaces the current folders, favorites and spaces.</small>
                </span>
                <button type="button" onClick={() => fileInput?.click()}>Import</button>
                <input ref={fileInput} type="file" accept="application/json" hidden onChange={(e) => void importJson(e)} />
              </div>
            </div>
            <Show when={msg()}>
              <p class="msg">{msg()}</p>
            </Show>
          </Show>
        </main>
      </div>
    </div>
  );
}

function Item(props: { title: string; children: JSX.Element }) {
  return (
    <div class="item">
      <b>{props.title}</b>
      <p>{props.children}</p>
    </div>
  );
}

render(() => <Options />, document.getElementById('root')!);
