import { createSignal } from 'solid-js';
import { createStore, reconcile, unwrap } from 'solid-js/store';
import { originOf, titleCount } from '@/lib/badge';
import { activeSpaceItem, archiveItem, liveItem, paletteItem, pinsItem, spacesItem, tabSpacesItem, treeItem } from '@/lib/storage';
import type { SearchItem } from '@/lib/search';
import {
  cleanIcon,
  collectLinks,
  duplicateNode,
  isHttpUrl,
  liftChildren,
  moveNode,
  newId,
  normalizeUrl,
  removeNode,
} from '@/lib/tree';
import {
  DEFAULT_QUERY,
  DEFAULT_SPACES,
  MAX_ARCHIVE,
  MAX_PINS,
  MAX_QUERY,
  MAX_SPACES,
  MAX_TITLE,
  SPACE_COLORS,
  type Archived,
  type LiveMap,
  type Pin,
  type Space,
  type TreeNode,
  type Zone,
} from '@/lib/types';

export const [store, setStore] = createStore<{ nodes: TreeNode[] }>({ nodes: [] });
export const [live, setLive] = createSignal<LiveMap>({});
export interface OpenTab {
  id: number;
  title: string;
  url: string;
  active: boolean;
  spaceId: string;
  /** Chrome tab group id, -1 when ungrouped. */
  groupId: number;
  /** Pinned in Chrome's tab strip. */
  pinned: boolean;
  muted: boolean;
  audible: boolean;
}
export interface TabGroup {
  id: number;
  title: string;
  color: string;
  collapsed: boolean;
}
export const [groups, setGroups] = createSignal<Record<number, TabGroup>>({});
// Store keyed by id so rows keep their DOM nodes across refreshes (a re-render mid-drag cancels it).
const [tabStore, setTabStore] = createStore<{ list: OpenTab[] }>({ list: [] });
export const allTabs = () => tabStore.list;
/** Tabs of the space being viewed. */
export const tabs = () => tabStore.list.filter((t) => !t.pinned && t.spaceId === activeSpace().id);
/** Chrome-pinned tabs belong to every space (like Arc favorites). */
export const pinnedTabs = () => tabStore.list.filter((t) => t.pinned);
export const unpinTab = (id: number) => browser.tabs.update(id, { pinned: false });
let tabSpaceMap: Record<string, string> = {};
const setTabs = (next: OpenTab[]) => setTabStore('list', reconcile(next, { key: 'id' }));
const [allPins, setAllPins] = createSignal<Pin[]>([]);
export const [spaces, setSpaces] = createSignal<Space[]>(DEFAULT_SPACES);
export const [activeSpaceId, setActiveSpaceId] = createSignal('home');
/** The space the user is looking at (falls back to the first if the saved id vanished). */
export const activeSpace = () => spaces().find((x) => x.id === activeSpaceId()) ?? spaces()[0]!;
/** Items without spaceId belong to the first space. */
export const inSpace = (x: { spaceId?: string }) => (x.spaceId ?? spaces()[0]!.id) === activeSpace().id;
export const pins = () => allPins().filter(inSpace);
export const rootsInSpace = () => store.nodes.filter((n) => n.parentId === null && inSpace(n));
export const activeUrl = () => {
  const t = allTabs().find((x) => x.active);
  return t ? normalizeUrl(t.url) : '';
};
/** Unread count for a site: sum over its open tabs (by origin). */
export const countForUrl = (url: string) => {
  const o = originOf(url);
  return o ? allTabs().reduce((sum, t) => (originOf(t.url) === o ? sum + titleCount(t.title) : sum), 0) : 0;
};
export const [editing, setEditing] = createSignal<string | null>(null);
export const [loaded, setLoaded] = createSignal(false);

const snapshot = () => unwrap(store.nodes);
const apply = (nodes: TreeNode[]) => setStore('nodes', reconcile(nodes, { key: 'id' }));

// ---- lifecycle -------------------------------------------------------

async function refreshTabs() {
  const own = `chrome-extension://${browser.runtime.id}/`;
  const all = await browser.tabs.query({ currentWindow: true });
  const known = new Set(spaces().map((x) => x.id));
  const homeId = spaces()[0]!.id;
  const spaceOf = (id: number) => {
    const sp = tabSpaceMap[String(id)];
    return sp && known.has(sp) ? sp : homeId; // unknown tabs (opened before install) live in the first space
  };
  setTabs(
    all
      .filter((t) => t.id != null && !(t.url ?? '').startsWith(own))
      .map((t) => ({
        id: t.id!,
        title: t.title || t.url || 'New tab',
        url: t.url ?? '',
        active: !!t.active,
        spaceId: spaceOf(t.id!),
        groupId: t.groupId ?? -1,
        pinned: !!t.pinned,
        muted: !!t.mutedInfo?.muted,
        audible: !!t.audible,
      })),
  );
  try {
    const gs = await browser.tabGroups.query({ windowId: browser.windows.WINDOW_ID_CURRENT });
    setGroups(Object.fromEntries(gs.map((g) => [g.id, { id: g.id, title: g.title ?? '', color: g.color, collapsed: g.collapsed }])));
  } catch {
    setGroups({});
  }
}

/** Collapse or expand a Chrome tab group (mirrors the tab strip). */
export const toggleGroup = (id: number) => {
  const g = groups()[id];
  if (g) void browser.tabGroups.update(id, { collapsed: !g.collapsed });
};

let tabsTimer: ReturnType<typeof setTimeout> | undefined;
// Tab events come in bursts (loading, title, favicon): coalesce into one query.
const scheduleTabs = () => {
  clearTimeout(tabsTimer);
  tabsTimer = setTimeout(() => void refreshTabs(), 50);
};

/** Loads state, subscribes to external changes. Returns a disposer. */
export async function init(): Promise<() => void> {
  apply(await treeItem.getValue());
  setLive(await liveItem.getValue());
  setAllPins(await pinsItem.getValue());
  setArchived(await archiveItem.getValue());
  setSpaces(await spacesItem.getValue());
  setActiveSpaceId(await activeSpaceItem.getValue());
  tabSpaceMap = await tabSpacesItem.getValue();
  setLoaded(true);
  // The shortcut opens the panel first and asks for the palette a moment before it finishes loading.
  if (Date.now() - (await paletteItem.getValue()) < 4000) setPaletteOpen(true);
  void refreshTabs();

  // Focusing a tab of another space (favorite, link, Chrome tab strip) follows it, like Arc.
  const onActivated = (info: { tabId: number }) => {
    // A brand-new tab is activated before the background worker records its space: wait for it.
    // Still unknown afterwards means the tab pre-dates the extension, so it lives in the first space.
    setTimeout(async () => {
      tabSpaceMap = await tabSpacesItem.getValue();
      if ((await browser.tabs.get(info.tabId).catch(() => undefined))?.pinned) return; // pinned tabs are global
      const mapped = tabSpaceMap[String(info.tabId)];
      const sp = mapped && spaces().some((x) => x.id === mapped) ? mapped : spaces()[0]!.id;
      if (sp !== activeSpace().id) switchSpace(sp);
    }, 150);
  };
  browser.tabs.onActivated.addListener(onActivated);

  const onUpdated = (_id: number, change: { title?: string; url?: string; status?: string; groupId?: number; pinned?: boolean; audible?: boolean; mutedInfo?: unknown }) => {
    if (change.title !== undefined || change.url !== undefined || change.status !== undefined || change.groupId !== undefined || change.pinned !== undefined || change.audible !== undefined || change.mutedInfo !== undefined)
      scheduleTabs();
  };
  const simple = [
    browser.tabs.onCreated,
    browser.tabs.onRemoved,
    browser.tabs.onMoved,
    browser.tabs.onActivated,
    browser.tabs.onAttached,
    browser.tabs.onDetached,
    browser.tabs.onReplaced,
    browser.windows.onFocusChanged,
    browser.tabGroups.onCreated,
    browser.tabGroups.onUpdated,
    browser.tabGroups.onRemoved,
  ];
  simple.forEach((ev) => ev.addListener(scheduleTabs));
  browser.tabs.onUpdated.addListener(onUpdated);

  const offs = [
    treeItem.watch((next) => {
      // Import from the options page, or any external write.
      if (JSON.stringify(next) !== JSON.stringify(snapshot())) apply(next);
    }),
    liveItem.watch((next) => setLive(next)),
    pinsItem.watch((next) => setAllPins(next)),
    archiveItem.watch((next) => setArchived(next)),
    spacesItem.watch((next) => setSpaces(next)),
    activeSpaceItem.watch((next) => setActiveSpaceId(next)),
    paletteItem.watch(() => setPaletteOpen(true)),
    tabSpacesItem.watch((next) => {
      tabSpaceMap = next;
      scheduleTabs();
    }),
  ];

  return () => {
    simple.forEach((ev) => ev.removeListener(scheduleTabs));
    browser.tabs.onUpdated.removeListener(onUpdated);
    browser.tabs.onActivated.removeListener(onActivated);
    clearTimeout(tabsTimer);
    offs.forEach((off) => off());
  };
}

let timer: ReturnType<typeof setTimeout> | undefined;
export function schedulePersist() {
  const json = JSON.stringify(store.nodes);
  clearTimeout(timer);
  timer = setTimeout(() => void treeItem.setValue(JSON.parse(json) as TreeNode[]), 200);
}

// ---- actions ---------------------------------------------------------

const clip = (s: string, max: number) => s.trim().slice(0, max);

function add(node: Omit<TreeNode, 'id' | 'parentId'>): string {
  const id = newId();
  apply([...snapshot(), { ...node, id, parentId: null, spaceId: activeSpace().id }]);
  return id;
}

export function addFolder() {
  setEditing(add({ type: 'folder', title: 'New folder' }));
}

export function addLive() {
  setEditing(add({ type: 'live', title: 'Open PRs', query: DEFAULT_QUERY }));
}

export async function addCurrentTab() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || !isHttpUrl(tab.url)) return;
  add({ type: 'link', title: clip(tab.title || tab.url, MAX_TITLE), url: tab.url });
}

export function updateNode(id: string, patch: { title?: string; query?: string }) {
  apply(
    snapshot().map((n) => {
      if (n.id !== id) return n;
      const next = { ...n };
      if (patch.title) next.title = clip(patch.title, MAX_TITLE);
      if (patch.query && n.type === 'live') next.query = clip(patch.query, MAX_QUERY);
      return next;
    }),
  );
}

export function toggleCollapsed(id: string) {
  apply(snapshot().map((n) => (n.id === id ? { ...n, collapsed: !n.collapsed } : n)));
}

export const deleteNode = (id: string) => apply(removeNode(snapshot(), id));
/** A node that lands at the root belongs to the space being viewed. */
const stamp = (nodes: TreeNode[], id: string) =>
  nodes.map((n) => (n.id === id && n.parentId === null ? { ...n, spaceId: activeSpace().id } : n));
export const move = (id: string, targetId: string, zone: Zone) =>
  apply(stamp(moveNode(snapshot(), id, targetId, zone), id));
export const hasChildren = (id: string) => snapshot().some((n) => n.parentId === id);

export async function openUrl(url: string) {
  if (!isHttpUrl(url)) return;
  const target = normalizeUrl(url);
  const tabs = await browser.tabs.query({ currentWindow: true });
  const hit = tabs.find((t) => t.url && normalizeUrl(t.url) === target);
  if (hit?.id != null) await browser.tabs.update(hit.id, { active: true });
  else await browser.tabs.create({ url });
}

export const newTab = () => browser.tabs.create({});

export const activateTab = (id: number) => browser.tabs.update(id, { active: true });
export const closeTab = (id: number) => browser.tabs.remove(id);

// ---- pinned tiles ----------------------------------------------------

/** Saves the pins of the active space (the other spaces' pins are kept). */
function savePins(next: Pin[]) {
  const all = [...allPins().filter((p) => !inSpace(p)), ...next];
  setAllPins(all);
  void pinsItem.setValue(all);
}

/** Pins a URL (no duplicates). `beforeId` places it before that pin, else at the end. */
export function addPin(url: string, title: string, beforeId?: string) {
  if (!isHttpUrl(url)) return;
  const list = pins();
  if (list.length >= MAX_PINS || list.some((p) => normalizeUrl(p.url) === normalizeUrl(url))) return;
  const pin: Pin = { id: newId(), url, title: clip(title || url, MAX_TITLE), spaceId: activeSpace().id };
  const at = beforeId ? list.findIndex((p) => p.id === beforeId) : -1;
  savePins(at < 0 ? [...list, pin] : [...list.slice(0, at), pin, ...list.slice(at)]);
}

export const removePin = (id: string) => savePins(pins().filter((p) => p.id !== id));

/** Reorders: put `id` before (side 'before') or after the target pin. */
export function movePin(id: string, targetId: string, side: 'before' | 'after') {
  if (id === targetId) return;
  const list = pins();
  const moving = list.find((p) => p.id === id);
  if (!moving) return;
  const rest = list.filter((p) => p.id !== id);
  const at = rest.findIndex((p) => p.id === targetId);
  if (at < 0) return;
  savePins([...rest.slice(0, side === 'before' ? at : at + 1), moving, ...rest.slice(side === 'before' ? at : at + 1)]);
}

export const moveToEnd = (id: string) => {
  const moving = pins().find((p) => p.id === id);
  if (moving) savePins([...pins().filter((p) => p.id !== id), moving]);
};

export const nextPinId = (id: string) => {
  const list = pins();
  return list[list.findIndex((p) => p.id === id) + 1]?.id;
};

export function pinNode(id: string) {
  const n = snapshot().find((x) => x.id === id);
  if (n?.type === 'link' && n.url) addPin(n.url, n.title);
}

/** Drop of an open tab onto the tree: save it as a link at that position. */
export function saveTabAt(url: string, title: string, targetId: string, zone: Zone) {
  if (!isHttpUrl(url)) return;
  const id = newId();
  const node: TreeNode = { id, parentId: null, type: 'link', title: clip(title || url, MAX_TITLE), url };
  apply(stamp(moveNode([...snapshot(), node], id, targetId, zone), id));
}

export async function copyAllLinks(id: string) {
  const links = collectLinks(snapshot(), id, live());
  await navigator.clipboard.writeText(links.join('\n'));
}

export const faviconUrl = (pageUrl: string, size = 32) =>
  `chrome-extension://${browser.runtime.id}/_favicon/?pageUrl=${encodeURIComponent(pageUrl)}&size=${size}`;

// ---- spaces ----------------------------------------------------------

const saveSpaces = (next: Space[]) => {
  setSpaces(next);
  void spacesItem.setValue(next);
};

export function switchSpace(id: string) {
  setActiveSpaceId(id);
  void activeSpaceItem.setValue(id);
  setEditing(null);
  setCtx(null);
}

export function addSpace() {
  if (spaces().length >= MAX_SPACES) return;
  const used = new Set(spaces().map((x) => x.color));
  const color = SPACE_COLORS.find((c) => !used.has(c)) ?? SPACE_COLORS[spaces().length % SPACE_COLORS.length]!;
  const space: Space = { id: newId(), name: `Space ${spaces().length + 1}`, color };
  saveSpaces([...spaces(), space]);
  switchSpace(space.id);
  setRenamingSpace(space.id);
}

export const [renamingSpace, setRenamingSpace] = createSignal<string | null>(null);

export const renameSpace = (id: string, name: string) =>
  saveSpaces(spaces().map((x) => (x.id === id && name.trim() ? { ...x, name: clip(name, 40) } : x)));

/** Deletes a space with everything in it. The last space cannot be deleted. */
export function deleteSpace(id: string) {
  if (spaces().length < 2) return;
  const first = spaces()[0]!.id;
  const owns = (x: { spaceId?: string }) => (x.spaceId ?? first) === id;
  let nodes = snapshot();
  for (const root of nodes.filter((n) => n.parentId === null && owns(n))) nodes = removeNode(nodes, root.id);
  apply(nodes);
  const rest = spaces().filter((x) => x.id !== id);
  const keptPins = allPins().filter((p) => !owns(p));
  // The first space may be the one deleted: its implicit items are gone, so nothing re-homes silently.
  saveSpaces(rest);
  setAllPins(keptPins);
  void pinsItem.setValue(keptPins);
  if (activeSpaceId() === id) switchSpace(rest[0]!.id);
}

// ---- moving things between spaces -------------------------------------

export async function moveTabToSpace(tabId: number, spaceId: string) {
  tabSpaceMap = { ...(await tabSpacesItem.getValue()), [String(tabId)]: spaceId };
  await tabSpacesItem.setValue(tabSpaceMap);
  scheduleTabs();
}

/** Moves a tree node (with its children) to the end of another space's root. */
export function moveNodeToSpace(id: string, spaceId: string) {
  const all = snapshot();
  const node = all.find((n) => n.id === id);
  if (!node) return;
  const moved: TreeNode = { ...node, parentId: null, spaceId };
  apply([...all.filter((n) => n.id !== id), moved]);
}

export function movePinToSpace(id: string, spaceId: string) {
  const next = allPins().map((p) => (p.id === id ? { ...p, spaceId } : p));
  setAllPins(next);
  void pinsItem.setValue(next);
}

// ---- context menus, tab actions, quick search -------------------------

export interface CtxItem {
  label?: string;
  run?: () => void;
  danger?: boolean;
  /** A small section title (not clickable). */
  heading?: boolean;
  /** A thin divider line. */
  separator?: boolean;
  disabled?: boolean;
  /** Expands inline below the item (the panel is too narrow for side flyouts). */
  submenu?: CtxItem[];
}
export const [ctx, setCtx] = createSignal<{ x: number; y: number; items: CtxItem[] } | null>(null);

/** Opens our own menu at the pointer and suppresses the browser's (image, inspect, ...) one. */
export function openCtx(e: MouseEvent, items: CtxItem[]) {
  e.preventDefault();
  e.stopPropagation();
  setCtx({ x: e.clientX, y: e.clientY, items: tidy(items) });
}

/** No separator at the edges or twice in a row (happens when the items after it are conditional). */
const tidy = (items: CtxItem[]) =>
  items.filter((it, i, all) => !it.separator || (i > 0 && i < all.length - 1 && !all[i - 1]!.separator));

export const copyText = (text: string) => void navigator.clipboard.writeText(text).catch(() => {});
export const pinTab = (id: number, pinned: boolean) => void browser.tabs.update(id, { pinned });
export const ungroupTab = (id: number) => void browser.tabs.ungroup(id).catch(() => {});
export const ungroupGroup = (groupId: number) => {
  const ids = tabStore.list.filter((t) => t.groupId === groupId).map((t) => t.id);
  if (ids.length) void browser.tabs.ungroup(ids as [number, ...number[]]).catch(() => {});
};
/** Pinned tabs cannot join groups; the call just fails quietly then. */
export const addTabToGroup = (tabId: number, groupId: number) =>
  void browser.tabs.group({ tabIds: tabId, groupId }).catch(() => {});

/** "Move to" with one entry per other space; nothing when there is no other space. */
export const moveToSpaceItems = (current: string | undefined, run: (spaceId: string) => void): CtxItem[] => {
  const others = spaces().filter((x) => x.id !== (current ?? spaces()[0]!.id));
  return others.length ? [{ label: 'Move to', submenu: others.map((x) => ({ label: x.name, run: () => run(x.id) })) }] : [];
};

export const [paletteOpen, setPaletteOpen] = createSignal(false);

/** Everything the quick search can jump to: open tabs (any space), favorites and saved links. */
export const paletteItems = (): SearchItem[] => [
  ...tabStore.list.map((t) => ({ kind: 'tab' as const, title: t.title, url: t.url, tabId: t.id })),
  ...allPins().map((p) => ({ kind: 'pin' as const, title: p.title, url: p.url })),
  ...snapshot()
    .filter((n) => n.type === 'link' && n.url)
    .map((n) => ({ kind: 'link' as const, title: n.title, url: n.url! })),
];
export const allPinsList = () => allPins();

// ---- dialogs (text prompt, confirm, emoji picker) -----------------------

export interface DialogState {
  kind: 'text' | 'confirm' | 'icon';
  title: string;
  value?: string;
  okLabel?: string;
  danger?: boolean;
  done: (result: string | boolean | null) => void;
}
export const [dialog, setDialog] = createSignal<DialogState | null>(null);

const ask = <T,>(state: Omit<DialogState, 'done'>) =>
  new Promise<T | null>((resolve) =>
    setDialog({
      ...state,
      done: (r) => {
        setDialog(null);
        resolve(r as T | null);
      },
    }),
  );
/** Text prompt; null when cancelled. */
export const askText = (title: string, value: string, okLabel = 'Save') => ask<string>({ kind: 'text', title, value, okLabel });
export const askConfirm = async (title: string, okLabel: string) =>
  (await ask<boolean>({ kind: 'confirm', title, okLabel, danger: true })) === true;
/** Emoji picker: the emoji, '' for "back to default", null when cancelled. */
export const askIcon = () => ask<string>({ kind: 'icon', title: 'Choose an icon' });

// ---- edits: favorites, nodes, spaces --------------------------------------

export function editPin(id: string, patch: { title?: string; url?: string; icon?: string | null }) {
  const next = allPins().map((p) => {
    if (p.id !== id) return p;
    const out = { ...p };
    if (patch.title?.trim()) out.title = clip(patch.title, MAX_TITLE);
    if (patch.url !== undefined && isHttpUrl(patch.url.trim())) out.url = patch.url.trim();
    if (patch.icon === null) delete out.icon;
    else if (patch.icon !== undefined) out.icon = cleanIcon(patch.icon) ?? out.icon;
    return out;
  });
  setAllPins(next);
  void pinsItem.setValue(next);
}

export function setNodeIcon(id: string, icon: string) {
  apply(
    snapshot().map((n) => {
      if (n.id !== id) return n;
      const { icon: _old, ...rest } = n;
      return cleanIcon(icon) ? { ...rest, icon: cleanIcon(icon) } : rest; // '' resets to the default
    }),
  );
}

export const addNestedFolder = (parentId: string) => {
  const id = newId();
  apply(snapshot().map((n) => (n.id === parentId ? { ...n, collapsed: false } : n)).concat({ id, parentId, type: 'folder', title: 'New folder' }));
  setEditing(id);
};

export const duplicateNodeById = (id: string) => apply(duplicateNode(snapshot(), id));

/** Folder -> space: the folder's items become the roots of a new space and the folder disappears. */
export function folderToSpace(id: string) {
  const folder = snapshot().find((n) => n.id === id);
  if (!folder || spaces().length >= MAX_SPACES) return;
  const used = new Set(spaces().map((x) => x.color));
  const color = SPACE_COLORS.find((c) => !used.has(c)) ?? SPACE_COLORS[spaces().length % SPACE_COLORS.length]!;
  const space: Space = { id: newId(), name: clip(folder.title, 40) || 'Space', color };
  if (folder.icon) space.icon = folder.icon;
  apply(liftChildren(snapshot(), id, space.id));
  saveSpaces([...spaces(), space]);
  switchSpace(space.id);
}

export function setSpaceIcon(id: string, icon: string) {
  saveSpaces(
    spaces().map((x) => {
      if (x.id !== id) return x;
      const { icon: _old, ...rest } = x;
      return cleanIcon(icon) ? { ...rest, icon: cleanIcon(icon) } : rest;
    }),
  );
}

export const setSpaceColor = (id: string, color: string) =>
  saveSpaces(spaces().map((x) => (x.id === id && SPACE_COLORS.includes(color) ? { ...x, color } : x)));

/** The active tab's url when it is an http(s) page. */
export const currentHttpUrl = () => allTabs().find((t) => t.active && isHttpUrl(t.url))?.url;

// ---- tab actions --------------------------------------------------------

export const toggleMute = (id: number, muted: boolean) => void browser.tabs.update(id, { muted });
export const duplicateTab = (id: number) => void browser.tabs.duplicate(id);

// ---- archive ---------------------------------------------------------------

export const [archived, setArchived] = createSignal<Archived[]>([]);

async function pushArchive(items: { title: string; url: string }[]) {
  const fresh: Archived[] = items
    .filter((i) => i.url && !i.url.startsWith('chrome-extension://'))
    .filter((i, at, all) => all.findIndex((o) => o.url === i.url) === at) // one entry per url
    .map((i) => ({ id: newId(), title: clip(i.title || i.url, MAX_TITLE), url: i.url, at: Date.now() }));
  const urls = new Set(fresh.map((f) => f.url));
  const next = [...fresh, ...archived().filter((a) => !urls.has(a.url))].slice(0, MAX_ARCHIVE);
  setArchived(next);
  await archiveItem.setValue(next);
}

/** Puts tabs away (closed, but listed in the Archive to reopen). */
export async function archiveTabs(ids: number[]) {
  const picked = tabStore.list.filter((t) => ids.includes(t.id));
  if (!picked.length) return;
  // Tabs of private windows are closed but never written to the archive.
  const priv = new Set((await browser.tabs.query({})).filter((t) => t.incognito).map((t) => t.id));
  await pushArchive(picked.filter((t) => !priv.has(t.id)).map((t) => ({ title: t.title, url: t.url })));
  await browser.tabs.remove(picked.map((t) => t.id));
}

/** Tabs after this one in the list, same rules as Clear (loose, unpinned). */
export const tabsBelow = (id: number) => {
  const list = tabs();
  const at = list.findIndex((t) => t.id === id);
  return at < 0 ? [] : list.slice(at + 1).filter((t) => t.groupId < 0);
};

/** Tabs Clear would archive: this space's loose tabs, except the one being viewed. */
export const clearable = () => tabs().filter((t) => t.groupId < 0 && !t.active);
export const clearTabs = () => archiveTabs(clearable().map((t) => t.id));

export async function reopenArchived(id: string) {
  const item = archived().find((a) => a.id === id);
  if (!item) return;
  const next = archived().filter((a) => a.id !== id);
  setArchived(next);
  await archiveItem.setValue(next);
  if (isHttpUrl(item.url)) await browser.tabs.create({ url: item.url });
}

export async function clearArchive() {
  setArchived([]);
  await archiveItem.setValue([]);
}
